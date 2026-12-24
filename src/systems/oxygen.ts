import {
  EffectTypes,
  EntityComponentTypes,
  EntityDamageCause,
  type Player,
  system,
  world,
} from "@minecraft/server";
import {
  BASE_LUNG_OXYGEN_SECONDS,
  type FinsConfig,
  type OxygenTankConfig,
} from "../config/gear.js";
import { type DepthZoneConfig, getDepthZoneForY } from "../config/zones.js";
import {
  type PlayerPelagosGear,
  type PlayerSubmersionInfo,
  getPlayerPelagosGear,
  getPlayerSubmersionInfo,
  isSurvivalLikeGameMode,
} from "../core/playerContext.js";
import type { BaseBuilderSystem } from "./baseBuilder.js";
import type { PlayerPressureStatus, PressureSystem } from "./pressure.js";

const OXYGEN_DYNAMIC_PROP = "pelagos:oxygen_v1";
const SURFACE_RECHARGE_PER_SECOND = 30;
const BASE_RECHARGE_PER_SECOND = 35;
const BUBBLE_RECHARGE_PER_SECOND = 25;
const HYPOXIA_DAMAGE_INTERVAL_SECONDS = 1.0;
const HYPOXIA_DAMAGE_AMOUNT = 2;
const MANAGED_WATER_BREATHING_TICKS = 45;
const VANILLA_POTION_THRESHOLD_TICKS = 65;

export interface PlayerOxygenState {
  readonly playerId: string;
  currentOxygenSeconds: number;
  maxOxygenSeconds: number;
  isSubmerged: boolean;
  isInBubbles: boolean;
  equippedTank?: OxygenTankConfig;
  equippedFins?: FinsConfig;
}

interface PlayerOxygenRuntime extends PlayerOxygenState {
  managedWaterBreathing: boolean;
  finsSpeedApplied: boolean;
  lowOxygenWarned: boolean;
  unequippedTankHinted: boolean;
  hypoxiaAccumulatorSeconds: number;
  persistCounter: number;
  bubbleSoundCounter: number;
  hudActive: boolean;
}

export interface OxygenSystemOptions {
  /** Frecuencia de actualización del sistema en ticks (20 ticks = 1 segundo). */
  readonly tickInterval: number;
}

const DEFAULT_OPTIONS: OxygenSystemOptions = {
  tickInterval: 10,
};

/**
 * Sistema encargado de gestionar la reserva de O2, recarga en superficie/burbujas,
 * consumo escalado por profundidad y Tanque Mk1, impulso de Aletas y HUD en ActionBar.
 */
export class OxygenSystem {
  private readonly options: OxygenSystemOptions;
  private readonly pressureSystem: PressureSystem | undefined;
  private readonly baseBuilderSystem: BaseBuilderSystem | undefined;
  private readonly states = new Map<string, PlayerOxygenRuntime>();
  private runHandle: number | undefined;

  constructor(
    options: Partial<OxygenSystemOptions> = {},
    pressureSystem?: PressureSystem,
    baseBuilderSystem?: BaseBuilderSystem
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.pressureSystem = pressureSystem;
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
    this.states.clear();
  }

  public getPlayerState(player: Player): PlayerOxygenState {
    return this.getOrCreateRuntime(player);
  }

  public computeDrainPerSecond(
    zone: DepthZoneConfig | undefined,
    protectionTier = 0,
    efficiencyBonus = 0
  ): number {
    const baseMultiplier = zone
      ? protectionTier >= zone.pressureTier
        ? zone.protectedOxygenDrainMultiplier
        : zone.oxygenDrainMultiplier
      : 1.0;

    const clampedBonus = Math.min(Math.max(efficiencyBonus, 0), 0.75);
    return baseMultiplier * (1 - clampedBonus);
  }

  public resolveZoneForPlayer(player: Player): DepthZoneConfig | undefined {
    return getDepthZoneForY(player.location.y);
  }

