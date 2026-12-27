import {
  type BlockCustomComponent,
  EntityComponentTypes,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
} from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { CREATURE_EGG_ITEM_ID } from "../config/resources.js";
import {
  ACU_BREED_INTERVAL_SECONDS,
  ACU_CAP_LARGE_ROOM,
  ACU_CAP_MULTIPURPOSE,
  ACU_HATCH_MAX_SECONDS,
  ACU_HATCH_MIN_SECONDS,
} from "../config/worldConstants.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";

export const ACU_CORE_BLOCK_ID = "pelagos:acu_core";
export const ACU_CORE_COMPONENT_ID = "pelagos:acu_core_behavior";

const ACU_SHARD_PREFIX = "pelagos:acu_units_v1";

interface AcuEggEntry {
  readonly species: string;
  elapsedSeconds: number;
  readonly hatchDurationSeconds: number;
}

interface AcuCreatureEntry {
  readonly species: string;
  readonly docile: true;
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

const HATCHABLE_SPECIES = ["peeper", "bladderfish", "boomerang", "stalker", "crashfish"] as const;

function speciesToDropItem(species: string): string {
  switch (species) {
    case "peeper":
      return "pelagos:live_peeper";
    case "bladderfish":
      return "pelagos:live_bladderfish";
    case "boomerang":
      return "pelagos:live_boomerang";
    default:
      return "pelagos:live_peeper";
  }
}

/**
 * Unidad de Contención Alienígena — ACU (Parte 2 §3.2):
 *  - Eclosión de huevos en 1–3 días de 20 min (20–60 min).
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
    }, 100); // Cada 5 s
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

      // 1. Eclosión de huevos (1-3 días de 20 min)
      for (let i = unit.eggs.length - 1; i >= 0; i--) {
        const egg = unit.eggs[i]!;
        egg.elapsedSeconds += dtSeconds;
        if (egg.elapsedSeconds >= egg.hatchDurationSeconds && unit.creatures.length < cap) {
          unit.eggs.splice(i, 1);
          unit.creatures.push({ species: egg.species, docile: true });
        }
      }

      // 2. Crianza automática de fauna dócil si hay >= 2 de la misma especie y cupo disponible
      if (unit.creatures.length >= 2 && unit.creatures.length < cap) {
        unit.breedAccumulatorSeconds += dtSeconds;
        if (unit.breedAccumulatorSeconds >= ACU_BREED_INTERVAL_SECONDS) {
          unit.breedAccumulatorSeconds = 0;
          const speciesCount = new Map<string, number>();
          for (const c of unit.creatures) {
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
    const roomLabel = unit.roomClass === "large_room" ? "Sala Grande (cap 20)" : "Sala Multiusos (cap 10)";
    const eggSummary =
      unit.eggs.length > 0
        ? unit.eggs
            .map(
              (e) =>
                `• Huevo (${e.species}): ${Math.min(100, Math.round((e.elapsedSeconds / e.hatchDurationSeconds) * 100))}%`
            )
            .join("\n")
        : "§8Sin huevos incubando";

    const form = new ActionFormData()
      .title("Unidad de Contención Alienígena")
      .body(
        [
          `§7Tipo de sala: §b${roomLabel}`,
          `§7Fauna dócil: §a${unit.creatures.length}/${cap} §7| Huevos: §e${unit.eggs.length}`,
          eggSummary,
        ].join("\n")
      )
      .button("Depositar Huevo de Criatura")
      .button("Recoger 1 Pez Dócil criado")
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
      this.harvestCreature(player, unit);
    } else if (resp.selection === 2) {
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
      if (stack?.typeId !== CREATURE_EGG_ITEM_ID) continue;

      if (stack.amount <= 1) inv.setItem(i, undefined);
      else {
        stack.amount -= 1;
        inv.setItem(i, stack);
      }

      const species = HATCHABLE_SPECIES[Math.floor(Math.random() * HATCHABLE_SPECIES.length)]!;
      const hatchDur = Math.round(
        ACU_HATCH_MIN_SECONDS + Math.random() * (ACU_HATCH_MAX_SECONDS - ACU_HATCH_MIN_SECONDS)
      );
      unit.eggs.push({ species, elapsedSeconds: 0, hatchDurationSeconds: hatchDur });
      this.saveAll();

      player.sendMessage(
        `§a[ACU]§r Huevo de §b${species}§r depositado (eclosión en ~${Math.round(hatchDur / 60)} min).`
      );
      return;
    }

    player.sendMessage("§e[ACU]§r Necesitas un §bHuevo de Criatura§r (`pelagos:creature_egg`) en tu inventario.");
  }

  private harvestCreature(player: Player, unit: AcuUnitRecord): void {
    const creature = unit.creatures.pop();
    if (!creature) {
      player.sendMessage("§7[ACU]§r No hay criaturas adultas listas para recoger.");
      return;
    }
    this.saveAll();

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const itemId = speciesToDropItem(creature.species);
    const stack = new ItemStack(itemId, 1);
    const leftover = inv ? inv.addItem(stack) : stack;
    if (leftover) player.dimension.spawnItem(leftover, player.location);
    player.sendMessage(`§a[ACU]§r Recogiste una criatura dócil (${creature.species}).`);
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
