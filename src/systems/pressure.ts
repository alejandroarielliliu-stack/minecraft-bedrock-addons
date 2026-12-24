import { EntityDamageCause, type Player, system, world } from "@minecraft/server";
import {
  CRITICAL_PRESSURE_MAX_Y,
  type DepthZoneConfig,
  type DepthZoneId,
  getDepthZoneForY,
} from "../config/zones.js";
import {
  getPlayerPelagosGear,
  getPlayerSubmersionInfo,
  isSurvivalLikeGameMode,
} from "../core/playerContext.js";
import type { BaseBuilderSystem } from "./baseBuilder.js";

export const PELAGOS_FOG_TAG = "pelagos:depth_fog";

export interface PlayerPressureStatus {
  readonly playerId: string;
  readonly currentY: number;
  readonly isUnderwater: boolean;
  readonly isInsideBase: boolean;
  readonly zone: DepthZoneConfig | undefined;
  readonly protectionTier: number;
  readonly isOverpressured: boolean;
  readonly isInLethalAbyss: boolean;
  readonly activeFogId: string | undefined;
}

export interface PressureSystemOptions {
  /** Frecuencia de evaluación de profundidad/presión en ticks (20 ticks = 1 segundo). */
  readonly tickInterval: number;
}

interface PlayerPressureRuntime {
  lastZoneId: DepthZoneId | undefined;
  lastProtectionTier: number;
  wasInsideBase: boolean;
  activeFogId: string | undefined;
  submergedSeconds: number;
  secondsSinceLastDamage: number;
  secondsSinceLastWarning: number;
  lastStatus: PlayerPressureStatus;
}

const DEFAULT_OPTIONS: PressureSystemOptions = {
  tickInterval: 20,
};

/**
 * Sistema de presión hidrostática y atmósfera submarina (`player.fogSettings`).
 * Evalúa periódicamente la coordenada Y bajo el agua para:
 *  - Zona 1 (Y=62..42): segura, niebla turquesa clara.
 *  - Zona 2 (Y=41..25): presión Tier 1 (requiere `pelagos:oxygen_tank_mk1`), niebla índigo.
 *  - Presión Crítica (Y<=24): daño letal rápido, alarma y niebla abisal.
 *  - Interior de Hábitat Submarino: anula la presión y limpia la niebla submarina.
 */
export class PressureSystem {
  private readonly options: PressureSystemOptions;
  private readonly baseBuilderSystem: BaseBuilderSystem | undefined;
  private readonly runtimes = new Map<string, PlayerPressureRuntime>();
  private runHandle: number | undefined;

  constructor(
    options: Partial<PressureSystemOptions> = {},
    baseBuilderSystem?: BaseBuilderSystem
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.baseBuilderSystem = baseBuilderSystem;
  }

