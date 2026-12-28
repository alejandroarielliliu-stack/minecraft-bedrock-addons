import {
  type BlockCustomComponent,
  type Dimension,
  type Entity,
  EntityComponentTypes,
  EntityDamageCause,
  EquipmentSlot,
  ItemStack,
  Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { STALKER_FEED_FISH_IDS } from "../config/consumables.js";
import {
  CAVE_SULFUR_ITEM_ID,
  METAL_SALVAGE_ITEM_ID,
  STALKER_TOOTH_ITEM_ID,
} from "../config/resources.js";
import { distance3D, normalizeVector3, subnauticaHpToEntityHp } from "../core/mathUtils.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { GameModeManager } from "./gameModes.js";

export const CRASHFISH_ENTITY_ID = "pelagos:crashfish";
export const STALKER_ENTITY_ID = "pelagos:stalker";
export const SULFUR_PLANT_BLOCK_ID = "pelagos:sulfur_plant";
export const SULFUR_PLANT_COMPONENT_ID = "pelagos:sulfur_plant_behavior";

const SULFUR_PLANTS_SHARD_PREFIX = "pelagos:sulfur_plants_v1";

// ── Constantes exactas Parte 2 §2.2 ───────────────────────────────────────────
const CRASHFISH_DETECT_RADIUS = 15;
const CRASHFISH_INFLATE_RADIUS = 5;
const CRASHFISH_EXPLOSION_RADIUS = 5;
const CRASHFISH_EXPLOSION_SUBNAUTICA_DMG = 50;
const CRASHFISH_RESPAWN_SECONDS = 90;
const STALKER_TOOTH_DROP_CHANCE = 0.25; // 25% al morder Chatarra Metálica
const STALKER_DOCILE_TICKS = 30 * 20; // 30 s dócil al darle un pez

interface SulfurPlantRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  nextSpawnTick: number;
  activeCrashfishId?: string;
}

interface CrashfishRuntime {
  readonly entityId: string;
  readonly plantId?: string;
  inflatingTicks: number;
}

interface StalkerRuntime {
  docileUntilTick: number;
  carryingSalvage: boolean;
  lastBiteTick: number;
}

/**
 * Fauna Puntual (Parte 2 §2.2):
 *  - Crashfish (25 HP, 10 m/s): detecta a 15 m, infla a 5 m, explota (50 daño en 5 m);
 *    matarlo antes cancela la explosión; destruir su planta de azufre anula el respawn.
 *  - Stalker (300 HP): busca y carga Chatarra Metálica (`pelagos:metal_salvage`);
 *    25% de soltar Diente de Stalker (`pelagos:stalker_tooth`) al morderla;
 *    darle peces lo vuelve dócil temporalmente.
 */
export class FaunaSystem {
  private readonly sulfurPlants = new Map<string, SulfurPlantRecord>();
  private readonly crashfishes = new Map<string, CrashfishRuntime>();
  private readonly stalkers = new Map<string, StalkerRuntime>();
  private runHandle: number | undefined;
  private loaded = false;

