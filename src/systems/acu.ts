import {
  type BlockCustomComponent,
  type Entity,
  EntityComponentTypes,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
} from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import {
  ACU_EGG_BY_ITEM_ID,
  ACU_EGG_BY_SPECIES,
  type AcuEggSpec,
} from "../config/acuEggs.js";
import { EDIBLE_FISH_SPECS } from "../config/consumables.js";
import { CREATURE_EGG_ITEM_ID } from "../config/resources.js";
import {
  ACU_BREED_INTERVAL_SECONDS,
  ACU_CAP_LARGE_ROOM,
  ACU_CAP_MULTIPURPOSE,
  ACU_HATCH_MAX_SECONDS,
  ACU_HATCH_MIN_SECONDS,
  DAY_CYCLE_SECONDS,
} from "../config/worldConstants.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";

export const ACU_CORE_BLOCK_ID = "pelagos:acu_core";
export const ACU_CORE_COMPONENT_ID = "pelagos:acu_core_behavior";
export const TAMED_FAUNA_TAG = "pelagos_tamed";

const ACU_SHARD_PREFIX = "pelagos:acu_units_v1";
const EDIBLE_FISH_SLUGS = new Set<string>(EDIBLE_FISH_SPECS.map((f) => f.slug));

interface AcuEggEntry {
  readonly species: string;
  readonly displayName: string;
  elapsedSeconds: number;
  readonly hatchDurationSeconds: number;
}

interface AcuCreatureEntry {
  readonly species: string;
  readonly docile: true;
  growthElapsedSeconds?: number;
  growthRequiredSeconds?: number;
}

interface AcuUnitRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  roomClass: "multipurpose" | "large_room";
  eggs: AcuEggEntry[];
  creatures: AcuCreatureEntry[];
  breedAccumulatorSeconds: number;
}

const GENERIC_HATCHABLE_SPECIES = ["peeper", "bladderfish", "boomerang", "spadefish", "stalker"] as const;

export function speciesToEntityId(species: string): string {
  if (EDIBLE_FISH_SLUGS.has(species)) {
    return `pelagos:fish_${species}`;
  }
  return `pelagos:${species}`;
}

export function speciesToDropItem(species: string): string {
  const eggSpec = ACU_EGG_BY_SPECIES.get(species);
  if (eggSpec?.harvestItemId) {
    return eggSpec.harvestItemId;
  }
  if (EDIBLE_FISH_SLUGS.has(species)) {
    return `pelagos:live_${species}`;
  }
  return eggSpec ? eggSpec.itemId : "pelagos:live_peeper";
}

/**
 * Función pura unit-testeable — Regla de liberación/recogida del ACU:
 *  - Fuera de base (o liberación explícita al océano): spawnea la entidad real con tag `pelagos_tamed` (dócil).
 *  - Dentro de base/ACU (traslado): devuelve el ítem de traslado seguro al inventario.
 */
export function resolveAcuReleaseAction(
  species: string,
  releaseToOcean: boolean
):
  | { readonly mode: "spawn_tamed"; readonly entityId: string; readonly tag: string }
  | { readonly mode: "give_item"; readonly itemId: string } {
  if (releaseToOcean) {
    return {
      mode: "spawn_tamed",
      entityId: speciesToEntityId(species),
      tag: TAMED_FAUNA_TAG,
    };
  }
  return {
    mode: "give_item",
    itemId: speciesToDropItem(species),
  };
}

/**
 * Unidad de Contención Alienígena — ACU (Parte 2 §3.2 + Bloque 3 §3.3):
 *  - Soporta los 16 huevos específicos con tiempos exactos de 1 día (20 min),
 *    2 días (40 min, Crabsnake con 1.5 d crecimiento) y 3 días (60 min, Reefback),
 *    más compatibilidad con `pelagos:creature_egg`.
 *  - Capacidad: 10 criaturas (Sala Multiusos) / 20 criaturas (Sala Grande).
 *  - Crianza automática de fauna 100% dócil cuando hay >= 2 individuos de la misma especie.
 */
export class AcuSystem {
  private readonly units = new Map<string, AcuUnitRecord>();
  private runHandle: number | undefined;
  private persistCounter = 0;
  private loaded = false;

