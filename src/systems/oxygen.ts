import {
  EffectTypes,
  EntityComponentTypes,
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

const TANK_OXYGEN_DYNAMIC_PROP = "pelagos:tank_o2_v1";

/** Glifos definidos en `packs/resource_pack/font/glyph_E1.png` (fila 0, cols 0..2). */
export const GLYPH_TANK_MK1_FULL = "\uE100";
export const GLYPH_TANK_MK1_HALF = "\uE101";
export const GLYPH_TANK_MK1_EMPTY = "\uE102";

const TANK_GLYPH_SLOTS = 10;
const SURFACE_RECHARGE_PER_SECOND = 18;
const BASE_RECHARGE_PER_SECOND = 22;
const BUBBLE_RECHARGE_PER_SECOND = 15;
const MANAGED_WATER_BREATHING_TICKS = 45;
const VANILLA_POTION_THRESHOLD_TICKS = 65;

export interface PlayerOxygenState {
  readonly playerId: string;
  /** Carga restante del tanque equipado en segundos (0..75 con Mk1). */
  currentOxygenSeconds: number;
  /** Capacidad máxima del tanque equipado en segundos (75 con Mk1, 0 sin tanque). */
  maxOxygenSeconds: number;
  /** Reserva pulmonar vanilla adicional (15s = 10 burbujas). */
  readonly vanillaReserveSeconds: number;
  isSubmerged: boolean;
  isInBubbles: boolean;
  equippedTank?: OxygenTankConfig;
  equippedFins?: FinsConfig;
}

interface PlayerOxygenRuntime extends PlayerOxygenState {
  managedWaterBreathing: boolean;
  finsSpeedApplied: boolean;
  lowTankWarned: boolean;
  emptyTankWarned: boolean;
  unequippedTankHinted: boolean;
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
 * Sistema de oxígeno PELAGOS:
 *  - Sin tanque equipado: respeta las 10 burbujas vanilla (15s) sin barra custom.
 *  - Con Tanque Mk1 equipado (90s totales = 75s de tanque + 15s burbujas vanilla):
 *    mantiene lleno el aire vanilla mientras el tanque tiene carga (>0s) y muestra
 *    10 mini tanques inclinados (`\uE100`, `\uE101`, `\uE102`) en el ActionBar.
 *    Al vaciarse (0s), deja bajar las 10 burbujas vanilla como reserva final de 15s.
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
    const tankMax = gear.equippedTank?.bonusOxygenSeconds ?? 0;

    runtime.equippedTank = gear.equippedTank;
    runtime.equippedFins = gear.equippedFins;
    runtime.maxOxygenSeconds = tankMax;
    runtime.currentOxygenSeconds = tankMax;
    runtime.lowTankWarned = false;
    runtime.emptyTankWarned = false;

    this.saveTankOxygenProperty(player, runtime.currentOxygenSeconds);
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
      const tankMax = gear.equippedTank?.bonusOxygenSeconds ?? 0;
      const saved = this.loadTankOxygenProperty(player);
      const initialTank =
        saved !== undefined
          ? tankMax > 0
            ? Math.min(Math.max(saved, 0), tankMax)
            : Math.max(saved, 0)
          : tankMax;

      runtime = {
        playerId: player.id,
        currentOxygenSeconds: initialTank,
        maxOxygenSeconds: tankMax,
        vanillaReserveSeconds: BASE_LUNG_OXYGEN_SECONDS,
        isSubmerged: false,
        isInBubbles: false,
        equippedTank: gear.equippedTank,
        equippedFins: gear.equippedFins,
        managedWaterBreathing: false,
        finsSpeedApplied: false,
        lowTankWarned: tankMax > 0 && initialTank <= 15,
        emptyTankWarned: tankMax > 0 && initialTank <= 0,
        unequippedTankHinted: false,
        persistCounter: 0,
        bubbleSoundCounter: 0,
        hudActive: false,
      };
      this.states.set(player.id, runtime);
    }
    return runtime;
  }

  private loadTankOxygenProperty(player: Player): number | undefined {
    try {
      const raw = player.getDynamicProperty(TANK_OXYGEN_DYNAMIC_PROP);
      return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
    } catch {
      return undefined;
    }
  }

  private saveTankOxygenProperty(player: Player, value: number): void {
    try {
      player.setDynamicProperty(TANK_OXYGEN_DYNAMIC_PROP, Math.round(value * 10) / 10);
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

      const previousTankMax = runtime.maxOxygenSeconds;
      const tankMax = gear.equippedTank?.bonusOxygenSeconds ?? 0;
      runtime.equippedTank = gear.equippedTank;
      runtime.equippedFins = gear.equippedFins;
      runtime.maxOxygenSeconds = tankMax;

      // Si el jugador equipa un Tanque Mk1 por primera vez (sin carga guardada previa), iniciar lleno
      if (tankMax > 0 && previousTankMax === 0 && runtime.currentOxygenSeconds <= 0 && !runtime.emptyTankWarned) {
        const saved = this.loadTankOxygenProperty(player);
        if (saved === undefined) {
          runtime.currentOxygenSeconds = tankMax;
        }
      }
      if (tankMax > 0 && runtime.currentOxygenSeconds > tankMax) {
        runtime.currentOxygenSeconds = tankMax;
      }

      runtime.isSubmerged = !isInsideBase && submersion.isUnderwater;
      runtime.isInBubbles = !isInsideBase && submersion.isInBubbleColumn;

      // 1. Impulso de velocidad de las Aletas (`pelagos:fins_basic`)
      this.updateFinsMovement(player, runtime, submersion, gear);

      // 2. Aviso no invasivo si lleva Tanque Mk1 en inventario pero no en el pecho
      if (
        !isInsideBase &&
        submersion.isUnderwater &&
        gear.hasUnequippedTankInInventory &&
        !runtime.unequippedTankHinted
      ) {
        runtime.unequippedTankHinted = true;
        player.sendMessage(
          "§3[PELAGOS]§r Llevas el §bTanque de O2 Mk1§r en tu inventario. Tócalo/úsalo para equiparlo en el pecho (75s de tanque + 15s burbujas vanilla y protección de Zona 2)."
        );
      } else if (isInsideBase || !submersion.isUnderwater) {
        runtime.unequippedTankHinted = false;
      }

      // 3. Comprobar poción/conduit vanilla de Respiración Acuática
      const existingWb = player.getEffect("water_breathing");
      const hasVanillaWaterBreathing =
        existingWb !== undefined && existingWb.duration > VANILLA_POTION_THRESHOLD_TICKS;

      // 4. Lógica de tanque vs burbujas vanilla
      let isRecharging = false;

      if (!gear.equippedTank) {
        // Sin tanque equipado: dejar actuar las 10 burbujas vanilla normales (15s)
        this.removeManagedWaterBreathing(player, runtime);
        runtime.lowTankWarned = false;
        runtime.emptyTankWarned = false;
      } else if (!survivalLike) {
        runtime.currentOxygenSeconds = tankMax;
        runtime.lowTankWarned = false;
        runtime.emptyTankWarned = false;
        this.removeManagedWaterBreathing(player, runtime);
      } else if (isInsideBase) {
        // Recarga progresiva dentro del Hábitat (muestra cómo se llenan los 10 mini tanques)
        isRecharging = runtime.currentOxygenSeconds < tankMax;
        runtime.currentOxygenSeconds = Math.min(
          tankMax,
          runtime.currentOxygenSeconds + BASE_RECHARGE_PER_SECOND * dtSeconds
        );
        if (runtime.currentOxygenSeconds > 15) {
          runtime.lowTankWarned = false;
        }
        if (runtime.currentOxygenSeconds > 0) {
          runtime.emptyTankWarned = false;
        }
        this.removeManagedWaterBreathing(player, runtime);
      } else if (submersion.isInBubbleColumn) {
        // Recarga progresiva bajo el agua en columnas de burbujas
        isRecharging = runtime.currentOxygenSeconds < tankMax;
        runtime.currentOxygenSeconds = Math.min(
          tankMax,
          runtime.currentOxygenSeconds + BUBBLE_RECHARGE_PER_SECOND * dtSeconds
        );
        if (runtime.currentOxygenSeconds > 15) {
          runtime.lowTankWarned = false;
        }
        if (runtime.currentOxygenSeconds > 0) {
          runtime.emptyTankWarned = false;
        }
        if (!hasVanillaWaterBreathing) {
          this.applyManagedWaterBreathing(player, runtime);
        }

        runtime.bubbleSoundCounter++;
        if (isRecharging && runtime.bubbleSoundCounter >= 3) {
          runtime.bubbleSoundCounter = 0;
          this.safePlaySound(player, "bubble.pop", 0.35, 1.25);
        }
      } else if (!submersion.isHeadInWater) {
        // Recarga progresiva en superficie / aire seco
        isRecharging = runtime.currentOxygenSeconds < tankMax;
        runtime.currentOxygenSeconds = Math.min(
          tankMax,
          runtime.currentOxygenSeconds + SURFACE_RECHARGE_PER_SECOND * dtSeconds
        );
        if (runtime.currentOxygenSeconds > 15) {
          runtime.lowTankWarned = false;
        }
        if (runtime.currentOxygenSeconds > 0) {
          runtime.emptyTankWarned = false;
        }
        this.removeManagedWaterBreathing(player, runtime);
      } else {
        // Cabeza sumergida en agua CON Tanque Mk1 equipado
        if (hasVanillaWaterBreathing) {
          // Poción/Conduit vanilla pausa el gasto del tanque
        } else if (runtime.currentOxygenSeconds > 0) {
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
            // Mantener llenas las 10 burbujas vanilla mientras el tanque tenga carga
            this.applyManagedWaterBreathing(player, runtime);

            if (runtime.currentOxygenSeconds <= 15 && !runtime.lowTankWarned) {
              runtime.lowTankWarned = true;
              this.safePlaySound(player, "note.pling", 0.65, 0.75);
              player.sendMessage(
                "§e[PELAGOS]§r ⚠ Tanque Mk1 bajo (§c15s§r + 15s de reserva vanilla)."
              );
            } else if (runtime.currentOxygenSeconds <= 5) {
              this.safePlaySound(player, "note.hat", 0.4, 1.35);
            }
          } else {
            // Tanque llegó a 0s: liberar burbujas vanilla como últimos 15s de emergencia
            this.removeManagedWaterBreathing(player, runtime);
            if (!runtime.emptyTankWarned) {
              runtime.emptyTankWarned = true;
              this.safePlaySound(player, "note.pling", 0.75, 0.55);
              player.sendMessage(
                "§c[PELAGOS]§r Tanque Mk1 vacío — usando reserva de burbujas vanilla (§e15s§r)."
              );
            }
          }
        } else {
          // Tanque en 0s: dejar que bajen las 10 burbujas vanilla naturalmente
          this.removeManagedWaterBreathing(player, runtime);
        }
      }

      // 5. Persistencia periódica ligera de carga del tanque (~cada 2s)
      if (gear.equippedTank) {
        runtime.persistCounter++;
        if (runtime.persistCounter >= 4) {
          runtime.persistCounter = 0;
          this.saveTankOxygenProperty(player, runtime.currentOxygenSeconds);
        }
      }

      // 6. Renderizar ActionBar compacta (mini tanques solo si lleva Tanque Mk1)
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
              Math.max(
                underwaterComp.effectiveMin,
                underwaterComp.defaultValue * fins.swimSpeedMultiplier
              )
            );
            underwaterComp.setCurrentValue(targetSpeed);
            runtime.finsSpeedApplied = true;
          }
        } catch {
          // Continuar con boost por efecto speed
        }
      }

      if (submersion.isInWater) {
        const currentSpeed = player.getEffect("speed");
        if (!currentSpeed || currentSpeed.duration <= 40) {
          try {
            player.addEffect("speed", 30, {
              amplifier: fins.waterSpeedEffectAmplifier,
              showParticles: false,
            });
          } catch {
            // Ignorar
          }
        }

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
      // Ignorar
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
    isRecharging: boolean,
    isInsideBase: boolean
  ): void {
    const hasTank = gear.equippedTank !== undefined && runtime.maxOxygenSeconds > 0;
    const tankRechargingOutOfWater = hasTank && survivalLike && isRecharging;
    const isUnderwaterOutsideBase = !isInsideBase && submersion.isUnderwater;

    const shouldShowHud = isUnderwaterOutsideBase || tankRechargingOutOfWater;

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

    // Construir los 10 mini tanques sin códigos de color encima (`§r` para respetar el pixel art)
    const tankGlyphs = hasTank
      ? `§r${this.buildMiniTankGlyphs(runtime.currentOxygenSeconds, runtime.maxOxygenSeconds)}`
      : "";

    // Caso 1: Recargando tanque en Hábitat o Superficie
    if (!isUnderwaterOutsideBase && hasTank) {
      const locationBadge = isInsideBase ? "§3⌂ Hábitat §a↑" : "§a↑ Superficie";
      try {
        player.onScreenDisplay.setActionBar(`${tankGlyphs} §7| ${locationBadge}`);
      } catch {
        // Ignorar
      }
      return;
    }

    // Caso 2: Bajo el agua (con o sin Tanque Mk1)
    const zone = submersion.zone;
    const depthColor = zone?.hudColor ?? "§b";
    const depthText = `${depthColor}${submersion.depthMeters}m §8(Y=${submersion.currentY})`;
    const statusText = this.buildZoneStatusText(submersion, gear, pressureStatus);
    const modePrefix = survivalLike ? "" : "§7[Creativo] ";

    const line = hasTank
      ? `${modePrefix}${tankGlyphs} §7| ${depthText} §7| ${statusText}`
      : `${modePrefix}${depthText} §7| ${statusText}`;

    try {
      player.onScreenDisplay.setActionBar(line);
    } catch {
      // Ignorar
    }
  }

  private buildZoneStatusText(
    submersion: PlayerSubmersionInfo,
    gear: PlayerPelagosGear,
    pressureStatus: PlayerPressureStatus | undefined
  ): string {
    const zone = submersion.zone;

    if (submersion.isInBubbleColumn) {
      return "§b↑ Burbujas";
    }
    if (zone?.isLethalLimit) {
      return "§4§l☠ PRESIÓN CRÍTICA";
    }
    if (zone && (pressureStatus?.isOverpressured ?? zone.pressureTier > gear.protectionTier)) {
      return "§c⚠ PRESIÓN Z2";
    }
    if (zone?.id === "zone_2_twilight") {
      return "§9Zona 2 §a✓";
    }
    if (zone) {
      return `${zone.hudColor}${zone.shortLabel}`;
    }
    return "§bAgua";
  }

  /**
   * Genera 10 mini tanques inclinados Mk1 (20 medios pasos) usando `\uE100`, `\uE101` y `\uE102`.
   */
  private buildMiniTankGlyphs(currentSeconds: number, maxSeconds: number): string {
    if (maxSeconds <= 0) {
      return "";
    }

    const totalHalfUnits = TANK_GLYPH_SLOTS * 2;
    const clamped = Math.min(Math.max(currentSeconds, 0), maxSeconds);
    const filledHalfUnits =
      clamped <= 0 ? 0 : Math.max(1, Math.min(totalHalfUnits, Math.ceil((clamped / maxSeconds) * totalHalfUnits)));

    let result = "";
    for (let i = 0; i < TANK_GLYPH_SLOTS; i++) {
      const fullThreshold = (i + 1) * 2;
      const halfThreshold = i * 2 + 1;

      if (filledHalfUnits >= fullThreshold) {
        result += GLYPH_TANK_MK1_FULL;
      } else if (filledHalfUnits === halfThreshold) {
        result += GLYPH_TANK_MK1_HALF;
      } else {
        result += GLYPH_TANK_MK1_EMPTY;
      }
    }
    return result;
  }

  private safePlaySound(player: Player, soundId: string, volume = 0.5, pitch = 1.0): void {
    try {
      player.playSound(soundId, { volume, pitch });
    } catch {
      // Ignorar
    }
  }
}
