import {
  type Entity,
  EntityComponentTypes,
  EquipmentSlot,
  ItemComponentTypes,
  type ItemCustomComponent,
  Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import {
  PROPULSION_CANNON_ITEM_ID,
  REPULSION_CANNON_ITEM_ID,
  STASIS_RIFLE_ITEM_ID,
} from "../config/gear.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { clamp, distance3D, normalizeVector3 } from "../core/mathUtils.js";
import { isSurvivalLikeGameMode } from "../core/playerContext.js";
import type { GameModeManager } from "./gameModes.js";

export const STASIS_RIFLE_COMPONENT_ID = "pelagos:stasis_rifle_behavior";
export const PROPULSION_CANNON_COMPONENT_ID = "pelagos:propulsion_cannon_behavior";
export const REPULSION_CANNON_COMPONENT_ID = "pelagos:repulsion_cannon_behavior";

/** Constantes exactas Parte 1A §3.1 y §3.2 */
export const STASIS_MAX_CHARGE_SECONDS = 3.0;
export const STASIS_ENERGY_COST = 5; // 5 E por disparo = 20 tiros por batería de 100 E
export const STASIS_MIN_RADIUS_M = 4.0;
export const STASIS_MAX_RADIUS_M = 20.0;
export const STASIS_MIN_DURATION_S = 6.0;
export const STASIS_MAX_DURATION_S = 30.0;

export const PROPULSION_MAX_RANGE_M = 20.0;
export const REPULSION_ENERGY_COST = 5;
export const REPULSION_CONE_RANGE_M = 18.0;

/** Entidades pequeñas (<25 kg) agarrables por el Cañón de Propulsión (excluye Crashfish y grandes mobs). */
const PROPULSION_EXCLUDED_TYPES = new Set<string>([
  "minecraft:player",
  "pelagos:crashfish",
  "pelagos:reefback",
  "pelagos:ampeel",
  "pelagos:gasopod",
  "pelagos:stalker",
  "pelagos:boneshark",
  "pelagos:sand_shark",
  "pelagos:crabsnake",
  "pelagos:river_prowler",
  "pelagos:lava_lizard",
  "pelagos:crabsquid",
  "pelagos:warper",
  "pelagos:reaper_leviathan",
  "pelagos:ghost_leviathan",
  "pelagos:ghost_leviathan_adult",
  "pelagos:ghost_leviathan_juvenile",
  "pelagos:sea_dragon",
  "pelagos:sea_dragon_leviathan",
  "pelagos:sea_treader",
]);

const PROPULSION_LIGHT_PREFIXES = ["pelagos:fish_", "minecraft:item", "minecraft:cod", "minecraft:salmon", "minecraft:tropical_fish", "minecraft:pufferfish"];
const PROPULSION_LIGHT_EXACT = new Set<string>([
  "minecraft:item",
  "pelagos:bleeder",
  "pelagos:lava_larva",
  "pelagos:cave_crawler",
  "pelagos:blood_crawler",
  "pelagos:shuttlebug",
  "pelagos:rabbit_ray",
  "pelagos:camera_drone",
]);

export interface StasisBubbleState {
  readonly ownerId: string;
  readonly dimensionId: string;
  readonly center: Vector3;
  readonly radius: number;
  remainingSeconds: number;
  readonly frozenPositions: Map<string, Vector3>;
}

interface PropulsionHoldState {
  readonly entityId: string;
  readonly dimensionId: string;
  energyAccumulatorSeconds: number;
}

/**
 * Fórmula pura — Rifle de Estasis (Parte 1A §3.1):
 *  - Carga de 0 a 3 s -> radio de 4 m a 20 m, duración de 6 s a 30 s.
 */
export function computeStasisBubbleParams(chargeSeconds: number): {
  radiusMeters: number;
  durationSeconds: number;
  energyCost: number;
} {
  const ratio = clamp(chargeSeconds / STASIS_MAX_CHARGE_SECONDS, 0, 1);
  return {
    radiusMeters: Math.round((STASIS_MIN_RADIUS_M + (STASIS_MAX_RADIUS_M - STASIS_MIN_RADIUS_M) * ratio) * 10) / 10,
    durationSeconds: Math.round((STASIS_MIN_DURATION_S + (STASIS_MAX_DURATION_S - STASIS_MIN_DURATION_S) * ratio) * 10) / 10,
    energyCost: STASIS_ENERGY_COST,
  };
}

/**
 * Validación pura de congelación en esfera de estasis respetando `PelagosBridge.isStasisImmune` (§3.1).
 */
export function canStasisFreezeEntity(entityTypeId: string, entityId = ""): boolean {
  if (entityTypeId === "minecraft:player") return false;
  return !PelagosBridge.isStasisImmune(entityTypeId, entityId);
}

/**
 * Validación pura de agarre del Cañón de Propulsión (<25 kg; excluye Crashfish y grandes mobs — §3.2).
 */
export function canPropulsionCannonGrab(entityTypeId: string): boolean {
  if (PROPULSION_EXCLUDED_TYPES.has(entityTypeId)) return false;
  if (PROPULSION_LIGHT_EXACT.has(entityTypeId)) return true;
  return PROPULSION_LIGHT_PREFIXES.some((p) => entityTypeId.startsWith(p));
}

/**
 * Herramientas con Física Especial (Parte 1A §3):
 *  - Rifle de Estasis (`pelagos:stasis_rifle`): disparo cargable (0..3 s, coste 5 E), esfera hasta
 *    20 m / 30 s, 1 esfera por jugador, congela mobs/peces/proyectiles respetando `isStasisImmune`.
 *  - Cañón de Propulsión (`pelagos:propulsion_cannon`): agarra entidades/ítems ligeros (<25 kg,
 *    excluye Crashfish) hasta 20 m, los mantiene flotando y permite soltarlos o lanzarlos.
 *  - Cañón de Repulsión (`pelagos:repulsion_cannon`): onda de choque frontal en cono (coste 5 E)
 *    que empuja entidades y objetos a gran distancia con velocidad segura para Bedrock.
 */
export class PhysicsToolsSystem {
  private readonly stasisChargeStartTick = new Map<string, number>();
  private readonly activeBubbles = new Map<string, StasisBubbleState>(); // 1 esfera por jugador
  private readonly propulsionHolds = new Map<string, PropulsionHoldState>();
  private runHandle: number | undefined;
  private particleCounter = 0;

  constructor(private readonly gameModes: GameModeManager) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const stasisComp: ItemCustomComponent = {
      onUse: (event) => {
        this.handleStasisUse(event.source);
      },
    };
    const propComp: ItemCustomComponent = {
      onUse: (event) => {
        this.handlePropulsionUse(event.source);
      },
    };
    const repComp: ItemCustomComponent = {
      onUse: (event) => {
        this.handleRepulsionUse(event.source);
      },
    };

    startupEvent.itemComponentRegistry.registerCustomComponent(STASIS_RIFLE_COMPONENT_ID, stasisComp);
    startupEvent.itemComponentRegistry.registerCustomComponent(PROPULSION_CANNON_COMPONENT_ID, propComp);
    startupEvent.itemComponentRegistry.registerCustomComponent(REPULSION_CANNON_COMPONENT_ID, repComp);
  }

  public init(): void {
    if (this.runHandle !== undefined) return;
    this.runHandle = system.runInterval(() => {
      this.tick(0.2);
    }, 4); // 5 Hz suave para estasis y sujeción flotante
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.activeBubbles.clear();
    this.propulsionHolds.clear();
    this.stasisChargeStartTick.clear();
  }

  public removePlayerById(playerId: string): void {
    this.stasisChargeStartTick.delete(playerId);
    this.activeBubbles.delete(playerId);
    this.propulsionHolds.delete(playerId);
  }

  // ── 1. Rifle de Estasis (§3.1) ─────────────────────────────────────────────
  private handleStasisUse(player: Player): void {
    const now = system.currentTick;

    // Agachado + usar dispara inmediatamente con carga completa (3 s); uso normal carga y dispara en 2 toques
    if (player.isSneaking) {
      this.stasisChargeStartTick.delete(player.id);
      this.fireStasisShot(player, STASIS_MAX_CHARGE_SECONDS);
      return;
    }

    const started = this.stasisChargeStartTick.get(player.id);
    if (started === undefined) {
      this.stasisChargeStartTick.set(player.id, now);
      try {
        player.playSound("note.chime", { volume: 0.45, pitch: 0.8 });
      } catch {
        // Ignorar
      }
      player.onScreenDisplay.setActionBar("§b[ESTASIS]§r Cargando (0–3 s)... vuelve a usar para disparar");
      return;
    }

    this.stasisChargeStartTick.delete(player.id);
    const chargeSeconds = clamp((now - started) / 20, 0.2, STASIS_MAX_CHARGE_SECONDS);
    this.fireStasisShot(player, chargeSeconds);
  }

  private fireStasisShot(player: Player, chargeSeconds: number): void {
    const params = computeStasisBubbleParams(chargeSeconds);
    if (!this.consumeToolBattery(player, STASIS_RIFLE_ITEM_ID, params.energyCost)) {
      player.sendMessage("§c[ESTASIS]§r Sin batería suficiente (requiere 5 E por disparo).");
      return;
    }

    // Raycast de impacto (entidad o bloque hasta 28 m, o punto a 14 m en agua abierta)
    const head = player.getHeadLocation();
    const view = player.getViewDirection();
    let impact: Vector3 = {
      x: head.x + view.x * 14,
      y: head.y + view.y * 14,
      z: head.z + view.z * 14,
    };

    const entHits = player.getEntitiesFromViewDirection({ maxDistance: 28 });
    const firstEnt = entHits.find((h) => h.entity.isValid && h.entity.id !== player.id);
    if (firstEnt) {
      impact = { ...firstEnt.entity.location };
    } else {
      const blkHit = player.getBlockFromViewDirection({ maxDistance: 28, includeLiquidBlocks: false });
      if (blkHit?.block) {
        impact = blkHit.block.center();
      }
    }

    // 1 sola esfera activa por jugador: disparar otra reemplaza la anterior
    this.activeBubbles.set(player.id, {
      ownerId: player.id,
      dimensionId: player.dimension.id,
      center: impact,
      radius: params.radiusMeters,
      remainingSeconds: params.durationSeconds,
      frozenPositions: new Map(),
    });

    try {
      player.playSound("beacon.activate", { volume: 0.75, pitch: 1.5 });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      `§b[ESTASIS]§r Esfera activa: radio §f${params.radiusMeters} m§b · duración §f${params.durationSeconds} s§b.`
    );
  }

  // ── 2. Cañón de Propulsión (§3.2) ──────────────────────────────────────────
  private handlePropulsionUse(player: Player): void {
    const existing = this.propulsionHolds.get(player.id);
    if (existing) {
      const target = world.getEntity(existing.entityId);
      this.propulsionHolds.delete(player.id);

      if (!target || !target.isValid) return;

      if (player.isSneaking) {
        player.sendMessage("§b[PROPULSIÓN]§r Objeto soltado suavemente.");
        return;
      }

      // Lanzar con impulso direccional
      const view = player.getViewDirection();
      try {
        target.applyImpulse({ x: view.x * 2.2, y: view.y * 1.8 + 0.25, z: view.z * 2.2 });
        player.playSound("random.explode", { volume: 0.35, pitch: 1.8 });
      } catch {
        // Ignorar
      }
      player.sendMessage("§b[PROPULSIÓN]§r ¡Objeto lanzado!");
      return;
    }

    // Raycast hasta 20 m para agarrar entidad ligera (<25 kg)
    const hits = player.getEntitiesFromViewDirection({ maxDistance: PROPULSION_MAX_RANGE_M });
    let candidate: Entity | undefined;
    for (const h of hits) {
      if (!h.entity.isValid || h.entity.id === player.id) continue;
      if (canPropulsionCannonGrab(h.entity.typeId)) {
        candidate = h.entity;
        break;
      }
    }

    if (!candidate) {
      // Fallback: buscar ítem cercano a la línea de visión en radio 5 m
      const head = player.getHeadLocation();
      const view = player.getViewDirection();
      const probe: Vector3 = {
        x: head.x + view.x * 6,
        y: head.y + view.y * 6,
        z: head.z + view.z * 6,
      };
      const near = player.dimension.getEntities({ location: probe, maxDistance: 5 });
      candidate = near.find((e) => e.isValid && e.id !== player.id && canPropulsionCannonGrab(e.typeId));
    }

    if (!candidate) {
      player.sendMessage(
        "§e[PROPULSIÓN]§r Apunta a un objeto o criatura ligera (<25 kg, ≤20 m; excluye Crashfish y grandes mobs)."
      );
      return;
    }

    if (!this.consumeToolBattery(player, PROPULSION_CANNON_ITEM_ID, 1)) {
      player.sendMessage("§c[PROPULSIÓN]§r Sin batería.");
      return;
    }

    this.propulsionHolds.set(player.id, {
      entityId: candidate.id,
      dimensionId: candidate.dimension.id,
      energyAccumulatorSeconds: 0,
    });
    try {
      player.playSound("note.pling", { volume: 0.55, pitch: 1.4 });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      "§b[PROPULSIÓN]§r Objetivo sujeto — usa de nuevo para §elanzar§b o §eagáchate + usa§b para soltar."
    );
  }

  // ── 3. Cañón de Repulsión (§3.2) ───────────────────────────────────────────
  private handleRepulsionUse(player: Player): void {
    if (!this.consumeToolBattery(player, REPULSION_CANNON_ITEM_ID, REPULSION_ENERGY_COST)) {
      player.sendMessage("§c[REPULSIÓN]§r Sin batería suficiente (requiere 5 E por disparo).");
      return;
    }

    const head = player.getHeadLocation();
    const view = normalizeVector3(player.getViewDirection());
    const candidates = player.dimension.getEntities({
      location: head,
      maxDistance: REPULSION_CONE_RANGE_M,
    });

    let pushed = 0;
    for (const ent of candidates) {
      if (!ent.isValid || ent.id === player.id) continue;
      const toEnt = normalizeVector3({
        x: ent.location.x - head.x,
        y: ent.location.y - head.y,
        z: ent.location.z - head.z,
      });
      const dot = toEnt.x * view.x + toEnt.y * view.y + toEnt.z * view.z;
      if (dot < 0.64) continue; // Cono frontal (~50° semiángulo)

      const dist = Math.max(1, distance3D(head, ent.location));
      const scale = clamp(1 - dist / (REPULSION_CONE_RANGE_M + 4), 0.35, 1.0);
      try {
        ent.applyImpulse({
          x: toEnt.x * 4.2 * scale,
          y: Math.max(0.45, toEnt.y * 2.2 * scale + 0.65),
          z: toEnt.z * 4.2 * scale,
        });
        pushed++;
      } catch {
        // Ignorar si no admite impulso
      }
    }

    // Onda de choque visual en cono frontal
    for (const d of [3, 6, 10, 14]) {
      try {
        player.dimension.spawnParticle("minecraft:sonic_explosion", {
          x: head.x + view.x * d,
          y: head.y + view.y * d,
          z: head.z + view.z * d,
        });
      } catch {
        // Ignorar
      }
    }

    try {
      player.playSound("mob.warden.sonic_boom", { volume: 0.75, pitch: 1.35 });
    } catch {
      // Ignorar
    }
    player.sendMessage(`§e[REPULSIÓN]§r ¡Onda de choque disparada (${pushed} objetivo(s) repelidos)!`);
  }

  // ── Bucle de física (5 Hz) ─────────────────────────────────────────────────
  private tick(dtSeconds: number): void {
    this.particleCounter++;

    // 1. Indicador de carga activa del Rifle de Estasis
    for (const [playerId, startTick] of [...this.stasisChargeStartTick]) {
      const p = world.getEntity(playerId);
      if (!(p instanceof Player) || !p.isValid) {
        this.stasisChargeStartTick.delete(playerId);
        continue;
      }
      const held = p.getComponent(EntityComponentTypes.Equippable)?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId !== STASIS_RIFLE_ITEM_ID) {
        this.stasisChargeStartTick.delete(playerId);
        continue;
      }
      const sec = clamp((system.currentTick - startTick) / 20, 0, STASIS_MAX_CHARGE_SECONDS);
      const pct = Math.round((sec / STASIS_MAX_CHARGE_SECONDS) * 100);
      p.onScreenDisplay.setActionBar(`§b⚡ Estasis: §f${pct}% §7(${sec.toFixed(1)}/3.0s)`);
    }

    // 2. Esferas de Estasis activas: congelar posición y velocidad de entidades no inmunes
    for (const [ownerId, bubble] of [...this.activeBubbles]) {
      bubble.remainingSeconds -= dtSeconds;
      if (bubble.remainingSeconds <= 0) {
        this.activeBubbles.delete(ownerId);
        continue;
      }

      let dim;
      try {
        dim = world.getDimension(bubble.dimensionId);
      } catch {
        continue;
      }

      if (this.particleCounter % 2 === 0) {
        const ringPoints = 8;
        for (let i = 0; i < ringPoints; i++) {
          const ang = (i / ringPoints) * Math.PI * 2 + this.particleCounter * 0.15;
          const r = Math.min(bubble.radius, 12);
          try {
            dim.spawnParticle("minecraft:endrod", {
              x: bubble.center.x + Math.cos(ang) * r,
              y: bubble.center.y + Math.sin(ang * 2) * (r * 0.35),
              z: bubble.center.z + Math.sin(ang) * r,
            });
          } catch {
            // Ignorar
          }
        }
      }

      try {
        const trapped = dim.getEntities({ location: bubble.center, maxDistance: bubble.radius });
        for (const ent of trapped) {
          if (!ent.isValid || !canStasisFreezeEntity(ent.typeId, ent.id)) continue;
          let anchor = bubble.frozenPositions.get(ent.id);
          if (!anchor) {
            anchor = { ...ent.location };
            bubble.frozenPositions.set(ent.id, anchor);
          }
          try {
            ent.clearVelocity();
            ent.teleport(anchor, { dimension: dim });
          } catch {
            // Ignorar
          }
        }
      } catch {
        // Ignorar
      }
    }

    // 3. Objetos sostenidos por Cañón de Propulsión
    for (const [playerId, hold] of [...this.propulsionHolds]) {
      const p = world.getEntity(playerId);
      if (!(p instanceof Player) || !p.isValid) {
        this.propulsionHolds.delete(playerId);
        continue;
      }
      const held = p.getComponent(EntityComponentTypes.Equippable)?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId !== PROPULSION_CANNON_ITEM_ID) {
        this.propulsionHolds.delete(playerId);
        continue;
      }
      const target = world.getEntity(hold.entityId);
      if (!target || !target.isValid || target.dimension.id !== p.dimension.id) {
        this.propulsionHolds.delete(playerId);
        continue;
      }

      hold.energyAccumulatorSeconds += dtSeconds;
      if (hold.energyAccumulatorSeconds >= 2.0) {
        hold.energyAccumulatorSeconds = 0;
        if (!this.consumeToolBattery(p, PROPULSION_CANNON_ITEM_ID, 1)) {
          this.propulsionHolds.delete(playerId);
          p.sendMessage("§c[PROPULSIÓN]§r Batería agotada — objeto liberado.");
          continue;
        }
      }

      const head = p.getHeadLocation();
      const view = p.getViewDirection();
      const holdPos: Vector3 = {
        x: head.x + view.x * 3.2,
        y: head.y + view.y * 3.2,
        z: head.z + view.z * 3.2,
      };
      try {
        target.clearVelocity();
        target.teleport(holdPos, { dimension: p.dimension });
      } catch {
        // Ignorar
      }
    }
  }

  private consumeToolBattery(player: Player, itemId: string, cost: number): boolean {
    if (!isSurvivalLikeGameMode(player) || this.gameModes.isCreative(player)) {
      return true;
    }
    const eq = player.getComponent(EntityComponentTypes.Equippable);
    const held = eq?.getEquipment(EquipmentSlot.Mainhand);
    if (!held || held.typeId !== itemId) return false;
    const dur = held.getComponent(ItemComponentTypes.Durability);
    if (!dur) return true;
    if (dur.damage + cost > dur.maxDurability) {
      return false;
    }
    dur.damage += cost;
    eq!.setEquipment(EquipmentSlot.Mainhand, held);
    return true;
  }
}
