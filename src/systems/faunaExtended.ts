import {
  type BlockCustomComponent,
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
import { EDIBLE_FISH_SPECS } from "../config/consumables.js";
import { THERMOBLADE_ITEM_ID } from "../config/gear.js";
import { OUTCROPS, REEFBACK_BARNACLE_BLOCK_ID } from "../config/outcrop_config.js";
import { GAS_POD_ITEM_ID } from "../config/resources.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { clamp, distance3D, normalizeVector3, subnauticaHpToEntityHp } from "../core/mathUtils.js";
import { getPlayerPelagosGear, isWaterLikeBlock, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import { drawWeightedShuffleBag } from "../core/shuffle_bag.js";
import type { GameModeManager } from "./gameModes.js";
import type { VitalsSystem } from "./vitals.js";

// ── Entity & Block IDs (Bloque 4 §1) ──────────────────────────────────────────
export const GASOPOD_ENTITY_ID = "pelagos:gasopod";
export const AMPEEL_ENTITY_ID = "pelagos:ampeel";
export const BLEEDER_ENTITY_ID = "pelagos:bleeder";
export const CRABSNAKE_ENTITY_ID = "pelagos:crabsnake";
export const BONESHARK_ENTITY_ID = "pelagos:boneshark";
export const SAND_SHARK_ENTITY_ID = "pelagos:sand_shark";
export const RIVER_PROWLER_ENTITY_ID = "pelagos:river_prowler";
export const LAVA_LIZARD_ENTITY_ID = "pelagos:lava_lizard";
export const CAVE_CRAWLER_ENTITY_ID = "pelagos:cave_crawler";
export const BLOOD_CRAWLER_ENTITY_ID = "pelagos:blood_crawler";
export const REEFBACK_ENTITY_ID = "pelagos:reefback";
export const CUDDLEFISH_ENTITY_ID = "pelagos:cuddlefish";
export const RABBIT_RAY_ENTITY_ID = "pelagos:rabbit_ray";
export const JELLYRAY_ENTITY_ID = "pelagos:jellyray";
export const SHUTTLEBUG_ENTITY_ID = "pelagos:shuttlebug";

export const TIGER_PLANT_BLOCK_ID = "pelagos:tiger_plant";
export const TIGER_PLANT_COMPONENT_ID = "pelagos:tiger_plant_behavior";
export const GAS_POD_BLOCK_ID = "pelagos:gas_pod_node";
export const GAS_POD_BLOCK_COMPONENT_ID = "pelagos:gas_pod_node_behavior";

const TIGER_PLANTS_SHARD_PREFIX = "pelagos:tiger_plants_v1";

// ── Constantes exactas de combate Bloque 4 §1 ─────────────────────────────────
export const FAUNA_DAMAGE = {
  AMPEEL_BITE: 45,
  AMPEEL_SHOCK: 15,
  BLEEDER_TICK: 5,
  BLEEDER_FOOD_DRAIN: 4,
  CRABSNAKE_BITE: 35,
  STANDARD_PREDATOR_BITE: 30,
  LAVA_LIZARD_SPIT: 50,
  CRAWLER_LEAP: 15,
  TIGER_PLANT_THORN: 10,
  GAS_CLOUD_DPS: 5,
} as const;

export const SWIMMING_FISH_ENTITY_PREFIX = "pelagos:fish_";
const VALID_FISH_SLUGS = new Set<string>(EDIBLE_FISH_SPECS.map((f) => f.slug));

interface TigerPlantRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  cooldownSeconds: number;
}

interface ActiveGasPod {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  fuseSeconds: number;
}

interface ActiveGasCloud {
  readonly dimensionId: string;
  readonly center: Vector3;
  readonly radius: number;
  remainingSeconds: number;
}

interface CuddlefishPetState {
  ownerId: string;
  following: boolean;
}

/**
 * Fórmula pura — Espina de Planta Tigre (Bloque 4 §1.1):
 *  - 10 daño base.
 *  - Traje de Buceo Reforzado bloquea el 100% del daño (retorna 0).
 */
export function computeTigerPlantThornDamage(hasReinforcedDiveSuit: boolean): number {
  return hasReinforcedDiveSuit ? 0 : FAUNA_DAMAGE.TIGER_PLANT_THORN;
}

/**
 * Fórmula pura — Ampeel (Bloque 4 §1.1):
 *  - Mordida: 45 + Choque: 15 = 60 daño total.
 *  - Retorno cuerpo a cuerpo (al golpearlo): 15 daño eléctrico.
 */
export function computeAmpeelDamage(kind: "bite" | "melee_thorns"): number {
  return kind === "bite"
    ? FAUNA_DAMAGE.AMPEEL_BITE + FAUNA_DAMAGE.AMPEEL_SHOCK
    : FAUNA_DAMAGE.AMPEEL_SHOCK;
}

/**
 * Duración aleatoria de mecha de cápsula de Gasopod: 3 a 5 s exactos (§1.1).
 */
export function rollGasPodFuseSeconds(random: () => number = Math.random): number {
  return Math.round((3 + clamp(random(), 0, 1) * 2) * 10) / 10;
}

/**
 * Fauna Restante de PELAGOS (Bloque 4 §1.1 y §1.2):
 *  - Gasopod (cápsulas recogibles / nube tóxica DoT), Ampeel (45+15 & retorno melee),
 *    Bleeder (se adhiere drenando vida y Comida en vitals.ts), Crabsnake (emboscada),
 *    Boneshark (atraído por luces), Sand Shark (emboscada en arena), River Prowler,
 *    Lava Lizard (escupitajo 50 + inmune a calor), Cave/Blood Crawler, Planta Tigre (10 dmg,
 *    bloqueado 100% por Traje Reforzado + hook de fuga a Parte 1), Reefback (percebes 90/10),
 *    Cuddlefish (mascota seguir/esperar), ambiental pasiva y los 14 peces comestibles nadando.
 */
export class FaunaExtendedSystem {
  private readonly tigerPlants = new Map<string, TigerPlantRecord>();
  private readonly gasPods = new Map<string, ActiveGasPod>();
  private readonly gasClouds: ActiveGasCloud[] = [];
  private readonly attachedBleeders = new Map<string, string>(); // bleederEntityId -> playerId
  private readonly cuddlefishPets = new Map<string, CuddlefishPetState>();
  private readonly attackCooldowns = new Map<string, number>();
  private readonly reefbackHarvestCooldown = new Map<string, number>();
  private readonly hiddenCrabsnakes = new Set<string>();
  private runHandle: number | undefined;
  private persistCounter = 0;
  private loaded = false;

  constructor(
    private readonly gameModes: GameModeManager,
    private readonly vitals: VitalsSystem
  ) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const tigerComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.registerTigerPlant(event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        const id = this.blockKey(event.block.dimension.id, event.block.location);
        this.tigerPlants.delete(id);
        this.saveTigerPlants();
      },
    };

    const podComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.pickupGasPod(event.player, event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        this.gasPods.delete(this.blockKey(event.block.dimension.id, event.block.location));
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(TIGER_PLANT_COMPONENT_ID, tigerComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(GAS_POD_BLOCK_COMPONENT_ID, podComp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadTigerPlants();

    // Asegurar registro explícito de Lava Lizard como inmune a calor en PelagosBridge
    PelagosBridge.registerHeatImmuneEntityType(LAVA_LIZARD_ENTITY_ID);

    // Consistencia Bloque 4 + Parte 1B §1.4: Crabsnakes ocultos son inmunes al Rifle de Estasis
    PelagosBridge.registerStasisImmunePredicate(
      (typeId, entityId) => typeId === CRABSNAKE_ENTITY_ID && this.hiddenCrabsnakes.has(entityId)
    );

    // 1. Ampeel retorno melee + Bleeder soltarse al golpear
    world.afterEvents.entityHitEntity.subscribe((event) => {
      const attacker = event.damagingEntity;
      const target = event.hitEntity;
      if (!(attacker instanceof Player) || !target.isValid) return;

      if (
        target.typeId === AMPEEL_ENTITY_ID &&
        !target.hasTag("pelagos_tamed") &&
        !this.gameModes.isCreative(attacker)
      ) {
        this.applySubnauticaDamage(attacker, computeAmpeelDamage("melee_thorns"), EntityDamageCause.lightning);
        try {
          attacker.dimension.spawnParticle("minecraft:blue_flame_particle", attacker.location);
          attacker.playSound("random.fizz", { volume: 0.65, pitch: 1.7 });
          attacker.onScreenDisplay.setActionBar("§b⚡ ¡Descarga eléctrica del Ampeel! (-15 daño)");
        } catch {
          // Ignorar
        }
      }

      if (target.typeId === BLEEDER_ENTITY_ID && this.attachedBleeders.get(target.id) === attacker.id) {
        this.attachedBleeders.delete(target.id);
        attacker.sendMessage("§a[PELAGOS]§r ¡Te quitaste el Bleeder de encima!");
      }
    });

    // 2. Al morir peces nadando: Termocuchillo entrega variante cocinada, normal entrega viva
    world.afterEvents.entityDie.subscribe((event) => {
      const dead = event.deadEntity;
      this.attachedBleeders.delete(dead.id);
      this.cuddlefishPets.delete(dead.id);
      this.attackCooldowns.delete(dead.id);
      this.hiddenCrabsnakes.delete(dead.id);

      if (!dead.typeId.startsWith(SWIMMING_FISH_ENTITY_PREFIX)) return;
      const slug = dead.typeId.slice(SWIMMING_FISH_ENTITY_PREFIX.length);
      if (!VALID_FISH_SLUGS.has(slug)) return;

      const killer = event.damageSource.damagingEntity;
      let useCooked = false;
      if (killer instanceof Player) {
        const held = killer.getComponent(EntityComponentTypes.Equippable)?.getEquipment(EquipmentSlot.Mainhand);
        if (held?.typeId === THERMOBLADE_ITEM_ID) {
          useCooked = true;
        }
      }

      const dropId = useCooked ? `pelagos:cooked_${slug}` : `pelagos:live_${slug}`;
      try {
        dead.dimension.spawnItem(new ItemStack(dropId, 1), dead.location);
      } catch {
        // Ignorar
      }
    });

    // 3. Interacción directa con peces comestibles (captura), Cuddlefish (seguir/esperar) y Reefback (percebes)
    world.afterEvents.playerInteractWithEntity.subscribe((event) => {
      const { player, target } = event;
      if (!player.isValid || !target.isValid) return;

      // Captura directa de cualquiera de los 14 peces comestibles nadando
      if (target.typeId.startsWith(SWIMMING_FISH_ENTITY_PREFIX)) {
        const slug = target.typeId.slice(SWIMMING_FISH_ENTITY_PREFIX.length);
        if (!VALID_FISH_SLUGS.has(slug)) return;
        const itemId = `pelagos:live_${slug}`;
        const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
        const stack = new ItemStack(itemId, 1);
        const left = inv ? inv.addItem(stack) : stack;
        if (left) player.dimension.spawnItem(left, player.location);
        try {
          target.remove();
          player.playSound("random.pop", { volume: 0.6, pitch: 1.3 });
        } catch {
          // Ignorar
        }
        return;
      }

      // Cuddlefish: alterna seguir / esperar
      if (target.typeId === CUDDLEFISH_ENTITY_ID) {
        const prev = this.cuddlefishPets.get(target.id);
        const nextFollow = prev ? !prev.following : true;
        this.cuddlefishPets.set(target.id, { ownerId: player.id, following: nextFollow });
        try {
          target.dimension.spawnParticle("minecraft:heart_particle", {
            x: target.location.x,
            y: target.location.y + 0.8,
            z: target.location.z,
          });
          player.playSound("random.orb", { volume: 0.65, pitch: nextFollow ? 1.4 : 0.9 });
        } catch {
          // Ignorar
        }
        player.sendMessage(
          nextFollow
            ? "§b[CUDDLEFISH]§r ¡Tu Cuddlefish ahora te seguirá!"
            : "§b[CUDDLEFISH]§r Tu Cuddlefish esperará aquí."
        );
        return;
      }

      // Reefback: cosecha Percebes de su lomo usando el Shuffle-Bag 90% Cobre / 10% Plata
      if (target.typeId === REEFBACK_ENTITY_ID) {
        const now = system.currentTick;
        const prevTick = this.reefbackHarvestCooldown.get(target.id) ?? -200;
        if (now - prevTick < 120) {
          player.sendMessage("§7[REEFBACK]§r Ya cosechaste los percebes de este Reefback hace poco.");
          return;
        }
        this.reefbackHarvestCooldown.set(target.id, now);
        this.harvestReefbackBarnacle(player, target);
      }
    });

    this.runHandle = system.runInterval(() => {
      this.tick(0.5);
    }, 10); // Cada 0.5 s
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveTigerPlants();
  }

  public registerTigerPlant(dimensionId: string, location: Vector3): void {
    const id = this.blockKey(dimensionId, location);
    if (this.tigerPlants.has(id)) return;
    this.tigerPlants.set(id, {
      id,
      dimensionId,
      location: { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) },
      cooldownSeconds: 0,
    });
    this.saveTigerPlants();
  }

  private tick(dtSeconds: number): void {
    const players = world.getAllPlayers().filter((p) => p.isValid);
    if (players.length === 0) return;

    const lights = PelagosBridge.getActiveLightSources();
    const processedEntities = new Set<string>();

    for (const player of players) {
      const nearby = player.dimension.getEntities({
        location: player.location,
        maxDistance: 28,
      });

      for (const ent of nearby) {
        if (!ent.isValid || processedEntities.has(ent.id)) continue;
        processedEntities.add(ent.id);
        if (ent.hasTag("pelagos_tamed") && ent.typeId !== CUDDLEFISH_ENTITY_ID) {
          continue;
        }

        switch (ent.typeId) {
          case GASOPOD_ENTITY_ID:
            this.tickGasopod(ent, players);
            break;
          case AMPEEL_ENTITY_ID:
            this.tickPredator(ent, players, 12, 3.0, computeAmpeelDamage("bite"), 2.2, EntityDamageCause.lightning);
            break;
          case BLEEDER_ENTITY_ID:
            this.tickBleeder(ent, players);
            break;
          case CRABSNAKE_ENTITY_ID: {
            const close = players.some(
              (p) => p.dimension.id === ent.dimension.id && distance3D(p.location, ent.location) <= 7.5
            );
            if (!close) {
              this.hiddenCrabsnakes.add(ent.id);
            } else {
              this.hiddenCrabsnakes.delete(ent.id);
              this.tickPredator(ent, players, 7.5, 2.5, FAUNA_DAMAGE.CRABSNAKE_BITE, 2.0);
            }
            break;
          }
          case BONESHARK_ENTITY_ID:
            this.tickBoneshark(ent, players, lights);
            break;
          case SAND_SHARK_ENTITY_ID:
            this.tickPredator(ent, players, 7.0, 2.6, FAUNA_DAMAGE.STANDARD_PREDATOR_BITE, 1.8);
            break;
          case RIVER_PROWLER_ENTITY_ID:
            this.tickPredator(ent, players, 14.0, 2.8, FAUNA_DAMAGE.STANDARD_PREDATOR_BITE, 1.8);
            break;
          case LAVA_LIZARD_ENTITY_ID:
            this.tickLavaLizard(ent, players);
            break;
          case CAVE_CRAWLER_ENTITY_ID:
          case BLOOD_CRAWLER_ENTITY_ID:
            this.tickCrawler(ent, players);
            break;
          case CUDDLEFISH_ENTITY_ID:
            this.tickCuddlefish(ent);
            break;
        }
      }
    }

    this.tickGasPodsAndClouds(dtSeconds, players);
    this.tickTigerPlants(dtSeconds, players);

    this.persistCounter++;
    if (this.persistCounter >= 20) {
      this.persistCounter = 0;
      this.saveTigerPlants();
    }
  }

  private tickGasopod(ent: Entity, players: readonly Player[]): void {
    const now = system.currentTick;
    if ((this.attackCooldowns.get(ent.id) ?? -200) > now) return;

    const closePlayer = players.find(
      (p) => p.dimension.id === ent.dimension.id && distance3D(p.location, ent.location) <= 6.5
    );
    if (!closePlayer) return;

    this.attackCooldowns.set(ent.id, now + 100); // Cada 5 s al acercarse

    // Liberar 2 cápsulas de gas recogibles antes de explotar (3-5 s)
    for (let i = 0; i < 2; i++) {
      const pos: Vector3 = {
        x: Math.floor(ent.location.x + (Math.random() - 0.5) * 3),
        y: Math.floor(ent.location.y),
        z: Math.floor(ent.location.z + (Math.random() - 0.5) * 3),
      };
      const blk = tryGetBlock(ent.dimension, pos);
      if (!blk) continue;
      const isWater = isWaterLikeBlock(blk);
      if (!isWater && blk.typeId !== "minecraft:air") continue;
      try {
        blk.setType(GAS_POD_BLOCK_ID);
        if (isWater) blk.setWaterlogged(true);
        const id = this.blockKey(ent.dimension.id, pos);
        this.gasPods.set(id, {
          id,
          dimensionId: ent.dimension.id,
          location: pos,
          fuseSeconds: rollGasPodFuseSeconds(),
        });
      } catch {
        // Ignorar
      }
    }

    try {
      ent.dimension.playSound("bubble.pop", ent.location, { volume: 0.7, pitch: 0.65 });
    } catch {
      // Ignorar
    }
  }

  private pickupGasPod(player: Player, dimensionId: string, location: Vector3): void {
    const id = this.blockKey(dimensionId, location);
    this.gasPods.delete(id);
    const blk = tryGetBlock(player.dimension, location);
    if (blk?.typeId === GAS_POD_BLOCK_ID) {
      try {
        blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
      } catch {
        // Ignorar
      }
    }
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const stack = new ItemStack(GAS_POD_ITEM_ID, 1);
    const left = inv ? inv.addItem(stack) : stack;
    if (left) player.dimension.spawnItem(left, player.location);
    try {
      player.playSound("random.pop", { volume: 0.65, pitch: 1.25 });
    } catch {
      // Ignorar
    }
    player.sendMessage("§a[GASOPOD]§r ¡Cápsula de Gas recogida antes de detonar!");
  }

  private tickGasPodsAndClouds(dtSeconds: number, players: readonly Player[]): void {
    for (const [id, pod] of this.gasPods) {
      pod.fuseSeconds -= dtSeconds;
      if (pod.fuseSeconds > 0) continue;

      this.gasPods.delete(id);
      let dim;
      try {
        dim = world.getDimension(pod.dimensionId);
      } catch {
        continue;
      }
      const blk = tryGetBlock(dim, pod.location);
      if (blk?.typeId === GAS_POD_BLOCK_ID) {
        try {
          blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
        } catch {
          // Ignorar
        }
      }

      this.gasClouds.push({
        dimensionId: pod.dimensionId,
        center: { x: pod.location.x + 0.5, y: pod.location.y + 0.5, z: pod.location.z + 0.5 },
        radius: 4.5,
        remainingSeconds: 4.0,
      });
      try {
        dim.playSound("random.fizz", pod.location, { volume: 0.8, pitch: 0.7 });
      } catch {
        // Ignorar
      }
    }

    for (let i = this.gasClouds.length - 1; i >= 0; i--) {
      const cloud = this.gasClouds[i]!;
      cloud.remainingSeconds -= dtSeconds;
      if (cloud.remainingSeconds <= 0) {
        this.gasClouds.splice(i, 1);
        continue;
      }

      try {
        const dim = world.getDimension(cloud.dimensionId);
        dim.spawnParticle("minecraft:villager_happy", {
          x: cloud.center.x + (Math.random() - 0.5) * 3,
          y: cloud.center.y + (Math.random() - 0.5) * 2,
          z: cloud.center.z + (Math.random() - 0.5) * 3,
        });
      } catch {
        // Ignorar
      }

      for (const p of players) {
        if (p.dimension.id !== cloud.dimensionId || this.gameModes.isCreative(p)) continue;
        if (distance3D(p.location, cloud.center) <= cloud.radius) {
          this.applySubnauticaDamage(p, FAUNA_DAMAGE.GAS_CLOUD_DPS * dtSeconds, EntityDamageCause.magic);
        }
      }
    }
  }

  private tickBleeder(ent: Entity, players: readonly Player[]): void {
    const now = system.currentTick;
    let targetId = this.attachedBleeders.get(ent.id);

    if (!targetId) {
      const victim = players.find(
        (p) =>
          p.dimension.id === ent.dimension.id &&
          !this.gameModes.isCreative(p) &&
          distance3D(p.location, ent.location) <= 2.4
      );
      if (victim) {
        this.attachedBleeders.set(ent.id, victim.id);
        targetId = victim.id;
        victim.sendMessage("§c[BLEEDER]§r ¡Un Bleeder se adhirió a ti! Golpéalo para soltarlo.");
      } else {
        // Nadar suavemente hacia jugador cercano (<= 10 m)
        const near = players.find(
          (p) => p.dimension.id === ent.dimension.id && distance3D(p.location, ent.location) <= 10
        );
        if (near) this.impulseTowards(ent, near.location, 0.25);
        return;
      }
    }

    const victim = players.find((p) => p.id === targetId && p.dimension.id === ent.dimension.id);
    if (!victim || this.gameModes.isCreative(victim)) {
      this.attachedBleeders.delete(ent.id);
      return;
    }

    // Mantenerse pegado frente al jugador
    try {
      ent.teleport(
        { x: victim.location.x, y: victim.location.y + 0.9, z: victim.location.z },
        { dimension: victim.dimension }
      );
    } catch {
      // Ignorar
    }

    if ((this.attackCooldowns.get(ent.id) ?? -200) <= now) {
      this.attackCooldowns.set(ent.id, now + 40); // Cada 2 s: 5 daño + drenaje de Comida
      this.applySubnauticaDamage(victim, FAUNA_DAMAGE.BLEEDER_TICK, EntityDamageCause.entityAttack);
      this.vitals.applyConsumableDelta(victim, -FAUNA_DAMAGE.BLEEDER_FOOD_DRAIN, 0);
      victim.onScreenDisplay.setActionBar("§4Bleeder adherido (-5 HP / drenando Comida) — ¡Golpéalo!");
    }
  }

  private tickBoneshark(
    ent: Entity,
    players: readonly Player[],
    lights: ReturnType<typeof PelagosBridge.getActiveLightSources>
  ): void {
    // Atraído primero por linternas, bengalas o focos activos
    const nearbyLight = lights.find(
      (l) => l.dimensionId === ent.dimension.id && distance3D(ent.location, l.location) <= l.radius
    );
    if (nearbyLight) {
      this.impulseTowards(ent, nearbyLight.location, 0.38);
    }
    this.tickPredator(ent, players, 16, 2.8, FAUNA_DAMAGE.STANDARD_PREDATOR_BITE, 1.8);
  }

  private tickLavaLizard(ent: Entity, players: readonly Player[]): void {
    const now = system.currentTick;
    const target = players.find(
      (p) =>
        p.dimension.id === ent.dimension.id &&
        !this.gameModes.isCreative(p) &&
        distance3D(p.location, ent.location) <= 14
    );
    if (!target) return;

    const dist = distance3D(ent.location, target.location);
    if (dist >= 5.5 && dist <= 14 && (this.attackCooldowns.get(ent.id) ?? -200) <= now) {
      // Escupitajo de lava (50 daño)
      this.attackCooldowns.set(ent.id, now + 80); // Cada 4 s
      this.applySubnauticaDamage(target, FAUNA_DAMAGE.LAVA_LIZARD_SPIT, EntityDamageCause.fire);
      try {
        target.dimension.spawnParticle("minecraft:lava_particle", target.location);
        target.playSound("mob.blaze.shoot", { volume: 0.7, pitch: 0.8 });
        target.sendMessage("§c[LAVA LIZARD]§r ¡Impacto de escupitajo de lava (-50 daño)!");
      } catch {
        // Ignorar
      }
      return;
    }

    this.tickPredator(ent, players, 12, 2.8, FAUNA_DAMAGE.STANDARD_PREDATOR_BITE, 2.0);
  }

  private tickCrawler(ent: Entity, players: readonly Player[]): void {
    const now = system.currentTick;
    const target = players.find(
      (p) =>
        p.dimension.id === ent.dimension.id &&
        !this.gameModes.isCreative(p) &&
        distance3D(p.location, ent.location) <= 9
    );
    if (!target) return;

    const dist = distance3D(ent.location, target.location);
    if (dist > 2.0) {
      // Salto hacia el jugador
      const dir = normalizeVector3({
        x: target.location.x - ent.location.x,
        y: 0.35,
        z: target.location.z - ent.location.z,
      });
      try {
        ent.applyImpulse({ x: dir.x * 0.35, y: 0.28, z: dir.z * 0.35 });
      } catch {
        // Ignorar
      }
      return;
    }

    if ((this.attackCooldowns.get(ent.id) ?? -200) <= now) {
      this.attackCooldowns.set(ent.id, now + 35);
      this.applySubnauticaDamage(target, FAUNA_DAMAGE.CRAWLER_LEAP, EntityDamageCause.entityAttack);
    }
  }

  private tickPredator(
    ent: Entity,
    players: readonly Player[],
    detectRadius: number,
    biteRadius: number,
    subnauticaDmg: number,
    cooldownSec: number,
    cause: EntityDamageCause = EntityDamageCause.entityAttack
  ): void {
    const now = system.currentTick;
    const target = players.find(
      (p) =>
        p.dimension.id === ent.dimension.id &&
        !this.gameModes.isCreative(p) &&
        distance3D(p.location, ent.location) <= detectRadius
    );
    if (!target) return;

    const dist = distance3D(ent.location, target.location);
    if (dist > biteRadius) {
      this.impulseTowards(ent, target.location, 0.32);
      return;
    }

    if ((this.attackCooldowns.get(ent.id) ?? -200) <= now) {
      this.attackCooldowns.set(ent.id, now + Math.round(cooldownSec * 20));
      this.applySubnauticaDamage(target, subnauticaDmg, cause);
      try {
        target.playSound("mob.ravager.bite", { volume: 0.55, pitch: 1.2 });
      } catch {
        // Ignorar
      }
    }
  }

  private tickCuddlefish(ent: Entity): void {
    const pet = this.cuddlefishPets.get(ent.id);
    if (!pet || !pet.following) return;
    const owner = world.getEntity(pet.ownerId);
    if (!owner || !owner.isValid || owner.dimension.id !== ent.dimension.id) return;
    const dist = distance3D(ent.location, owner.location);
    if (dist > 3.5 && dist < 24) {
      this.impulseTowards(ent, { x: owner.location.x, y: owner.location.y + 1, z: owner.location.z }, 0.3);
    }
  }

  private tickTigerPlants(dtSeconds: number, players: readonly Player[]): void {
    for (const plant of this.tigerPlants.values()) {
      plant.cooldownSeconds = Math.max(0, plant.cooldownSeconds - dtSeconds);
      if (plant.cooldownSeconds > 0) continue;

      const target = players.find(
        (p) =>
          p.dimension.id === plant.dimensionId &&
          !this.gameModes.isCreative(p) &&
          distance3D(p.location, plant.location) <= 14
      );
      if (!target) continue;

      plant.cooldownSeconds = 2.5;

      // Comprobar si la línea de tiro impacta una base (para que Parte 1 pueda abrir fuga)
      const midPoint: Vector3 = {
        x: (plant.location.x + target.location.x) * 0.5,
        y: (plant.location.y + target.location.y) * 0.5,
        z: (plant.location.z + target.location.z) * 0.5,
      };
      const baseHit = PelagosBridge.findHabitatAtLocation(plant.dimensionId, midPoint);
      if (baseHit) {
        PelagosBridge.broadcastTigerPlantBaseHit(plant.dimensionId, midPoint, FAUNA_DAMAGE.TIGER_PLANT_THORN);
      }

      const gear = getPlayerPelagosGear(target);
      const dmg = computeTigerPlantThornDamage(gear.hasReinforcedDiveSuit);
      try {
        target.dimension.spawnParticle("minecraft:basic_crit_particle", target.location);
        target.playSound("random.bow", { volume: 0.55, pitch: 1.5 });
      } catch {
        // Ignorar
      }

      if (dmg > 0) {
        this.applySubnauticaDamage(target, dmg, EntityDamageCause.projectile);
      } else {
        target.onScreenDisplay.setActionBar("§aTraje Reforzado bloqueó las espinas de Planta Tigre (0 daño)");
      }
    }
  }

  private harvestReefbackBarnacle(player: Player, reefback: Entity): void {
    const cfg = OUTCROPS.get(REEFBACK_BARNACLE_BLOCK_ID);
    if (!cfg) return;
    const key = `pelagos:bag_${cfg.bagKey}_v2`;
    const { itemId, remaining } = drawWeightedShuffleBag(
      player.getDynamicProperty(key),
      cfg.weightedBag,
      Math.random,
      false
    );
    player.setDynamicProperty(key, remaining);
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const stack = new ItemStack(itemId, 1);
    const left = inv ? inv.addItem(stack) : stack;
    if (left) reefback.dimension.spawnItem(left, player.location);
    try {
      player.playSound("random.pop", { volume: 0.65, pitch: 1.2 });
    } catch {
      // Ignorar
    }
    player.sendMessage(`§b[REEFBACK]§r Percebe cosechado: §f${itemId.replace("minecraft:", "").replace("pelagos:", "")}§r.`);
  }

  private impulseTowards(ent: Entity, dest: Vector3, strength: number): void {
    const dir = normalizeVector3({
      x: dest.x - ent.location.x,
      y: dest.y - ent.location.y,
      z: dest.z - ent.location.z,
    });
    try {
      ent.applyImpulse({ x: dir.x * strength, y: dir.y * strength * 0.75, z: dir.z * strength });
    } catch {
      // Ignorar
    }
  }

  private applySubnauticaDamage(player: Player, subnauticaDmg: number, cause: EntityDamageCause): void {
    const health = player.getComponent(EntityComponentTypes.Health);
    if (!health || health.currentValue <= 0) return;
    const mcDmg = Math.max(1, Math.round(subnauticaHpToEntityHp(subnauticaDmg, health.effectiveMax)));
    try {
      player.applyDamage(mcDmg, { cause });
    } catch {
      // Ignorar
    }
  }

  private blockKey(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadTigerPlants(): void {
    const raw = loadShardedWorldString(TIGER_PLANTS_SHARD_PREFIX);
    if (!raw) return;
    try {
      const list = JSON.parse(raw) as TigerPlantRecord[];
      if (Array.isArray(list)) {
        for (const p of list) if (p?.id) this.tigerPlants.set(p.id, p);
      }
    } catch {
      // Ignorar
    }
  }

  private saveTigerPlants(): void {
    saveShardedWorldString(
      TIGER_PLANTS_SHARD_PREFIX,
      JSON.stringify(Array.from(this.tigerPlants.values()))
    );
  }
}