  public registerComponents(startupEvent: StartupEvent): void {
    const comp: BlockCustomComponent = {
      onPlace: (event) => {
        this.getOrCreateUnit(event.block.dimension.id, event.block.location);
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        const id = `${event.block.dimension.id}:${event.block.x},${event.block.y},${event.block.z}`;
        this.units.delete(id);
        this.saveAll();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const unit = this.getOrCreateUnit(event.block.dimension.id, event.block.location);
        void this.openAcuUi(event.player, unit);
      },
    };
    startupEvent.blockComponentRegistry.registerCustomComponent(ACU_CORE_COMPONENT_ID, comp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    this.runHandle = system.runInterval(() => {
      this.tick(5);
    }, 100);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveAll();
  }

  public getCapacityFor(roomClass: "multipurpose" | "large_room"): number {
    return roomClass === "large_room" ? ACU_CAP_LARGE_ROOM : ACU_CAP_MULTIPURPOSE;
  }

  private getOrCreateUnit(dimensionId: string, loc: Vector3): AcuUnitRecord {
    const pos = { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) };
    const id = `${dimensionId}:${pos.x},${pos.y},${pos.z}`;
    let unit = this.units.get(id);
    if (!unit) {
      const habitat = PelagosBridge.findHabitatAtLocation(dimensionId, pos);
      unit = {
        id,
        dimensionId,
        location: pos,
        roomClass: habitat?.roomClass ?? "multipurpose",
        eggs: [],
        creatures: [],
        breedAccumulatorSeconds: 0,
      };
      this.units.set(id, unit);
    }
    return unit;
  }

  private tick(dtSeconds: number): void {
    for (const unit of this.units.values()) {
      const cap = this.getCapacityFor(unit.roomClass);

      // 1. Maduración antes de añadir las eclosiones del ciclo (ej. Crabsnake 1.5 días)
      for (const c of unit.creatures) {
        if (c.growthRequiredSeconds && (c.growthElapsedSeconds ?? 0) < c.growthRequiredSeconds) {
          c.growthElapsedSeconds = Math.min(
            c.growthRequiredSeconds,
            (c.growthElapsedSeconds ?? 0) + dtSeconds
          );
        }
      }

      // 2. Eclosión de huevos (1, 2 o 3 días de 20 min exactos)
      for (let i = unit.eggs.length - 1; i >= 0; i--) {
        const egg = unit.eggs[i]!;
        egg.elapsedSeconds += dtSeconds;
        if (egg.elapsedSeconds >= egg.hatchDurationSeconds && unit.creatures.length < cap) {
          unit.eggs.splice(i, 1);
          const spec = ACU_EGG_BY_SPECIES.get(egg.species);
          unit.creatures.push({
            species: egg.species,
            docile: true,
            growthElapsedSeconds: Math.max(0, egg.elapsedSeconds - egg.hatchDurationSeconds),
            growthRequiredSeconds: spec?.growthDays ? spec.growthDays * DAY_CYCLE_SECONDS : 0,
          });
        }
      }

      // 3. Crianza automática de fauna dócil si hay >= 2 de la misma especie y cupo
      if (unit.creatures.length >= 2 && unit.creatures.length + unit.eggs.length < cap) {
        unit.breedAccumulatorSeconds += dtSeconds;
        if (unit.breedAccumulatorSeconds >= ACU_BREED_INTERVAL_SECONDS) {
          unit.breedAccumulatorSeconds = 0;
          const speciesCount = new Map<string, number>();
          for (const c of unit.creatures) {
            if ((c.growthRequiredSeconds ?? 0) > (c.growthElapsedSeconds ?? 0)) continue;
            speciesCount.set(c.species, (speciesCount.get(c.species) ?? 0) + 1);
          }
          for (const [species, count] of speciesCount.entries()) {
            if (count >= 2 && unit.creatures.length < cap) {
              unit.creatures.push({ species, docile: true });
              break;
            }
          }
        }
      }
    }

    this.persistCounter++;
    if (this.persistCounter >= 6) {
      this.persistCounter = 0;
      this.saveAll();
    }
  }

