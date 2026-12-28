import {
  type Entity,
  EntityComponentTypes,
  EntityDamageCause,
  Player,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import {
  PelagosBridge,
  type KharaaStage,
  type VehicleKind,
} from "../contracts/part1Bridge.js";
import { clamp, distance3D, normalizeVector3, subnauticaHpToEntityHp } from "../core/mathUtils.js";
import { isWaterLikeBlock, tryGetBlock } from "../core/playerContext.js";
import type { GameModeManager } from "./gameModes.js";

// ── Entity IDs (Parte 1B §1) ──────────────────────────────────────────────────
export const CRABSQUID_ENTITY_ID = "pelagos:crabsquid";
export const WARPER_ENTITY_ID = "pelagos:warper";
export const LAVA_LARVA_ENTITY_ID = "pelagos:lava_larva";
export const MESMER_ENTITY_ID = "pelagos:mesmer";

// ── Constantes exactas Parte 1B §1 ────────────────────────────────────────────
export const CRABSQUID_MAX_HP = 500;
export const CRABSQUID_SPEED_MPS = 5;
export const CRABSQUID_BITE_DAMAGE = 40;
export const CRABSQUID_BITE_COOLDOWN_SECONDS = 4;
export const CRABSQUID_EMP_RADIUS_M = 35;
export const CRABSQUID_EMP_DURATION_MS = 5000;
export const CRABSQUID_EMP_CD_NORMAL_SECONDS = 15;
export const CRABSQUID_EMP_CD_CYCLOPS_SECONDS = 30;
export const CRABSQUID_FLEE_DAMAGE_THRESHOLD = 30;
export const CRABSQUID_FLEE_DURATION_SECONDS = 8;

export const WARPER_MAX_HP = 100;
export const WARPER_PROJECTILE_DAMAGE = 10;
export const WARPER_LETHAL_BURST_THRESHOLD = 100;

export const LAVA_LARVA_MAX_HP = 100;
export const LAVA_LARVA_SPEED_MPS = 1;
export const LAVA_LARVA_DRAIN_E_PER_SECOND = 0.05;
export const LAVA_LARVA_ELECTRIC_MULTIPLIER = 35;
export const CYCLOPS_LARVA_MAX_SOCKETS = 44;
export const PRAWN_LARVA_MAX_SOCKETS = 12;

export const MESMER_MAX_HP = 100;
export const MESMER_BITE_DAMAGE = 35;
export const MESMER_HYPNOSIS_RANGE_M = 11;
export const MESMER_BREAK_RANGE_M = 13;
export const MESMER_LOOK_DOT_THRESHOLD = 0.62;

// ── Funciones puras unit-testeables (Parte 1B §1.1–§1.4) ──────────────────────

/**
 * §1.1 Crabsquid — Cooldown EMP: 15 s normal, 30 s si el objetivo es un Cyclops.
 */
export function getCrabsquidEmpCooldownSeconds(isCyclopsTarget: boolean): number {
  return isCyclopsTarget ? CRABSQUID_EMP_CD_CYCLOPS_SECONDS : CRABSQUID_EMP_CD_NORMAL_SECONDS;
}

/**
 * §1.1 Crabsquid — Acumulador de daño para huida (8 s al acumular >= 30 daño).
 */
export function stepCrabsquidDamageFlee(
  accumulatedDamage: number,
  hitDamage: number
): { nextAccumulated: number; triggerFleeSeconds: number } {
  const total = Math.max(0, accumulatedDamage) + Math.max(0, hitDamage);
  if (total >= CRABSQUID_FLEE_DAMAGE_THRESHOLD) {
    return { nextAccumulated: 0, triggerFleeSeconds: CRABSQUID_FLEE_DURATION_SECONDS };
  }
  return { nextAccumulated: total, triggerFleeSeconds: 0 };
}

/**
 * §1.1 Crabsquid — Ejecuta pulso EMP en radio 35 m durante 5000 ms llamando a
 * `PelagosBridge.applyEmpPulseMs` y `PelagosBridge.getPart2Api().applyEmpDisable`.
 */
export function triggerCrabsquidEmpPulse(
  dimensionId: string,
  center: Vector3,
  nowTick: number,
  isCyclopsTarget = false
): {
  affectedCount: number;
  radiusMeters: number;
  durationMs: number;
  cooldownSeconds: number;
} {
  const durationTicks = Math.max(1, Math.ceil(CRABSQUID_EMP_DURATION_MS / 50));
  const affectedBridge = PelagosBridge.applyEmpPulseMs(
    dimensionId,
    center,
    CRABSQUID_EMP_RADIUS_M,
    CRABSQUID_EMP_DURATION_MS,
    nowTick
  );
  const affectedPart2 =
    PelagosBridge.getPart2Api()?.applyEmpDisable(
      dimensionId,
      center,
      CRABSQUID_EMP_RADIUS_M,
      durationTicks
    ) ?? 0;

  return {
    affectedCount: Math.max(affectedBridge, affectedPart2),
    radiusMeters: CRABSQUID_EMP_RADIUS_M,
    durationMs: CRABSQUID_EMP_DURATION_MS,
    cooldownSeconds: getCrabsquidEmpCooldownSeconds(isCyclopsTarget),
  };
}

/**
 * §1.2 Warper — Tabla de hostilidad y daño de garra acoplada a la etapa de Kharaa:
 *  - Etapa 1 o Curado : PASIVO (0 daño).
 *  - Etapa 2          : 22 daño.
 *  - Etapa 3          : 42 daño.
 *  - Etapas 4 y 5     : 66 daño.
 */
export function computeWarperCombatProfile(stage: KharaaStage): {
  hostile: boolean;
  clawDamage: number;
  projectileDamage: number;
} {
  if (stage === 1 || stage === "cured") {
    return { hostile: false, clawDamage: 0, projectileDamage: 0 };
  }
  if (stage === 2) {
    return { hostile: true, clawDamage: 22, projectileDamage: WARPER_PROJECTILE_DAMAGE };
  }
  if (stage === 3) {
    return { hostile: true, clawDamage: 42, projectileDamage: WARPER_PROJECTILE_DAMAGE };
  }
  return { hostile: true, clawDamage: 66, projectileDamage: WARPER_PROJECTILE_DAMAGE };
}

/**
 * §1.2 Warper — Se teletransporta fuera de combate ante cualquier daño no letal (<100 HP de golpe).
 * Solo muere con un burst >= 100 HP.
 */
export function shouldWarperEvadeOnHit(hitDamage: number, remainingHp: number): boolean {
  return hitDamage < WARPER_LETHAL_BURST_THRESHOLD && remainingHp > 0;
}

/**
 * §1.2 Warper — Resuelve el impacto del proyectil de teletransporte sobre un jugador/vehículo:
 *  - Expulsa de Seamoth y P.R.A.W.N. mediante `PelagosBridge.ejectPlayerFromVehicle(player, false)`.
 *  - NUNCA expulsa ni teletransporta fuera del Cyclops.
 */
export function resolveWarperTeleportImpact(player: Player): {
  ejectedVehicle: boolean;
  canTeleportPlayer: boolean;
  blockedByCyclops: boolean;
} {
  const vehicle = PelagosBridge.getPlayerVehicle(player);
  if (!vehicle) {
    return { ejectedVehicle: false, canTeleportPlayer: true, blockedByCyclops: false };
  }
  if (vehicle.kind === "cyclops") {
    PelagosBridge.ejectPlayerFromVehicle(player, false);
    return { ejectedVehicle: false, canTeleportPlayer: false, blockedByCyclops: true };
  }
  const ejected = PelagosBridge.ejectPlayerFromVehicle(player, false);
  return {
    ejectedVehicle: ejected,
    canTeleportPlayer: ejected,
    blockedByCyclops: false,
  };
}

/**
 * §1.3 Lava Larva — Sockets máximos por vehículo (44 Cyclops / 12 P.R.A.W.N.).
 */
export function getMaxLavaLarvaSockets(kind: VehicleKind): number {
  if (kind === "cyclops") return CYCLOPS_LARVA_MAX_SOCKETS;
  if (kind === "prawn") return PRAWN_LARVA_MAX_SOCKETS;
  return 0;
}

/**
 * §1.3 Lava Larva — Vulnerabilidad eléctrica: daño eléctrico x35.
 */
export function computeLavaLarvaIncomingDamage(baseDamage: number, isElectric: boolean): number {
  const safe = Math.max(0, baseDamage);
  return isElectric ? safe * LAVA_LARVA_ELECTRIC_MULTIPLIER : safe;
}

/**
 * §1.3 Lava Larva — Drenaje energético por segundo (0.05 E/s por larva adherida).
 */
export function computeLavaLarvaEnergyDrain(attachedCount: number, dtSeconds: number): number {
  return Math.round(Math.max(0, attachedCount) * LAVA_LARVA_DRAIN_E_PER_SECOND * Math.max(0, dtSeconds) * 10000) / 10000;
}

/**
 * §1.4 Mesmer — Determina si el jugador está mirando hacia el Mesmer dentro del rango de hipnosis.
 */
export function isLookingAtTarget(
  viewDirection: Vector3,
  fromLocation: Vector3,
  targetLocation: Vector3,
  dotThreshold = MESMER_LOOK_DOT_THRESHOLD
): boolean {
  const dir = normalizeVector3({
    x: targetLocation.x - fromLocation.x,
    y: targetLocation.y - fromLocation.y,
    z: targetLocation.z - fromLocation.z,
  });
  const view = normalizeVector3(viewDirection);
  const dot = dir.x * view.x + dir.y * view.y + dir.z * view.z;
  return dot >= dotThreshold;
}

/**
 * §1.4 Mesmer — Calcula rotación `{ x: pitchDeg, y: yawDeg }` de Bedrock mirando hacia `target`.
 */
export function computeYawPitchToTarget(
  from: Vector3,
  target: Vector3
): { x: number; y: number } {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dz = target.z - from.z;
  const horiz = Math.sqrt(dx * dx + dz * dz);
  const yaw = (Math.atan2(-dx, dz) * 180) / Math.PI;
  const pitch = clamp((-Math.atan2(dy, Math.max(1e-4, horiz)) * 180) / Math.PI, -85, 85);
  return { x: pitch, y: yaw };
}

interface CrabsquidState {
  accumulatedDamage: number;
  fleeUntilTick: number;
  fleeFromLocation?: Vector3;
  empCooldownUntilTick: number;
  biteCooldownUntilTick: number;
}

interface MesmerHypnosisState {
  readonly mesmerId: string;
  readonly playerId: string;
  biteCooldownUntilTick: number;
}

/**
 * ============================================================================
 * SISTEMA DE FAUNA ACOPLADA A SISTEMAS — PELAGOS PARTE 1B (§1)
 * ============================================================================
 *  - Crabsquid (`pelagos:crabsquid`): 500 HP, ~5 m/s, fotosensibilidad a luces,
 *    EMP 35 m / 5 s (CD 15 s normal / 30 s Cyclops), mordida 40 / 4 s, huida 8 s tras 30 daño.
 *  - Warper (`pelagos:warper`): 100 HP, acoplado a Kharaa (Etapa 1/Curado pasivo; E2 22, E3 42,
 *    E4–5 66), proyectil TP 10 daño + expulsión Seamoth/PRAWN (NUNCA Cyclops), inmune a Estasis,
 *    evasión por teletransporte si daño <100 HP.
 *  - Lava Larva (`pelagos:lava_larva`): 100 HP, ~1 m/s, adherencia a sockets de vehículos
 *    (44 Cyclops / 12 P.R.A.W.N.), drenaje 0.05 E/s, vulnerabilidad eléctrica x35, despegue global
 *    al activarse el Escudo del Cyclops.
 *  - Mesmer (`pelagos:mesmer`): 100 HP, mordida 35, hipnosis de orientación + atracción,
 *    interrumpible al golpear o salir del rango.
 */
export class FaunaPart1BSystem {
  private readonly crabsquidStates = new Map<string, CrabsquidState>();
  private readonly warperClawCooldowns = new Map<string, number>();
  private readonly warperWarpCooldowns = new Map<string, number>();
  private readonly larvaAttachedToVehicle = new Map<string, string>(); // larvaEntityId -> vehicleEntityId
  private readonly larvaRepelUntilTick = new Map<string, number>();
  private readonly electricDamageGuard = new Set<string>();
  private readonly mesmerHypnosisByPlayer = new Map<string, MesmerHypnosisState>();
  private readonly mesmerImmunityUntilTick = new Map<string, number>(); // key `${playerId}:${mesmerId}`
  private runHandle: number | undefined;

  constructor(private readonly gameModes: GameModeManager) {}

  public init(): void {
    if (this.runHandle !== undefined) return;

    // §1.2 Inmunidad de Warper al Rifle de Estasis
    PelagosBridge.registerStasisImmuneEntityType(WARPER_ENTITY_ID);

    // §1.3 Despegue global de todas las Lava Larvas cuando el Escudo del Cyclops se activa
    PelagosBridge.registerVehicleShieldListener((vehicleId) => {
      const now = system.currentTick;
      for (const [larvaId, attachedVehId] of this.larvaAttachedToVehicle.entries()) {
        if (attachedVehId !== vehicleId) continue;
        this.larvaAttachedToVehicle.delete(larvaId);
        this.larvaRepelUntilTick.set(larvaId, now + 160); // 8 s repelido
        try {
          const ent = world.getEntity(larvaId);
          if (ent && ent.isValid) {
            ent.applyImpulse({
              x: (Math.random() - 0.5) * 1.4,
              y: 0.45,
              z: (Math.random() - 0.5) * 1.4,
            });
            ent.dimension.spawnParticle("minecraft:electric_spark_particle", ent.location);
          }
        } catch {
          // Ignorar
        }
      }
    });

    // Evento de daño para Crabsquid (huida 30 dmg / 8 s), Warper (<100 evade), Lava Larva (35x eléctrico) y Mesmer (rompe hipnosis)
    world.afterEvents.entityHurt.subscribe((event) => {
      const ent = event.hurtEntity;
      if (!ent.isValid) return;

      if (ent.typeId === CRABSQUID_ENTITY_ID) {
        this.onCrabsquidHurt(ent, event.damage, event.damageSource.damagingEntity);
        return;
      }

      if (ent.typeId === WARPER_ENTITY_ID) {
        this.onWarperHurt(ent, event.damage);
        return;
      }

      if (ent.typeId === LAVA_LARVA_ENTITY_ID) {
        this.onLavaLarvaHurt(ent, event.damage, event.damageSource.cause, event.damageSource.damagingEntity);
        return;
      }

      if (ent.typeId === MESMER_ENTITY_ID) {
        const attacker = event.damageSource.damagingEntity;
        if (attacker instanceof Player) {
          this.breakMesmerHypnosis(attacker.id, ent.id, 200);
          attacker.onScreenDisplay.setActionBar("§a¡Hipnosis del Mesmer interrumpida!");
        }
      }
    });

    // Interrupción adicional de Mesmer al golpearlo cuerpo a cuerpo
    world.afterEvents.entityHitEntity.subscribe((event) => {
      if (event.damagingEntity instanceof Player && event.hitEntity.typeId === MESMER_ENTITY_ID) {
        this.breakMesmerHypnosis(event.damagingEntity.id, event.hitEntity.id, 200);
      }
    });

    // Limpieza al morir
    world.afterEvents.entityDie.subscribe((event) => {
      const id = event.deadEntity.id;
      this.crabsquidStates.delete(id);
      this.warperClawCooldowns.delete(id);
      this.warperWarpCooldowns.delete(id);
      if (this.larvaAttachedToVehicle.has(id)) {
        this.larvaAttachedToVehicle.delete(id);
        PelagosBridge.detachLavaLarva(id);
      }
      this.larvaRepelUntilTick.delete(id);
      for (const [playerId, hyp] of this.mesmerHypnosisByPlayer.entries()) {
        if (hyp.mesmerId === id) {
          this.mesmerHypnosisByPlayer.delete(playerId);
        }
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
  }

  public removePlayerById(playerId: string): void {
    this.mesmerHypnosisByPlayer.delete(playerId);
  }

  private tick(dtSeconds: number): void {
    const players = world.getAllPlayers().filter((p) => p.isValid);
    if (players.length === 0) return;

    const lights = PelagosBridge.getActiveLightSources();
    const seenIds = new Set<string>();

    for (const player of players) {
      let nearby: Entity[] = [];
      try {
        nearby = player.dimension.getEntities({
          location: player.location,
          maxDistance: 44,
          families: ["pelagos_part1b_fauna"],
        });
      } catch {
        continue;
      }

      for (const ent of nearby) {
        if (!ent.isValid || seenIds.has(ent.id)) continue;
        seenIds.add(ent.id);
        if (ent.hasTag("pelagos_tamed")) continue;

        switch (ent.typeId) {
          case CRABSQUID_ENTITY_ID:
            this.tickCrabsquid(ent, players, lights);
            break;
          case WARPER_ENTITY_ID:
            this.tickWarper(ent, players);
            break;
          case LAVA_LARVA_ENTITY_ID:
            this.tickLavaLarva(ent, players, dtSeconds);
            break;
          case MESMER_ENTITY_ID:
            this.tickMesmer(ent, players);
            break;
        }
      }
    }
  }

  // ── 1.1 Crabsquid ───────────────────────────────────────────────────────────

  private getOrCreateCrabsquidState(entityId: string): CrabsquidState {
    let st = this.crabsquidStates.get(entityId);
    if (!st) {
      st = {
        accumulatedDamage: 0,
        fleeUntilTick: 0,
        empCooldownUntilTick: 0,
        biteCooldownUntilTick: 0,
      };
      this.crabsquidStates.set(entityId, st);
    }
    return st;
  }

  private onCrabsquidHurt(ent: Entity, damage: number, attacker?: Entity): void {
    const st = this.getOrCreateCrabsquidState(ent.id);
    const res = stepCrabsquidDamageFlee(st.accumulatedDamage, damage);
    st.accumulatedDamage = res.nextAccumulated;
    if (res.triggerFleeSeconds > 0) {
      st.fleeUntilTick = system.currentTick + Math.round(res.triggerFleeSeconds * 20);
      st.fleeFromLocation = attacker?.isValid ? attacker.location : undefined;
      try {
        ent.dimension.spawnParticle("minecraft:water_evaporation_bucket_emitter", ent.location);
      } catch {
        // Ignorar
      }
    }
  }

  private tickCrabsquid(
    ent: Entity,
    players: readonly Player[],
    lights: ReturnType<typeof PelagosBridge.getActiveLightSources>
  ): void {
    const now = system.currentTick;
    const st = this.getOrCreateCrabsquidState(ent.id);

    // Estado de huida (8 s tras acumular >= 30 daño)
    if (st.fleeUntilTick > now) {
      const threatLoc =
        st.fleeFromLocation ??
        players.find((p) => p.dimension.id === ent.dimension.id)?.location;
      if (threatLoc) {
        this.impulseAwayFrom(ent, threatLoc, 0.45);
      }
      return;
    }

    // 1. Fotosensibilidad: atracción a fuentes de luz activas (linternas, bengalas, focos, faros)
    let nearestLight = undefined as (typeof lights)[number] | undefined;
    let nearestLightDist = 36;
    for (const light of lights) {
      if (light.dimensionId !== ent.dimension.id) continue;
      const d = distance3D(ent.location, light.location);
      if (d <= Math.max(light.radius, 28) && d < nearestLightDist) {
        nearestLight = light;
        nearestLightDist = d;
      }
    }

    // 2. Jugador/vehículo/base cercana
    let nearestPlayer: Player | undefined;
    let nearestPlayerDist = 28;
    for (const p of players) {
      if (p.dimension.id !== ent.dimension.id || this.gameModes.isCreative(p)) continue;
      const d = distance3D(ent.location, p.location);
      if (d < nearestPlayerDist) {
        nearestPlayer = p;
        nearestPlayerDist = d;
      }
    }

    const targetVehicle = nearestPlayer ? PelagosBridge.getPlayerVehicle(nearestPlayer) : undefined;
    const nearbyBase = PelagosBridge.findHabitatAtLocation(ent.dimension.id, ent.location);

    // Movimiento (~5 m/s): prioriza fuentes de luz activas, luego jugador/vehículo
    if (nearestLight && nearestLightDist > 3.0) {
      this.impulseTowards(ent, nearestLight.location, 0.42);
    } else if (nearestPlayer && nearestPlayerDist > 3.0) {
      this.impulseTowards(ent, nearestPlayer.location, 0.38);
    }

    // 3. Pulso EMP (radio 35 m, duración 5 s; CD 15 s normal / 30 s si objetivo es Cyclops)
    const shouldFireEmp =
      st.empCooldownUntilTick <= now &&
      ((nearestLight !== undefined && nearestLightDist <= 14) ||
        (targetVehicle !== undefined && nearestPlayerDist <= 22) ||
        nearbyBase !== undefined ||
        (nearestPlayer !== undefined && nearestPlayerDist <= 12));

    if (shouldFireEmp) {
      const isCyclops = targetVehicle?.kind === "cyclops";
      const emp = triggerCrabsquidEmpPulse(ent.dimension.id, ent.location, now, isCyclops);
      st.empCooldownUntilTick = now + emp.cooldownSeconds * 20;

      this.spawnEmpVisualRing(ent);

      for (const p of players) {
        if (p.dimension.id !== ent.dimension.id) continue;
        if (distance3D(ent.location, p.location) <= CRABSQUID_EMP_RADIUS_M) {
          if (PelagosBridge.getPlayerVehicle(p)) {
            PelagosBridge.applyVehicleDamage(p, 0, "emp");
          }
          p.onScreenDisplay.setActionBar(
            "§9⚡ [EMP CRABSQUID]§r Sistemas electrónicos desactivados durante 5 s (radio 35 m)"
          );
          try {
            p.playSound("beacon.deactivate", { volume: 0.9, pitch: 0.65 });
          } catch {
            // Ignorar
          }
        }
      }
    }

    // 4. Mordida cuerpo a cuerpo: 40 daño cada 4 s
    if (
      nearestPlayer &&
      !targetVehicle &&
      nearestPlayerDist <= 3.5 &&
      st.biteCooldownUntilTick <= now
    ) {
      st.biteCooldownUntilTick = now + CRABSQUID_BITE_COOLDOWN_SECONDS * 20;
      this.applySubnauticaDamage(nearestPlayer, CRABSQUID_BITE_DAMAGE, EntityDamageCause.entityAttack);
      try {
        nearestPlayer.playSound("mob.ravager.bite", { volume: 0.75, pitch: 0.85 });
      } catch {
        // Ignorar
      }
    }
  }

  private spawnEmpVisualRing(ent: Entity): void {
    const dim = ent.dimension;
    const c = ent.location;
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      for (const r of [4, 10, 18]) {
        try {
          dim.spawnParticle("minecraft:blue_flame_particle", {
            x: c.x + Math.cos(angle) * r,
            y: c.y + 0.5,
            z: c.z + Math.sin(angle) * r,
          });
        } catch {
          // Ignorar
        }
      }
    }
  }

  // ── 1.2 Warper ──────────────────────────────────────────────────────────────

  private onWarperHurt(ent: Entity, damage: number): void {
    const health = ent.getComponent(EntityComponentTypes.Health);
    const remaining = health ? health.currentValue : 0;
    if (!shouldWarperEvadeOnHit(damage, remaining)) {
      return; // Burst >= 100 HP mata al Warper
    }

    // Restaurar vida y teletransportarse fuera de combate (solo muere con burst >= 100)
    try {
      health?.resetToMaxValue();
    } catch {
      // Ignorar
    }

    this.spawnWarpParticles(ent.dimension, ent.location);
    const angle = Math.random() * Math.PI * 2;
    const dist = 18 + Math.random() * 8;
    const dest: Vector3 = {
      x: ent.location.x + Math.cos(angle) * dist,
      y: ent.location.y + (Math.random() - 0.5) * 4,
      z: ent.location.z + Math.sin(angle) * dist,
    };

    try {
      ent.dimension.playSound("mob.endermen.portal", ent.location, { volume: 0.9, pitch: 0.8 });
      ent.teleport(dest, { dimension: ent.dimension });
      this.spawnWarpParticles(ent.dimension, dest);
    } catch {
      // Ignorar
    }
  }

  private tickWarper(ent: Entity, players: readonly Player[]): void {
    const api = PelagosBridge.getPart2Api();
    const stage: KharaaStage = api?.isKharaaCured() ? "cured" : (api?.getKharaaStage() ?? 1);
    const profile = computeWarperCombatProfile(stage);
    if (!profile.hostile) {
      return; // Completamente pasivo en Kharaa Etapa 1 o Curado
    }

    const now = system.currentTick;
    let target: Player | undefined;
    let bestDist = 28;
    for (const p of players) {
      if (p.dimension.id !== ent.dimension.id || this.gameModes.isCreative(p)) continue;
      const d = distance3D(ent.location, p.location);
      if (d < bestDist) {
        target = p;
        bestDist = d;
      }
    }
    if (!target) return;

    // Garra cuerpo a cuerpo (22 / 42 / 66 según etapa de Kharaa)
    if (bestDist <= 3.2) {
      if ((this.warperClawCooldowns.get(ent.id) ?? 0) <= now) {
        this.warperClawCooldowns.set(ent.id, now + 50); // 2.5 s
        if (!PelagosBridge.getPlayerVehicle(target)) {
          this.applySubnauticaDamage(target, profile.clawDamage, EntityDamageCause.entityAttack);
          try {
            target.playSound("mob.endermen.scream", { volume: 0.65, pitch: 1.25 });
          } catch {
            // Ignorar
          }
        }
      }
      return;
    }

    // Proyectil de teletransporte (10 daño; expulsa de Seamoth/P.R.A.W.N., NUNCA del Cyclops)
    if (bestDist >= 5.5 && bestDist <= 24 && (this.warperWarpCooldowns.get(ent.id) ?? 0) <= now) {
      this.warperWarpCooldowns.set(ent.id, now + 120); // 6 s
      const impact = resolveWarperTeleportImpact(target);

      this.spawnWarpParticles(ent.dimension, ent.location);
      this.spawnWarpParticles(target.dimension, target.location);
      try {
        target.playSound("mob.endermen.portal", { volume: 0.9, pitch: 0.75 });
      } catch {
        // Ignorar
      }

      if (impact.blockedByCyclops) {
        target.onScreenDisplay.setActionBar(
          "§5[WARPER]§r El casco del Cyclops impidió la expulsión por teletransporte."
        );
        return;
      }

      this.applySubnauticaDamage(target, profile.projectileDamage, EntityDamageCause.magic);

      if (impact.canTeleportPlayer) {
        const dirToPlayer = normalizeVector3({
          x: target.location.x - ent.location.x,
          y: 0,
          z: target.location.z - ent.location.z,
        });
        const inFront: Vector3 = {
          x: ent.location.x + (dirToPlayer.x || 1) * 3.0,
          y: ent.location.y,
          z: ent.location.z + (dirToPlayer.z || 0) * 3.0,
        };
        const destBlk = tryGetBlock(ent.dimension, inFront);
        if (!destBlk || isWaterLikeBlock(destBlk) || destBlk.typeId === "minecraft:air") {
          try {
            target.teleport(inFront, { dimension: ent.dimension });
            this.spawnWarpParticles(ent.dimension, inFront);
          } catch {
            // Ignorar
          }
        }
        target.sendMessage(
          impact.ejectedVehicle
            ? "§5[WARPER]§r ¡Un Warper te expulsó de tu vehículo con un proyectil de teletransporte (-10 HP)!"
            : "§5[WARPER]§r ¡Un Warper te teletransportó frente a él (-10 HP)!"
        );
      }
      return;
    }

    // Acercarse al objetivo
    this.impulseTowards(ent, target.location, 0.28);
  }

  private spawnWarpParticles(dimension: Entity["dimension"], center: Vector3): void {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      try {
        dimension.spawnParticle("minecraft:dragon_breath_trail", {
          x: center.x + Math.cos(a) * 1.1,
          y: center.y + 0.8 + (i % 3) * 0.3,
          z: center.z + Math.sin(a) * 1.1,
        });
      } catch {
        // Ignorar
      }
    }
  }

  // ── 1.3 Lava Larva ──────────────────────────────────────────────────────────

  private onLavaLarvaHurt(
    ent: Entity,
    damage: number,
    cause: EntityDamageCause,
    attacker?: Entity
  ): void {
    if (this.electricDamageGuard.has(ent.id)) return;
    const isElectric =
      cause === EntityDamageCause.lightning ||
      attacker?.typeId === "pelagos:ampeel";
    if (!isElectric) return;

    const total = computeLavaLarvaIncomingDamage(damage, true);
    const extra = Math.max(0, Math.round(total - damage));
    if (extra <= 0) return;

    this.electricDamageGuard.add(ent.id);
    try {
      ent.applyDamage(extra, { cause: EntityDamageCause.magic });
      ent.dimension.spawnParticle("minecraft:electric_spark_particle", ent.location);
    } catch {
      // Ignorar
    } finally {
      this.electricDamageGuard.delete(ent.id);
    }
  }

  private tickLavaLarva(ent: Entity, players: readonly Player[], dtSeconds: number): void {
    const now = system.currentTick;
    const attachedVehicleId = this.larvaAttachedToVehicle.get(ent.id);

    // Si ya está adherida a un vehículo: drenar 0.05 E/s y revisar Escudo
    if (attachedVehicleId) {
      const ownerPlayer = players.find(
        (p) =>
          p.dimension.id === ent.dimension.id &&
          PelagosBridge.getPlayerVehicle(p)?.entityId === attachedVehicleId
      );

      if (ownerPlayer && PelagosBridge.isVehicleShieldActive(ownerPlayer)) {
        PelagosBridge.broadcastVehicleShieldActivated(attachedVehicleId);
        return;
      }

      const drain = computeLavaLarvaEnergyDrain(1, dtSeconds);
      PelagosBridge.drainVehicleEnergy(attachedVehicleId, drain);

      if (ownerPlayer) {
        try {
          ent.teleport(
            {
              x: ownerPlayer.location.x + Math.cos(now * 0.05) * 1.8,
              y: ownerPlayer.location.y + 0.4,
              z: ownerPlayer.location.z + Math.sin(now * 0.05) * 1.8,
            },
            { dimension: ownerPlayer.dimension }
          );
        } catch {
          // Ignorar
        }
      }
      return;
    }

    if ((this.larvaRepelUntilTick.get(ent.id) ?? 0) > now) {
      return;
    }

    // Buscar vehículos cercanos (Cyclops: 44 sockets / P.R.A.W.N.: 12 sockets)
    for (const p of players) {
      if (p.dimension.id !== ent.dimension.id) continue;
      const veh = PelagosBridge.getPlayerVehicle(p);
      if (!veh) continue;
      const maxSockets = getMaxLavaLarvaSockets(veh.kind);
      if (maxSockets <= 0) continue;
      if (PelagosBridge.isVehicleShieldActive(p)) continue;

      const dist = distance3D(ent.location, p.location);
      if (dist > 20) continue;

      if (dist <= 3.8) {
        if (PelagosBridge.attachLavaLarvaToVehicle(ent.id, veh.entityId, maxSockets)) {
          this.larvaAttachedToVehicle.set(ent.id, veh.entityId);
          p.onScreenDisplay.setActionBar(
            `§6[LAVA LARVA]§r Adherida al casco (${PelagosBridge.getAttachedLavaLarvae(veh.entityId).length}/${maxSockets}) — drenando 0.05 E/s`
          );
        }
        return;
      }

      // Velocidad baja ~1 m/s
      this.impulseTowards(ent, p.location, 0.14);
      return;
    }
  }

  // ── 1.4 Mesmer ──────────────────────────────────────────────────────────────

  private breakMesmerHypnosis(playerId: string, mesmerId: string, cooldownTicks: number): void {
    const active = this.mesmerHypnosisByPlayer.get(playerId);
    if (active && active.mesmerId === mesmerId) {
      this.mesmerHypnosisByPlayer.delete(playerId);
    }
    this.mesmerImmunityUntilTick.set(`${playerId}:${mesmerId}`, system.currentTick + cooldownTicks);
  }

  private tickMesmer(ent: Entity, players: readonly Player[]): void {
    const now = system.currentTick;

    for (const p of players) {
      if (p.dimension.id !== ent.dimension.id || this.gameModes.isCreative(p)) continue;
      if (PelagosBridge.getPlayerVehicle(p)) continue;

      const dist = distance3D(ent.location, p.location);
      const immKey = `${p.id}:${ent.id}`;
      const existing = this.mesmerHypnosisByPlayer.get(p.id);

      if (existing && existing.mesmerId === ent.id) {
        if (dist > MESMER_BREAK_RANGE_M) {
          this.mesmerHypnosisByPlayer.delete(p.id);
          continue;
        }
      } else {
        if (dist > MESMER_HYPNOSIS_RANGE_M) continue;
        if ((this.mesmerImmunityUntilTick.get(immKey) ?? 0) > now) continue;

        let viewDir: Vector3;
        try {
          viewDir = p.getViewDirection();
        } catch {
          continue;
        }
        if (!isLookingAtTarget(viewDir, p.getHeadLocation(), ent.location)) continue;

        this.mesmerHypnosisByPlayer.set(p.id, {
          mesmerId: ent.id,
          playerId: p.id,
          biteCooldownUntilTick: 0,
        });
      }

      // Aplicar orientación suave hacia el Mesmer + atracción hacia su mordida
      const mesmerEye: Vector3 = { x: ent.location.x, y: ent.location.y + 0.5, z: ent.location.z };
      const targetRot = computeYawPitchToTarget(p.getHeadLocation(), mesmerEye);
      try {
        const curRot = p.getRotation();
        let yawDiff = targetRot.y - curRot.y;
        while (yawDiff > 180) yawDiff -= 360;
        while (yawDiff < -180) yawDiff += 360;
        const blendedRot = {
          x: curRot.x + (targetRot.x - curRot.x) * 0.45,
          y: curRot.y + yawDiff * 0.45,
        };
        p.teleport(p.location, { dimension: p.dimension, rotation: blendedRot });

        const toMesmer = normalizeVector3({
          x: ent.location.x - p.location.x,
          y: ent.location.y - p.location.y,
          z: ent.location.z - p.location.z,
        });
        p.applyKnockback({ x: toMesmer.x * 0.35, z: toMesmer.z * 0.35 }, toMesmer.y * 0.18);
      } catch {
        // Ignorar
      }

      p.onScreenDisplay.setActionBar(
        "§d✦ Acércate a esa hermosa criatura... §7(Golpea al Mesmer para liberarte)"
      );

      if (dist <= 2.6) {
        this.applySubnauticaDamage(p, MESMER_BITE_DAMAGE, EntityDamageCause.entityAttack);
        this.breakMesmerHypnosis(p.id, ent.id, 120); // 6 s tras mordida
        try {
          p.playSound("mob.ravager.bite", { volume: 0.7, pitch: 1.35 });
        } catch {
          // Ignorar
        }
        p.sendMessage("§c[MESMER]§r ¡El Mesmer rompió el trance con una mordida (-35 HP)!");
      }
    }
  }

  // ── Utilidades físicas y de daño ────────────────────────────────────────────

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

  private impulseAwayFrom(ent: Entity, threat: Vector3, strength: number): void {
    const dir = normalizeVector3({
      x: ent.location.x - threat.x,
      y: ent.location.y - threat.y,
      z: ent.location.z - threat.z,
    });
    try {
      ent.applyImpulse({ x: dir.x * strength, y: dir.y * strength * 0.65, z: dir.z * strength });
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
}