  public refillPlayer(player: Player): PlayerOxygenState {
    const gear = getPlayerPelagosGear(player);
    const runtime = this.getOrCreateRuntime(player);
    const maxOxygen = BASE_LUNG_OXYGEN_SECONDS + (gear.equippedTank?.bonusOxygenSeconds ?? 0);

    runtime.equippedTank = gear.equippedTank;
    runtime.equippedFins = gear.equippedFins;
    runtime.maxOxygenSeconds = maxOxygen;
    runtime.currentOxygenSeconds = maxOxygen;
    runtime.lowOxygenWarned = false;
    runtime.hypoxiaAccumulatorSeconds = 0;

    this.saveOxygenProperty(player, runtime.currentOxygenSeconds);
    return runtime;
  }

  public resetPlayer(player: Player): void {
    const runtime = this.states.get(player.id);
    if (runtime?.finsSpeedApplied) {
      this.resetUnderwaterMovement(player);
    }
    this.removeManagedWaterBreathing(player, runtime);
    this.states.delete(player.id);
    this.refillPlayer(player);
  }

  public removePlayerById(playerId: string): void {
    this.states.delete(playerId);
  }

  private getOrCreateRuntime(player: Player): PlayerOxygenRuntime {
    let runtime = this.states.get(player.id);
    if (!runtime) {
      const gear = getPlayerPelagosGear(player);
      const maxOxygen = BASE_LUNG_OXYGEN_SECONDS + (gear.equippedTank?.bonusOxygenSeconds ?? 0);
      const saved = this.loadOxygenProperty(player);
      const initialOxygen =
        saved !== undefined ? Math.min(Math.max(saved, 0), maxOxygen) : maxOxygen;

      runtime = {
        playerId: player.id,
        currentOxygenSeconds: initialOxygen,
        maxOxygenSeconds: maxOxygen,
        isSubmerged: false,
        isInBubbles: false,
        equippedTank: gear.equippedTank,
        equippedFins: gear.equippedFins,
        managedWaterBreathing: false,
        finsSpeedApplied: false,
        lowOxygenWarned: initialOxygen <= 15,
        unequippedTankHinted: false,
        hypoxiaAccumulatorSeconds: 0,
        persistCounter: 0,
        bubbleSoundCounter: 0,
        hudActive: false,
      };
      this.states.set(player.id, runtime);
    }
    return runtime;
  }

  private loadOxygenProperty(player: Player): number | undefined {
    try {
      const raw = player.getDynamicProperty(OXYGEN_DYNAMIC_PROP);
      return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
    } catch {
      return undefined;
    }
  }