  private async openAcuUi(player: Player, unit: AcuUnitRecord): Promise<void> {
    const cap = this.getCapacityFor(unit.roomClass);
    const roomLabel =
      unit.roomClass === "large_room" ? "Sala Grande (cap 20)" : "Sala Multiusos (cap 10)";
    const eggSummary =
      unit.eggs.length > 0
        ? unit.eggs
            .map((e) => {
              const pct = Math.min(100, Math.round((e.elapsedSeconds / e.hatchDurationSeconds) * 100));
              const remMin = Math.max(0, Math.ceil((e.hatchDurationSeconds - e.elapsedSeconds) / 60));
              return `• ${e.displayName ?? e.species}: §e${pct}%§7 (~${remMin}m)`;
            })
            .join("\n")
        : "§8Sin huevos incubando";

    const creatureSummary =
      unit.creatures.length > 0
        ? unit.creatures
            .slice(0, 6)
            .map((c) => {
              const growing =
                c.growthRequiredSeconds &&
                c.growthRequiredSeconds > 0 &&
                (c.growthElapsedSeconds ?? 0) < c.growthRequiredSeconds
                  ? ` §e(${Math.round(((c.growthElapsedSeconds ?? 0) / c.growthRequiredSeconds) * 100)}% crec.)`
                  : " §a(dócil)";
              return `• ${c.species}${growing}`;
            })
            .join("\n")
        : "§8Sin fauna aún";

    const form = new ActionFormData()
      .title("Unidad de Contención Alienígena")
      .body(
        [
          `§7Tipo de sala: §b${roomLabel}`,
          `§7Fauna dócil: §a${unit.creatures.length}/${cap} §7| Huevos: §e${unit.eggs.length}`,
          "§fIncubando:",
          eggSummary,
          "§fEspécimes:",
          creatureSummary,
        ].join("\n")
      )
      .button("Depositar Huevo del inventario")
      .button("Liberar 1 criatura al océano (dócil)")
      .button("Recoger 1 criatura (traslado seguro)")
      .button(
        unit.roomClass === "multipurpose"
          ? "Cambiar a Sala Grande (cap 20)"
          : "Cambiar a Sala Multiusos (cap 10)"
      )
      .button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !player.isValid) return;