  constructor(private readonly gameModes: GameModeManager) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const plantComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.registerSulfurPlant(event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        const id = `${event.block.dimension.id}:${event.block.x},${event.block.y},${event.block.z}`;
        // Destruir su planta anula el respawn (§2.2) y entrega Azufre de Cueva
        this.sulfurPlants.delete(id);
        this.savePlants();
        try {
          event.block.dimension.spawnItem(
            new ItemStack(CAVE_SULFUR_ITEM_ID, 1),
            event.block.center()
          );
        } catch {
          // Ignorar
        }
      },
    };
    startupEvent.blockComponentRegistry.registerCustomComponent(
      SULFUR_PLANT_COMPONENT_ID,
      plantComp
    );
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadPlants();

    // Matarlo antes cancela explosión (limpia estado al morir)
    world.afterEvents.entityDie.subscribe((event) => {
      const dead = event.deadEntity;
      if (dead.typeId === CRASHFISH_ENTITY_ID) {
        this.crashfishes.delete(dead.id);
      } else if (dead.typeId === STALKER_ENTITY_ID) {
        this.stalkers.delete(dead.id);
      }
    });

    // Darle peces al Stalker lo vuelve dócil brevemente
    world.afterEvents.playerInteractWithEntity.subscribe((event) => {
      if (event.target.typeId !== STALKER_ENTITY_ID) return;
      this.handleStalkerInteract(event.player, event.target);
    });

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, 5);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.savePlants();
  }

  public registerSulfurPlant(dimensionId: string, loc: Vector3): void {
    const pos = { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) };
    const id = `${dimensionId}:${pos.x},${pos.y},${pos.z}`;
    if (this.sulfurPlants.has(id)) return;
    this.sulfurPlants.set(id, {
      id,
      dimensionId,
      location: pos,
      nextSpawnTick: 0,
    });
    this.savePlants();
  }

  private handleStalkerInteract(player: Player, stalker: Entity): void {
    const eq = player.getComponent(EntityComponentTypes.Equippable);
    const held = eq?.getEquipment(EquipmentSlot.Mainhand);
    if (!held || !STALKER_FEED_FISH_IDS.has(held.typeId)) {
      return;
    }

    if (held.amount <= 1) {
      eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
    } else {
      held.amount -= 1;
      eq!.setEquipment(EquipmentSlot.Mainhand, held);
    }

    const rt = this.getOrCreateStalker(stalker.id);
    rt.docileUntilTick = system.currentTick + STALKER_DOCILE_TICKS;

    try {
      stalker.dimension.spawnParticle("minecraft:heart_particle", {
        x: stalker.location.x,
        y: stalker.location.y + 1.0,
        z: stalker.location.z,
      });
      player.playSound("random.burp", { volume: 0.5, pitch: 0.85 });
    } catch {
      // Ignorar
    }
    player.sendMessage("§a[Stalker]§r Has alimentado al Stalker: estará dócil durante 30 s.");
  }

  private getOrCreateStalker(entityId: string): StalkerRuntime {
    let rt = this.stalkers.get(entityId);
    if (!rt) {
      rt = { docileUntilTick: 0, carryingSalvage: false, lastBiteTick: 0 };
      this.stalkers.set(entityId, rt);
    }
    return rt;
  }

  private tick(): void {
    const nowTick = system.currentTick;
    const players = world.getAllPlayers().filter((p) => p.isValid);
    if (players.length === 0) return;

    // 1. Revisar Plantas de Azufre -> lanzar Crashfish si jugador entra a <= 15 m
    if (nowTick % 10 === 0) {
      for (const plant of this.sulfurPlants.values()) {
        if (plant.nextSpawnTick > nowTick) continue;
        if (plant.activeCrashfishId) {
          const existing = world.getEntity(plant.activeCrashfishId);
          if (existing?.isValid) continue;
          plant.activeCrashfishId = undefined;
        }

        const nearPlayer = players.find(
          (p) =>
            p.dimension.id === plant.dimensionId &&
            !this.gameModes.isCreative(p) &&
            distance3D(p.location, plant.location) <= CRASHFISH_DETECT_RADIUS
        );
        if (!nearPlayer) continue;

        try {
          const dim = world.getDimension(plant.dimensionId);
          const fish = dim.spawnEntity(CRASHFISH_ENTITY_ID, {
            x: plant.location.x + 0.5,
            y: plant.location.y + 0.8,
            z: plant.location.z + 0.5,
          });
          plant.activeCrashfishId = fish.id;
          plant.nextSpawnTick = nowTick + CRASHFISH_RESPAWN_SECONDS * 20;
          this.crashfishes.set(fish.id, { entityId: fish.id, plantId: plant.id, inflatingTicks: 0 });
          dim.playSound("mob.ghast.scream", plant.location, { volume: 0.7, pitch: 1.7 });
        } catch {
          // Chunk no cargado
        }
      }
    }

    // 2. Actualizar Crashfish y Stalkers activos cerca de los jugadores
    const seenCrash = new Set<string>();
    const seenStalker = new Set<string>();

    for (const player of players) {
      let dim: Dimension;
      try {
        dim = player.dimension;
      } catch {
        continue;
      }

      // Crashfish cercanos
      try {
        const nearbyCrash = dim.getEntities({
          type: CRASHFISH_ENTITY_ID,
          location: player.location,
          maxDistance: 24,
        });
        for (const fish of nearbyCrash) {
          if (!fish.isValid || seenCrash.has(fish.id)) continue;
          seenCrash.add(fish.id);
          this.tickCrashfish(fish, players);
        }
      } catch {
        // Ignorar
      }

      // Stalkers cercanos
      if (nowTick % 10 === 0) {
        try {
          const nearbyStalkers = dim.getEntities({
            type: STALKER_ENTITY_ID,
            location: player.location,
            maxDistance: 32,
          });
          for (const stalker of nearbyStalkers) {
            if (!stalker.isValid || seenStalker.has(stalker.id)) continue;
            seenStalker.add(stalker.id);
            this.tickStalker(stalker, players, nowTick);
          }
        } catch {
          // Ignorar
        }
      }
    }
  }

  private tickCrashfish(fish: Entity, players: readonly Player[]): void {
    if (fish.hasTag("pelagos_tamed")) return;
    const health = fish.getComponent(EntityComponentTypes.Health);
    if (!health || health.currentValue <= 0) {
      // Muerto antes de explotar -> cancela explosión
      this.crashfishes.delete(fish.id);
      return;
    }

    let rt = this.crashfishes.get(fish.id);
    if (!rt) {
      rt = { entityId: fish.id, inflatingTicks: 0 };
      this.crashfishes.set(fish.id, rt);
    }

    // Buscar jugador objetivo más cercano dentro de 15 m
    let target: Player | undefined;
    let bestDist = CRASHFISH_DETECT_RADIUS;
    for (const p of players) {
      if (p.dimension.id !== fish.dimension.id || this.gameModes.isCreative(p)) continue;
      const d = distance3D(fish.location, p.location);
      if (d <= bestDist) {
        bestDist = d;
        target = p;
      }
    }

    if (!target) return;

    // Embestida rápida hacia el jugador (~10 m/s = 0.5 bloques/tick)
    const dir = normalizeVector3({
      x: target.location.x - fish.location.x,
      y: target.location.y + 0.8 - fish.location.y,
      z: target.location.z - fish.location.z,
    });
    try {
      fish.applyImpulse({ x: dir.x * 0.42, y: dir.y * 0.35, z: dir.z * 0.42 });
    } catch {
      // Ignorar
    }

    // Al llegar a <= 5 m se infla y explota (50 daño Subnautica en radio 5 m)
    if (bestDist <= CRASHFISH_INFLATE_RADIUS || rt.inflatingTicks > 0) {
      rt.inflatingTicks += 5;
      try {
        fish.dimension.spawnParticle("minecraft:basic_smoke_particle", fish.location);
      } catch {
        // Ignorar
      }

      if (rt.inflatingTicks >= 15) {
        this.detonateCrashfish(fish);
      }
    }
  }

  private detonateCrashfish(fish: Entity): void {
    const loc = { ...fish.location };
    const dim = fish.dimension;
    this.crashfishes.delete(fish.id);

    try {
      fish.remove();
    } catch {
      // Ignorar
    }

    try {
      dim.createExplosion(loc, 2.2, {
        breaksBlocks: false,
        causesFire: false,
        allowUnderwater: true,
      });
    } catch {
      // Ignorar
    }

    // Aplicar 50 daño Subnautica exacto (escalado al HP máximo) en radio 5 m
    for (const p of world.getAllPlayers()) {
      if (!p.isValid || p.dimension.id !== dim.id || this.gameModes.isCreative(p)) continue;
      const d = distance3D(loc, p.location);
      if (d > CRASHFISH_EXPLOSION_RADIUS) continue;
      const health = p.getComponent(EntityComponentTypes.Health);
      const maxHp = health?.effectiveMax ?? 20;
      const falloff = 1 - (d / CRASHFISH_EXPLOSION_RADIUS) * 0.35;
      const dmg = Math.max(
        1,
        Math.round(subnauticaHpToEntityHp(CRASHFISH_EXPLOSION_SUBNAUTICA_DMG * falloff, maxHp))
      );
      try {
        p.applyDamage(dmg, { cause: EntityDamageCause.entityExplosion });
      } catch {
        // Ignorar
      }
    }
  }

  private tickStalker(stalker: Entity, players: readonly Player[], nowTick: number): void {
    const rt = this.getOrCreateStalker(stalker.id);
    const dim = stalker.dimension;

    // 1. Buscar ítems de Chatarra Metálica o peces arrojados cerca
    try {
      const items = dim.getEntities({
        type: "minecraft:item",
        location: stalker.location,
        maxDistance: 14,
      });

      for (const itemEnt of items) {
        if (!itemEnt.isValid) continue;
        const itemComp = itemEnt.getComponent(EntityComponentTypes.Item);
        const stack = itemComp?.itemStack;
        if (!stack) continue;

        // Si le arrojan un pez, se lo come y queda dócil 30 s
        if (STALKER_FEED_FISH_IDS.has(stack.typeId)) {
          const dist = distance3D(stalker.location, itemEnt.location);
          if (dist <= 2.4) {
            itemEnt.remove();
            rt.docileUntilTick = nowTick + STALKER_DOCILE_TICKS;
            dim.spawnParticle("minecraft:heart_particle", stalker.location);
            return;
          }
          const dir = normalizeVector3({
            x: itemEnt.location.x - stalker.location.x,
            y: itemEnt.location.y - stalker.location.y,
            z: itemEnt.location.z - stalker.location.z,
          });
          stalker.applyImpulse({ x: dir.x * 0.25, y: dir.y * 0.2, z: dir.z * 0.25 });
          return;
        }

        // Busca y muerde Chatarra Metálica -> 25% de soltar Diente de Stalker (§2.2)
        if (stack.typeId === METAL_SALVAGE_ITEM_ID) {
          const dist = distance3D(stalker.location, itemEnt.location);
          if (dist <= 2.5 && nowTick - rt.lastBiteTick >= 60) {
            rt.lastBiteTick = nowTick;
            rt.carryingSalvage = true;
            dim.playSound("dig.copper", stalker.location, { volume: 0.7, pitch: 0.75 });
            if (Math.random() < STALKER_TOOTH_DROP_CHANCE) {
              dim.spawnItem(new ItemStack(STALKER_TOOTH_ITEM_ID, 1), {
                x: stalker.location.x,
                y: stalker.location.y + 0.5,
                z: stalker.location.z,
              });
              dim.playSound("random.orb", stalker.location, { volume: 0.6, pitch: 1.4 });
            }
            // Empuja la chatarra suavemente como si jugara/la trasladara
            itemEnt.applyImpulse({
              x: (Math.random() - 0.5) * 0.3,
              y: 0.15,
              z: (Math.random() - 0.5) * 0.3,
            });
            return;
          }
          if (dist > 2.5) {
            const dir = normalizeVector3({
              x: itemEnt.location.x - stalker.location.x,
              y: itemEnt.location.y - stalker.location.y,
              z: itemEnt.location.z - stalker.location.z,
            });
            stalker.applyImpulse({ x: dir.x * 0.24, y: dir.y * 0.2, z: dir.z * 0.24 });
            return;
          }
        }
      }
    } catch {
      // Ignorar
    }

    // 2. Si NO está dócil (ni criado en ACU), territorialidad leve hacia jugadores muy cercanos (< 6 m)
    if (stalker.hasTag("pelagos_tamed")) return;
    if (nowTick < rt.docileUntilTick) return;
    if (nowTick - rt.lastBiteTick < 40) return;

    for (const p of players) {
      if (p.dimension.id !== dim.id || this.gameModes.isCreative(p)) continue;
      const dist = distance3D(stalker.location, p.location);
      if (dist <= 2.3) {
        rt.lastBiteTick = nowTick;
        const health = p.getComponent(EntityComponentTypes.Health);
        const dmg = Math.max(1, Math.round(subnauticaHpToEntityHp(30, health?.effectiveMax ?? 20)));
        try {
          p.applyDamage(dmg, { cause: EntityDamageCause.entityAttack, damagingEntity: stalker });
          dim.playSound("mob.dolphin.attack", stalker.location, { volume: 0.7, pitch: 0.7 });
        } catch {
          // Ignorar
        }
        break;
      }
    }
  }

  private loadPlants(): void {
    const raw = loadShardedWorldString(SULFUR_PLANTS_SHARD_PREFIX);
    if (raw.length === 0) return;
    try {
      const list = JSON.parse(raw) as SulfurPlantRecord[];
      if (Array.isArray(list)) {
        for (const p of list) if (p?.id) this.sulfurPlants.set(p.id, p);
      }
    } catch {
      // Ignorar
    }
  }

  private savePlants(): void {
    saveShardedWorldString(
      SULFUR_PLANTS_SHARD_PREFIX,
      JSON.stringify(Array.from(this.sulfurPlants.values()))
    );
  }
}