  private saveOxygenProperty(player: Player, value: number): void {
    try {
      player.setDynamicProperty(OXYGEN_DYNAMIC_PROP, Math.round(value * 10) / 10);
    } catch {
      // Ignorar si el jugador se desconectó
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

      // 1. Actualizar capacidad de oxígeno por Tanque Mk1 equipado
      const previousMax = runtime.maxOxygenSeconds;
      const newMax = BASE_LUNG_OXYGEN_SECONDS + (gear.equippedTank?.bonusOxygenSeconds ?? 0);
      runtime.equippedTank = gear.equippedTank;
      runtime.equippedFins = gear.equippedFins;
      runtime.maxOxygenSeconds = newMax;

      if (
        newMax > previousMax &&
        (isInsideBase || !submersion.isHeadInWater || submersion.isInBubbleColumn)
      ) {
        // Al equipar tanque en superficie, base o burbujas, rellenar inmediatamente la capacidad extra
        runtime.currentOxygenSeconds = newMax;
      } else if (runtime.currentOxygenSeconds > newMax) {
        runtime.currentOxygenSeconds = newMax;
      }

      runtime.isSubmerged = !isInsideBase && submersion.isUnderwater;
      runtime.isInBubbles = !isInsideBase && submersion.isInBubbleColumn;

      // 2. Aplicar velocidad de nado de las Aletas (`pelagos:fins_basic`)
      this.updateFinsMovement(player, runtime, submersion, gear);

      // 3. Aviso útil no invasivo si lleva el Tanque Mk1 en inventario pero no en el pecho
      if (
        !isInsideBase &&
        submersion.isUnderwater &&
        gear.hasUnequippedTankInInventory &&
        !runtime.unequippedTankHinted
      ) {
        runtime.unequippedTankHinted = true;
        player.sendMessage(
          "§3[PELAGOS]§r Llevas el §bTanque de O2 Mk1§r en tu inventario. Tócalo/úsalo para equiparlo en el pecho (90s de O2 + protección de Zona 2)."
        );
      } else if (isInsideBase || !submersion.isUnderwater) {
        runtime.unequippedTankHinted = false;
      }

      // 4. Comprobar sinergia con pociones/conduit vanilla de Respiración Acuática
      const existingWb = player.getEffect("water_breathing");
      const hasVanillaWaterBreathing =
        existingWb !== undefined &&
        existingWb.duration > VANILLA_POTION_THRESHOLD_TICKS;

      // 5. Lógica de drenaje / recarga de oxígeno
      let isRecharging = false;

      if (!survivalLike) {
        runtime.currentOxygenSeconds = runtime.maxOxygenSeconds;
        runtime.hypoxiaAccumulatorSeconds = 0;
        runtime.lowOxygenWarned = false;
        this.removeManagedWaterBreathing(player, runtime);
      } else if (isInsideBase) {
        // Interior de Hábitat Submarino: recarga rápida de O2
        isRecharging = runtime.currentOxygenSeconds < runtime.maxOxygenSeconds;
        runtime.currentOxygenSeconds = Math.min(
          runtime.maxOxygenSeconds,
          runtime.currentOxygenSeconds + BASE_RECHARGE_PER_SECOND * dtSeconds
        );
        runtime.hypoxiaAccumulatorSeconds = 0;
        if (runtime.currentOxygenSeconds > 20) {
          runtime.lowOxygenWarned = false;
        }
        this.removeManagedWaterBreathing(player, runtime);
      } else if (submersion.isInBubbleColumn) {
        // Recarga rápida bajo el agua en columnas de burbujas (soul sand / magma)
        isRecharging = runtime.currentOxygenSeconds < runtime.maxOxygenSeconds;
        runtime.currentOxygenSeconds = Math.min(
          runtime.maxOxygenSeconds,
          runtime.currentOxygenSeconds + BUBBLE_RECHARGE_PER_SECOND * dtSeconds
        );
        runtime.hypoxiaAccumulatorSeconds = 0;
        if (runtime.currentOxygenSeconds > 20) {
          runtime.lowOxygenWarned = false;
        }
        if (!hasVanillaWaterBreathing) {
          this.applyManagedWaterBreathing(player, runtime);
        }

        runtime.bubbleSoundCounter++;
        if (isRecharging && runtime.bubbleSoundCounter >= 3) {
          runtime.bubbleSoundCounter = 0;
          this.safePlaySound(player, "bubble.pop", 0.4, 1.25);
        }
      } else if (!submersion.isHeadInWater) {
        // Recarga en superficie o aire seco
        isRecharging = runtime.currentOxygenSeconds < runtime.maxOxygenSeconds;
        runtime.currentOxygenSeconds = Math.min(
          runtime.maxOxygenSeconds,
          runtime.currentOxygenSeconds + SURFACE_RECHARGE_PER_SECOND * dtSeconds
        );
        runtime.hypoxiaAccumulatorSeconds = 0;
        if (runtime.currentOxygenSeconds > 20) {
          runtime.lowOxygenWarned = false;
        }
        this.removeManagedWaterBreathing(player, runtime);
      } else {
        // Cabeza sumergida en agua
        if (hasVanillaWaterBreathing) {
          runtime.hypoxiaAccumulatorSeconds = 0;
        } else {
          const efficiencyBonus = gear.equippedFins?.oxygenEfficiencyBonus ?? 0;
          const drainPerSecond = this.computeDrainPerSecond(
            submersion.zone,
            gear.protectionTier,
            efficiencyBonus
          );
          runtime.currentOxygenSeconds = Math.max(
            0,
            runtime.currentOxygenSeconds - drainPerSecond * dtSeconds
          );

          if (runtime.currentOxygenSeconds > 0) {
            this.applyManagedWaterBreathing(player, runtime);
            runtime.hypoxiaAccumulatorSeconds = 0;

            if (runtime.currentOxygenSeconds <= 15 && !runtime.lowOxygenWarned) {
              runtime.lowOxygenWarned = true;
              this.safePlaySound(player, "note.pling", 0.65, 0.7);
              player.sendMessage("§e[PELAGOS]§r ⚠ Oxígeno bajo (§c15s§r). Asciende o busca burbujas.");
            } else if (runtime.currentOxygenSeconds <= 5) {
              this.safePlaySound(player, "note.hat", 0.45, 1.4);
            }
          } else {
            // Sin oxígeno: quitar soporte y aplicar hipoxia controlada
            this.removeManagedWaterBreathing(player, runtime);
            runtime.hypoxiaAccumulatorSeconds += dtSeconds;

            if (runtime.hypoxiaAccumulatorSeconds >= HYPOXIA_DAMAGE_INTERVAL_SECONDS) {
              runtime.hypoxiaAccumulatorSeconds = 0;
              try {
                player.applyDamage(HYPOXIA_DAMAGE_AMOUNT, { cause: EntityDamageCause.drowning });
                player.addEffect("darkness", 45, { amplifier: 0, showParticles: false });
              } catch {
                // Ignorar si murió
              }
              this.safePlaySound(player, "mob.warden.heartbeat", 0.7, 1.15);
            }
          }
        }
      }

      // 6. Persistencia periódica ligera cada ~2 segundos (4 ciclos de 10 ticks)
      runtime.persistCounter++;
      if (runtime.persistCounter >= 4) {
        runtime.persistCounter = 0;
        this.saveOxygenProperty(player, runtime.currentOxygenSeconds);
      }

      // 7. Renderizar HUD unificado en ActionBar
      const pressureStatus = this.pressureSystem
        ? this.pressureSystem.getPlayerStatus(player)
        : undefined;

      this.renderActionBarHud(
        player,
        runtime,
        submersion,
        gear,
        pressureStatus,
        survivalLike,
        hasVanillaWaterBreathing,
        isRecharging,
        isInsideBase
      );
    }
  }