    if (resp.selection === 0) {
      this.depositEgg(player, unit);
    } else if (resp.selection === 1) {
      this.harvestCreature(player, unit, true);
    } else if (resp.selection === 2) {
      const insideBase = PelagosBridge.getPlayerHabitat(player) !== undefined;
      this.harvestCreature(player, unit, !insideBase);
    } else if (resp.selection === 3) {
      if (unit.roomClass === "large_room" && unit.creatures.length + unit.eggs.length > ACU_CAP_MULTIPURPOSE) {
        player.sendMessage("§e[ACU]§r La sala pequeña no admite tantos huevos y criaturas.");
        return;
      }
      unit.roomClass = unit.roomClass === "multipurpose" ? "large_room" : "multipurpose";
      this.saveAll();
      player.sendMessage(
        `§b[ACU]§r Modo ajustado a ${unit.roomClass === "large_room" ? "Sala Grande (cap 20)" : "Sala Multiusos (cap 10)"}.`
      );
    }
  }

  private depositEgg(player: Player, unit: AcuUnitRecord): void {
    const cap = this.getCapacityFor(unit.roomClass);
    if (unit.creatures.length + unit.eggs.length >= cap) {
      player.sendMessage(`§e[ACU]§r Capacidad máxima alcanzada (${cap}).`);
      return;
    }

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv) return;

    for (let i = 0; i < inv.size; i++) {
      const stack = inv.getItem(i);
      if (!stack) continue;

      const specificEgg: AcuEggSpec | undefined = ACU_EGG_BY_ITEM_ID.get(stack.typeId);
      const isGeneric = stack.typeId === CREATURE_EGG_ITEM_ID;
      if (!specificEgg && !isGeneric) continue;

      if (stack.amount <= 1) inv.setItem(i, undefined);
      else {
        stack.amount -= 1;
        inv.setItem(i, stack);
      }

      if (specificEgg) {
        unit.eggs.push({
          species: specificEgg.species,
          displayName: specificEgg.displayName,
          elapsedSeconds: 0,
          hatchDurationSeconds: specificEgg.hatchSeconds,
        });
        this.saveAll();
        player.sendMessage(
          `§a[ACU]§r ${specificEgg.displayName} depositado (eclosión en ${specificEgg.hatchDays} día(s) = ${Math.round(specificEgg.hatchSeconds / 60)} min).`
        );
        return;
      }

      const species =
        GENERIC_HATCHABLE_SPECIES[Math.floor(Math.random() * GENERIC_HATCHABLE_SPECIES.length)]!;
      const hatchDur = Math.round(
        ACU_HATCH_MIN_SECONDS + Math.random() * (ACU_HATCH_MAX_SECONDS - ACU_HATCH_MIN_SECONDS)
      );
      unit.eggs.push({
        species,
        displayName: `Huevo (${species})`,
        elapsedSeconds: 0,
        hatchDurationSeconds: hatchDur,
      });
      this.saveAll();
      player.sendMessage(
        `§a[ACU]§r Huevo de §b${species}§r depositado (eclosión en ~${Math.round(hatchDur / 60)} min).`
      );
      return;
    }

    player.sendMessage("§e[ACU]§r Lleva cualquiera de los 16 huevos de criatura (`pelagos:egg_*`) en tu inventario.");
  }

  private harvestCreature(player: Player, unit: AcuUnitRecord, releaseToOcean: boolean): void {
    let index = unit.creatures.length - 1;
    while (index >= 0) {
      const c = unit.creatures[index]!;
      if ((c.growthElapsedSeconds ?? 0) >= (c.growthRequiredSeconds ?? 0)) break;
      index--;
    }
    const creature = unit.creatures[index];
    if (!creature) {
      player.sendMessage("§7[ACU]§r No hay criaturas adultas listas para sacar.");
      return;
    }

    const action = resolveAcuReleaseAction(creature.species, releaseToOcean);
    if (action.mode === "spawn_tamed") {
      const spawnLoc = this.findNearbyWaterSpawn(player, unit.location);
      if (!spawnLoc) {
        player.sendMessage("§e[ACU]§r No hay agua libre cerca. La criatura sigue en el ACU.");
        return;
      }
      let ent: Entity | undefined;
      try {
        ent = player.dimension.spawnEntity(action.entityId, spawnLoc);
        if (!ent.addTag(action.tag) && !ent.hasTag(action.tag)) throw new Error("ACU tag");
      } catch {
        try { ent?.remove(); } catch { /* Entidad ya descargada. */ }
        player.sendMessage("§e[ACU]§r No se pudo liberar. La criatura sigue en el ACU.");
        return;
      }
      unit.creatures.splice(index, 1);
      this.saveAll();
      // Los efectos cosméticos no deben ejecutar el traslado de nuevo si fallan.
      try {
        player.dimension.spawnParticle("minecraft:heart_particle", {
          x: spawnLoc.x,
          y: spawnLoc.y + 0.8,
          z: spawnLoc.z,
        });
        player.playSound("random.orb", { volume: 0.7, pitch: 1.35 });
      } catch { /* La liberación ya está confirmada. */ }
      player.sendMessage(
        `§a[ACU]§r Liberaste a §b${creature.species}§r al océano como fauna §adócil§r (${action.tag}).`
      );
      return;
    }

    try {
      const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
      const stack = new ItemStack(action.itemId, 1);
      const leftover = inv ? inv.addItem(stack) : stack;
      if (leftover) player.dimension.spawnItem(leftover, player.location);
    } catch {
      player.sendMessage("§e[ACU]§r No se pudo trasladar. La criatura sigue en el ACU.");
      return;
    }
    unit.creatures.splice(index, 1);
    this.saveAll();
    player.sendMessage(`§a[ACU]§r Recogiste una criatura dócil (${creature.species}) para traslado seguro.`);
  }

  private findNearbyWaterSpawn(player: Player, unitLoc: Vector3): Vector3 | undefined {
    if (player.isInWater) {
      const nearby = {
        x: player.location.x + 1.5,
        y: player.location.y + 0.6,
        z: player.location.z + 1.5,
      };
      if (tryGetBlock(player.dimension, nearby)?.typeId === "minecraft:water") return nearby;
    }
    const dim = player.dimension;
    for (const r of [4, 7, 10]) {
      for (const [dx, dz] of [
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ] as const) {
        const probe: Vector3 = { x: unitLoc.x + dx, y: unitLoc.y + 1, z: unitLoc.z + dz };
        const blk = tryGetBlock(dim, probe);
        if (blk?.typeId === "minecraft:water") {
          return { x: probe.x + 0.5, y: probe.y + 0.5, z: probe.z + 0.5 };
        }
      }
    }
    return undefined;
  }

  private loadAll(): void {
    const raw = loadShardedWorldString(ACU_SHARD_PREFIX);
    if (raw.length === 0) return;
    try {
      const list = JSON.parse(raw) as AcuUnitRecord[];
      if (Array.isArray(list)) {
        for (const u of list) if (u?.id) this.units.set(u.id, u);
      }
    } catch {
      // Ignorar
    }
  }

  private saveAll(): void {
    saveShardedWorldString(ACU_SHARD_PREFIX, JSON.stringify(Array.from(this.units.values())));
  }
}