  public init(): void {
    if (this.runHandle !== undefined) {
      return;
    }

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, this.options.tickInterval);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.runtimes.clear();
  }

  public evaluatePlayer(player: Player, protectionTier = 0): PlayerPressureStatus {
    const isInsideBase = this.baseBuilderSystem?.isPlayerInsideBase(player) !== undefined;
    const submersion = getPlayerSubmersionInfo(player);
    const zone = !isInsideBase && submersion.isUnderwater ? submersion.zone : undefined;
    const isInLethalAbyss =
      !isInsideBase && submersion.isUnderwater && submersion.currentY <= CRITICAL_PRESSURE_MAX_Y;
    const isOverpressured = !isInsideBase && zone !== undefined && zone.pressureTier > protectionTier;
    const runtime = this.runtimes.get(player.id);

    return {
      playerId: player.id,
      currentY: submersion.currentY,
      isUnderwater: submersion.isUnderwater,
      isInsideBase,
      zone,
      protectionTier,
      isOverpressured,
      isInLethalAbyss,
      activeFogId: runtime?.activeFogId,
    };
  }

  public getPlayerStatus(player: Player): PlayerPressureStatus {
    const runtime = this.runtimes.get(player.id);
    if (runtime) {
      return runtime.lastStatus;
    }
    const gear = getPlayerPelagosGear(player);
    return this.evaluatePlayer(player, gear.protectionTier);
  }

  public getActiveFogId(playerId: string): string | undefined {
    return this.runtimes.get(playerId)?.activeFogId;
  }

  public clearPlayerFog(player: Player): void {
    try {
      player.fogSettings.remove(PELAGOS_FOG_TAG);
    } catch {
      // Ignorar si la entidad no es válida aún
    }

    const runtime = this.runtimes.get(player.id);
    if (runtime) {
      runtime.activeFogId = undefined;
    }
  }

  public resetPlayer(player: Player): void {
    this.clearPlayerFog(player);
    this.runtimes.delete(player.id);
  }

  public removePlayerById(playerId: string): void {
    this.runtimes.delete(playerId);
  }

  private getOrCreateRuntime(player: Player): PlayerPressureRuntime {
    let runtime = this.runtimes.get(player.id);
    if (!runtime) {
      const currentY = Math.floor(player.location.y);
      runtime = {
        lastZoneId: undefined,
        lastProtectionTier: 0,
        wasInsideBase: false,
        activeFogId: undefined,
        submergedSeconds: 0,
        secondsSinceLastDamage: 0,
        secondsSinceLastWarning: 0,
        lastStatus: {
          playerId: player.id,
          currentY,
          isUnderwater: false,
          isInsideBase: false,
          zone: getDepthZoneForY(currentY),
          protectionTier: 0,
          isOverpressured: false,
          isInLethalAbyss: false,
          activeFogId: undefined,
        },
      };
      this.runtimes.set(player.id, runtime);
    }
    return runtime;
  }

  private syncFog(player: Player, runtime: PlayerPressureRuntime, desiredFogId: string | undefined): void {
    if (runtime.activeFogId === desiredFogId) {
      return;
    }

    try {
      player.fogSettings.remove(PELAGOS_FOG_TAG);
      if (desiredFogId) {
        player.fogSettings.push(desiredFogId, PELAGOS_FOG_TAG);
      }
      runtime.activeFogId = desiredFogId;
    } catch {
      // Si el cliente aún carga recursos o la entidad cambió de dimensión, reintentará en el próximo tick
    }
  }

  private safePlaySound(player: Player, soundId: string, volume = 0.6, pitch = 1.0): void {
    try {
      player.playSound(soundId, { volume, pitch });
    } catch {
      // Ignorar si el sonido no está disponible
    }
  }

  private tick(): void {
    const dtSeconds = this.options.tickInterval / 20;

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) {
        continue;
      }

      const runtime = this.getOrCreateRuntime(player);
      const submersion = getPlayerSubmersionInfo(player);
      const gear = getPlayerPelagosGear(player);
      const survivalLike = isSurvivalLikeGameMode(player);
      const isInsideBase = this.baseBuilderSystem?.isPlayerInsideBase(player) !== undefined;

      if (isInsideBase) {
        runtime.submergedSeconds = 0;
        runtime.secondsSinceLastDamage = 0;
        runtime.secondsSinceLastWarning = 0;
        this.syncFog(player, runtime, undefined);

        if (!runtime.wasInsideBase) {
          player.onScreenDisplay.setTitle(" ", {
            subtitle: "§3⌂ Hábitat Presurizado — Zona segura",
            fadeInDuration: 3,
            stayDuration: 30,
            fadeOutDuration: 12,
          });
          this.safePlaySound(player, "note.chime", 0.35, 1.15);
        }

        runtime.wasInsideBase = true;
        runtime.lastZoneId = undefined;
        runtime.lastProtectionTier = gear.protectionTier;
        runtime.lastStatus = {
          playerId: player.id,
          currentY: submersion.currentY,
          isUnderwater: false,
          isInsideBase: true,
          zone: undefined,
          protectionTier: gear.protectionTier,
          isOverpressured: false,
          isInLethalAbyss: false,
          activeFogId: runtime.activeFogId,
        };
        continue;
      }

      runtime.wasInsideBase = false;

      if (submersion.isUnderwater) {
        runtime.submergedSeconds += dtSeconds;
      } else {
        runtime.submergedSeconds = 0;
        runtime.secondsSinceLastDamage = 0;
        runtime.secondsSinceLastWarning = 0;
      }

      const zone = submersion.isUnderwater ? submersion.zone : undefined;
      const desiredFogId = zone?.fogId;
      this.syncFog(player, runtime, desiredFogId);

      const previousZoneId = runtime.lastZoneId;
      const previousProtectionTier = runtime.lastProtectionTier;
      const zoneChanged = zone?.id !== previousZoneId;
      const protectionChanged = gear.protectionTier !== previousProtectionTier;

      // Protección contra falsos positivos en cascadas mineras secas a Y <= 24:
      // si el jugador ya descendía desde Zona 2 o lleva >= 2s sumergido, la presión crítica es inmediata.
      const hadalGracePassed =
        previousZoneId === "zone_2_twilight" ||
        previousZoneId === "lethal_abyss" ||
        runtime.submergedSeconds >= 2;

      const isInLethalAbyss =
        zone?.isLethalLimit === true && hadalGracePassed;
      const isOverpressured =
        zone !== undefined &&
        zone.pressureTier > gear.protectionTier &&
        (!zone.isLethalLimit || hadalGracePassed);

      // Avisos claros en pantalla al entrar en capas o cambiar protección
      if (zone && (zoneChanged || protectionChanged)) {
        this.emitZoneTransitionFeedback(
          player,
          zone,
          previousZoneId,
          gear.protectionTier,
          isOverpressured
        );
        if (zoneChanged) {
          runtime.secondsSinceLastDamage = 0;
          runtime.secondsSinceLastWarning = 0;
        }
      }

      // Daño y efectos de presión en Survival/Adventure
      if (survivalLike && isOverpressured && zone && zone.damageIntervalSeconds > 0) {
        runtime.secondsSinceLastDamage += dtSeconds;
        runtime.secondsSinceLastWarning += dtSeconds;

        if (zone.isLethalLimit) {
          // Y <= 24: daño letal rápido (4 HP / s) + alarma y efectos abisales
          if (runtime.secondsSinceLastDamage >= zone.damageIntervalSeconds) {
            runtime.secondsSinceLastDamage = 0;
            this.applyCriticalPressureTick(player, zone.unprotectedDamageAmount);
          }

          if (runtime.secondsSinceLastWarning >= 4) {
            runtime.secondsSinceLastWarning = 0;
            player.onScreenDisplay.setTitle("§4§l☠ PRESIÓN CRÍTICA", {
              subtitle: "§cProfundidad Y≤24 — ¡ASCIENDE AHORA!",
              fadeInDuration: 2,
              stayDuration: 35,
              fadeOutDuration: 10,
            });
          }
        } else {
          // Zona 2 (Y=41..25) sin Tanque Mk1: daño periódico + efectos de compresión
          if (runtime.secondsSinceLastDamage >= zone.damageIntervalSeconds) {
            runtime.secondsSinceLastDamage = 0;
            this.applyZone2PressureTick(player, zone.unprotectedDamageAmount);
          }

          if (runtime.secondsSinceLastWarning >= 8) {
            runtime.secondsSinceLastWarning = 0;
            player.onScreenDisplay.setTitle("§c⚠ ALERTA DE PRESIÓN", {
              subtitle: "§eZona 2 — Equipa Tanque Mk1 o sube a Y≥42",
              fadeInDuration: 4,
              stayDuration: 40,
              fadeOutDuration: 12,
            });
          }
        }
      } else {
        runtime.secondsSinceLastDamage = 0;
        runtime.secondsSinceLastWarning = 0;
      }

      runtime.lastZoneId = zone?.id;
      runtime.lastProtectionTier = gear.protectionTier;
      runtime.lastStatus = {
        playerId: player.id,
        currentY: submersion.currentY,
        isUnderwater: submersion.isUnderwater,
        isInsideBase: false,
        zone,
        protectionTier: gear.protectionTier,
        isOverpressured,
        isInLethalAbyss,
        activeFogId: runtime.activeFogId,
      };
    }
  }

  private emitZoneTransitionFeedback(
    player: Player,
    zone: DepthZoneConfig,
    previousZoneId: DepthZoneId | undefined,
    protectionTier: number,
    isOverpressured: boolean
  ): void {
    if (zone.isLethalLimit) {
      player.onScreenDisplay.setTitle("§4§l☠ PRESIÓN CRÍTICA", {
        subtitle: "§cProfundidad Y≤24 — Casco al límite, ¡ASCIENDE!",
        fadeInDuration: 2,
        stayDuration: 45,
        fadeOutDuration: 12,
      });
      this.safePlaySound(player, "mob.warden.heartbeat", 0.9, 0.75);
      this.safePlaySound(player, "note.bass", 0.8, 0.5);
      return;
    }

    if (zone.id === "zone_2_twilight") {
      if (isOverpressured) {
        player.onScreenDisplay.setTitle("§c⚠ PRESIÓN ELEVADA", {
          subtitle: "§eZona 2 (Y=41..25) — Equipa Tanque Mk1 o asciende",
          fadeInDuration: 4,
          stayDuration: 50,
          fadeOutDuration: 15,
        });
        this.safePlaySound(player, "block.iron_trapdoor.close", 0.75, 0.6);
      } else if (protectionTier >= zone.pressureTier) {
        player.onScreenDisplay.setTitle("§9Zona 2 — Talud Crepuscular", {
          subtitle: "§aTanque Mk1 estabiliza la presión",
          fadeInDuration: 5,
          stayDuration: 35,
          fadeOutDuration: 15,
        });
        this.safePlaySound(player, "note.chime", 0.4, 0.9);
      }
      return;
    }

    if (
      zone.id === "zone_1_shallows" &&
      (previousZoneId === "zone_2_twilight" || previousZoneId === "lethal_abyss")
    ) {
      player.onScreenDisplay.setTitle(" ", {
        subtitle: "§bZona 1 — Presión estabilizada",
        fadeInDuration: 3,
        stayDuration: 30,
        fadeOutDuration: 12,
      });
      this.safePlaySound(player, "bubble.pop", 0.45, 1.1);
    }
  }

  private applyZone2PressureTick(player: Player, damage: number): void {
    try {
      player.applyDamage(damage, { cause: EntityDamageCause.suffocation });
      player.addEffect("slowness", 55, { amplifier: 0, showParticles: false });
      player.addEffect("mining_fatigue", 55, { amplifier: 0, showParticles: false });
      player.addEffect("darkness", 50, { amplifier: 0, showParticles: false });
    } catch {
      // Ignorar si el jugador murió durante el tick
    }
    this.safePlaySound(player, "mob.warden.heartbeat", 0.55, 0.9);
  }

  private applyCriticalPressureTick(player: Player, damage: number): void {
    try {
      player.applyDamage(damage, { cause: EntityDamageCause.suffocation });
      player.addEffect("darkness", 65, { amplifier: 0, showParticles: false });
      player.addEffect("slowness", 45, { amplifier: 1, showParticles: false });
      player.addEffect("nausea", 85, { amplifier: 0, showParticles: false });
    } catch {
      // Ignorar si el jugador murió durante el tick
    }
    this.safePlaySound(player, "mob.warden.heartbeat", 0.95, 0.65);
    this.safePlaySound(player, "note.bass", 0.7, 0.5);
  }
}