  private updateFinsMovement(
    player: Player,
    runtime: PlayerOxygenRuntime,
    submersion: PlayerSubmersionInfo,
    gear: PlayerPelagosGear
  ): void {
    const fins = gear.equippedFins;

    if (fins) {
      if (!runtime.finsSpeedApplied) {
        try {
          const underwaterComp = player.getComponent(EntityComponentTypes.UnderwaterMovement);
          if (underwaterComp) {
            const targetSpeed = Math.min(
              underwaterComp.effectiveMax,
              Math.max(underwaterComp.effectiveMin, underwaterComp.defaultValue * fins.swimSpeedMultiplier)
            );
            underwaterComp.setCurrentValue(targetSpeed);
            runtime.finsSpeedApplied = true;
          }
        } catch {
          // Continuar con el boost por efecto de velocidad bajo agua
        }
      }

      if (submersion.isInWater) {
        // Aplicar velocidad bajo agua sin sobrescribir pociones vanilla más largas
        const currentSpeed = player.getEffect("speed");
        if (!currentSpeed || currentSpeed.duration <= 40) {
          try {
            player.addEffect("speed", 30, {
              amplifier: fins.waterSpeedEffectAmplifier,
              showParticles: false,
            });
          } catch {
            // Ignorar si falla
          }
        }

        // Soporte futuro si Bedrock expone `dolphins_grace`
        if (player.isSwimming && EffectTypes.get("dolphins_grace")) {
          try {
            player.addEffect("dolphins_grace", 30, { amplifier: 0, showParticles: false });
          } catch {
            // No disponible en Bedrock actual
          }
        }
      }
    } else if (runtime.finsSpeedApplied) {
      this.resetUnderwaterMovement(player);
      runtime.finsSpeedApplied = false;
    }
  }

  private resetUnderwaterMovement(player: Player): void {
    try {
      const underwaterComp = player.getComponent(EntityComponentTypes.UnderwaterMovement);
      underwaterComp?.resetToDefaultValue();
    } catch {
      // Ignorar si la entidad ya no es válida
    }
  }

  private applyManagedWaterBreathing(player: Player, runtime: PlayerOxygenRuntime): void {
    try {
      player.addEffect("water_breathing", MANAGED_WATER_BREATHING_TICKS, {
        amplifier: 0,
        showParticles: false,
      });
      runtime.managedWaterBreathing = true;
    } catch {
      // Ignorar
    }
  }

  private removeManagedWaterBreathing(
    player: Player,
    runtime: PlayerOxygenRuntime | undefined
  ): void {
    if (!runtime?.managedWaterBreathing) {
      return;
    }
    try {
      const effect = player.getEffect("water_breathing");
      if (effect && effect.duration <= VANILLA_POTION_THRESHOLD_TICKS) {
        player.removeEffect("water_breathing");
      }
    } catch {
      // Ignorar
    }
    runtime.managedWaterBreathing = false;
  }

  private renderActionBarHud(
    player: Player,
    runtime: PlayerOxygenRuntime,
    submersion: PlayerSubmersionInfo,
    gear: PlayerPelagosGear,
    pressureStatus: PlayerPressureStatus | undefined,
    survivalLike: boolean,
    hasVanillaWaterBreathing: boolean,
    isRecharging: boolean,
    isInsideBase: boolean
  ): void {
    const shouldShowHud =
      (!isInsideBase && submersion.isUnderwater) ||
      (survivalLike && runtime.currentOxygenSeconds < runtime.maxOxygenSeconds);

    if (!shouldShowHud) {
      if (runtime.hudActive) {
        runtime.hudActive = false;
        try {
          player.onScreenDisplay.setActionBar("");
        } catch {
          // Ignorar
        }
      }
      return;
    }

    runtime.hudActive = true;

    const currentRounded = Math.ceil(runtime.currentOxygenSeconds);
    const maxRounded = Math.round(runtime.maxOxygenSeconds);
    const ratio = maxRounded > 0 ? runtime.currentOxygenSeconds / maxRounded : 0;
    const bar = this.buildOxygenBar(ratio, isRecharging || submersion.isInBubbleColumn);

    const tankBadge = gear.equippedTank ? ` §3[${gear.equippedTank.shortTag}]` : "";
    const finsBadge = gear.equippedFins && submersion.isInWater ? " §b»" : "";
    const modePrefix = survivalLike ? "" : "§7[Creativo] ";
    const oxygenText = hasVanillaWaterBreathing
      ? `§bO2 ${bar} §b∞${tankBadge}${finsBadge}`
      : `§bO2 ${bar} §f${currentRounded}/${maxRounded}s${tankBadge}${finsBadge}`;

    if (isInsideBase) {
      try {
        player.onScreenDisplay.setActionBar(`${oxygenText} §7| §3⌂ Hábitat §a↑ O2`);
      } catch {
        // Ignorar
      }
      return;
    }

    if (!submersion.isUnderwater) {
      try {
        player.onScreenDisplay.setActionBar(`${oxygenText} §7| §a↑ Superficie`);
      } catch {
        // Ignorar
      }
      return;
    }

    const zone = submersion.zone;
    const depthColor = zone?.hudColor ?? "§b";
    const depthText = `${depthColor}${submersion.depthMeters}m §8(Y=${submersion.currentY})`;

    let statusText: string;
    if (submersion.isInBubbleColumn) {
      statusText = "§b↑ Burbujas";
    } else if (zone?.isLethalLimit) {
      statusText = "§4§l☠ PRESIÓN CRÍTICA";
    } else if (
      zone &&
      (pressureStatus?.isOverpressured ?? zone.pressureTier > gear.protectionTier)
    ) {
      statusText = "§c⚠ PRESIÓN Z2";
    } else if (zone?.id === "zone_2_twilight") {
      statusText = "§9Zona 2 §a✓";
    } else if (zone) {
      statusText = `${zone.hudColor}${zone.shortLabel}`;
    } else {
      statusText = "§bAgua";
    }

    try {
      player.onScreenDisplay.setActionBar(
        `${modePrefix}${oxygenText} §7| ${depthText} §7| ${statusText}`
      );
    } catch {
      // Ignorar
    }
  }

  private buildOxygenBar(ratio: number, isRecharging: boolean): string {
    const totalSegments = 10;
    const clamped = Math.min(Math.max(ratio, 0), 1);
    const filled = Math.round(clamped * totalSegments);
    const empty = totalSegments - filled;

    let color = "§a";
    if (isRecharging) {
      color = "§b";
    } else if (clamped <= 0.25) {
      color = "§c";
    } else if (clamped <= 0.5) {
      color = "§e";
    }

    return `${color}${"█".repeat(filled)}§8${"░".repeat(empty)}`;
  }

  private safePlaySound(player: Player, soundId: string, volume = 0.5, pitch = 1.0): void {
    try {
      player.playSound(soundId, { volume, pitch });
    } catch {
      // Ignorar
    }
  }
}
