import {
  EntityComponentTypes,
  EntityDamageCause,
  type ItemCustomComponent,
  type Player,
  type StartupEvent,
  system,
  world,
} from "@minecraft/server";
import {
  BASE_OXYGEN_SECONDS,
  MAX_OXYGEN_CAP_SECONDS,
  type FinsConfig,
  type OxygenTankConfig,
} from "../config/gear.js";
import {
  SEA_LEVEL_Y,
  getOxygenDrainMultiplier,
} from "../config/zones.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { clamp, subnauticaHpToEntityHp } from "../core/mathUtils.js";
import {
  type PlayerPelagosGear,
  type PlayerSubmersionInfo,
  getPlayerPelagosGear,
  getPlayerSubmersionInfo,
} from "../core/playerContext.js";
import type { GameModeManager } from "./gameModes.js";
import type { HydrodynamicsSystem } from "./hydrodynamics.js";
import type { VitalsSystem } from "./vitals.js";

export const AIR_BLADDER_COMPONENT_ID = "pelagos:air_bladder_behavior";

const OXYGEN_DYNAMIC_PROP = "pelagos:o2_pool_v2";
const BLADDER_READY_PROP = "pelagos:air_bladder_ready_v1";

/** Glifos definidos en `packs/resource_pack/font/glyph_E1.png` (fila 0, cols 0..2). */
export const GLYPH_TANK_MK1_FULL = "\uE100";
export const GLYPH_TANK_MK1_HALF = "\uE101";
export const GLYPH_TANK_MK1_EMPTY = "\uE102";

const TANK_GLYPH_SLOTS = 10;
/** Parte 2 §1.1: recarga 30 O2/s en aire / superficie / hábitat presurizado. */
export const OXYGEN_RECHARGE_PER_SECOND = 30;
const BUBBLE_RECHARGE_PER_SECOND = 22;
/** Parte 2 §1.1: ahogamiento en ~5-10 s (8 s exactos) con fundido a negro al llegar a 0. */
const DROWNING_BLACKOUT_SECONDS = 8.0;
const AIR_BLADDER_INHALATION_SECONDS = 15;
const AIR_BLADDER_ASCENT_PULSES = 12; // ~2.4 s de ascenso rápido (~20 m/s)
const MANAGED_WATER_BREATHING_TICKS = 45;
const VANILLA_POTION_THRESHOLD_TICKS = 65;

export interface PlayerOxygenState {
  readonly playerId: string;
  /** Oxígeno total actual en segundos (base 45 s + tanque equipado, tope 225 s). */
  currentOxygenSeconds: number;
  /** Capacidad máxima actual (45 s sin tanque, 75 / 135 / 225 s con tanque). */
  maxOxygenSeconds: number;
  /** Reserva pulmonar base (45 s). */
  readonly vanillaReserveSeconds: number;
  readonly drowningSeconds: number;
  readonly airBladderReady: boolean;
  isSubmerged: boolean;
  isInBubbles: boolean;
  equippedTank?: OxygenTankConfig;
  equippedFins?: FinsConfig;
}

interface PlayerOxygenRuntime extends PlayerOxygenState {
  drowningSeconds: number;
  airBladderReady: boolean;
  airBladderAscentTicks: number;
  managedWaterBreathing: boolean;
  warned30s: boolean;
  warned10s: boolean;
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
 * Calcula capacidad total de oxígeno (Parte 2 §1.1):
 *   Base 45 s + Tanque (+30 / +90 / +90 / +180 s), con tope rígido 225 s.
 */
export function computeMaxOxygenSeconds(tankBonusSeconds: number): number {
  return clamp(BASE_OXYGEN_SECONDS + Math.max(0, tankBonusSeconds), BASE_OXYGEN_SECONDS, MAX_OXYGEN_CAP_SECONDS);
}

/**
 * Sistema de Oxígeno, Penalización por Profundidad, Respirador y Vejiga de Aire (Parte 2 §1.1).
 * Mantiene compatibilidad exacta con `packs/resource_pack/ui/hud_screen.json` (`O2:<10 glyphs>`).
 */
export class OxygenSystem {
  private readonly options: OxygenSystemOptions;
  private readonly states = new Map<string, PlayerOxygenRuntime>();
  private hudSuffixProvider: ((player: Player) => string) | undefined;
  private runHandle: number | undefined;
  private ascentHandle: number | undefined;

  constructor(
    options: Partial<OxygenSystemOptions> = {},
    private readonly gameModes: GameModeManager,
    private readonly vitals?: VitalsSystem,
    private readonly hydro?: HydrodynamicsSystem
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  public setHudSuffixProvider(provider: (player: Player) => string): void {
    this.hudSuffixProvider = provider;
  }

  /** Suma oxígeno instantáneo al jugador (ej. Pez Vejiga crudo +15 O2 o Coral Cerebro). */
  public addOxygenSeconds(player: Player, deltaSeconds: number): PlayerOxygenState {
    const runtime = this.getOrCreateRuntime(player);
    runtime.currentOxygenSeconds = clamp(
      runtime.currentOxygenSeconds + deltaSeconds,
      0,
      runtime.maxOxygenSeconds
    );
    if (runtime.currentOxygenSeconds > 0) {
      runtime.drowningSeconds = 0;
    }
    this.saveOxygenProperty(player, runtime.currentOxygenSeconds);
    return runtime;
  }

  public registerComponents(startupEvent: StartupEvent): void {
    const airBladderComp: ItemCustomComponent = {
      onUse: (event) => {
        this.handleAirBladderUse(event.source);
      },
    };
    startupEvent.itemComponentRegistry.registerCustomComponent(
      AIR_BLADDER_COMPONENT_ID,
      airBladderComp
    );
  }

  public init(): void {
    if (this.runHandle !== undefined) return;

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, this.options.tickInterval);

    this.ascentHandle = system.runInterval(() => {
      this.tickAirBladderAscent();
    }, 4);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    if (this.ascentHandle !== undefined) {
      system.clearRun(this.ascentHandle);
      this.ascentHandle = undefined;
    }
    this.states.clear();
  }

  public getPlayerState(player: Player): PlayerOxygenState {
    return this.getOrCreateRuntime(player);
  }

  public refillPlayer(player: Player): PlayerOxygenState {
    const gear = getPlayerPelagosGear(player);
    const runtime = this.getOrCreateRuntime(player);
    const maxO2 = computeMaxOxygenSeconds(gear.equippedTank?.bonusOxygenSeconds ?? 0);

    runtime.equippedTank = gear.equippedTank;
    runtime.equippedFins = gear.equippedFins;
    runtime.maxOxygenSeconds = maxO2;
    runtime.currentOxygenSeconds = maxO2;
    runtime.drowningSeconds = 0;
    runtime.airBladderReady = true;
    runtime.warned30s = false;
    runtime.warned10s = false;

    this.saveOxygenProperty(player, runtime.currentOxygenSeconds);
    this.saveBladderReady(player, true);
    return runtime;
  }

  public resetPlayer(player: Player): void {
    const runtime = this.states.get(player.id);
    this.removeManagedWaterBreathing(player, runtime);
    this.states.delete(player.id);
    this.refillPlayer(player);
  }

  public removePlayerById(playerId: string): void {
    this.states.delete(playerId);
  }

  /**
   * Vejiga de Aire (`pelagos:air_bladder`, Parte 2 §1.1):
   *  - Uso normal bajo agua: ascenso rápido (~20 m/s) hacia la superficie.
   *  - Agachado + uso bajo agua: inhalación secundaria (+15 s O2), se recarga al salir al aire.
   */
  private handleAirBladderUse(player: Player): void {
    if (!player.isValid) return;
    const runtime = this.getOrCreateRuntime(player);
    const submersion = getPlayerSubmersionInfo(player);

    if (!submersion.isInWater) {
      runtime.airBladderReady = true;
      this.saveBladderReady(player, true);
      player.sendMessage("§b[Vejiga de Aire]§r Cargada y lista. Úsala bajo el agua para ascender o agachado para inhalar +15 s de O2.");
      return;
    }

    if (!runtime.airBladderReady) {
      player.sendMessage("§e[Vejiga de Aire]§r Vacía — sal al aire para recargarla.");
      try {
        player.playSound("random.click", { volume: 0.4, pitch: 0.7 });
      } catch {
        // Ignorar
      }
      return;
    }

    if (player.isSneaking) {
      // Inhalación secundaria: +15 s O2 y se vacía hasta volver al aire
      runtime.airBladderReady = false;
      this.saveBladderReady(player, false);
      runtime.currentOxygenSeconds = Math.min(
        runtime.maxOxygenSeconds,
        runtime.currentOxygenSeconds + AIR_BLADDER_INHALATION_SECONDS
      );
      runtime.drowningSeconds = 0;
      this.saveOxygenProperty(player, runtime.currentOxygenSeconds);
      try {
        player.playSound("bubble.pop", { volume: 0.7, pitch: 1.3 });
      } catch {
        // Ignorar
      }
      player.sendMessage("§b[Vejiga de Aire]§r Inhalación de emergencia (+15 s O2). Recárgala en superficie.");
      return;
    }

    // Ascenso rápido (~20 m/s controlado cada 4 ticks)
    runtime.airBladderAscentTicks = AIR_BLADDER_ASCENT_PULSES;
    try {
      player.playSound("bubble.pop", { volume: 0.65, pitch: 1.45 });
    } catch {
      // Ignorar
    }
  }

  private tickAirBladderAscent(): void {
    for (const [playerId, runtime] of this.states) {
      if (runtime.airBladderAscentTicks <= 0) continue;
      const entity = world.getEntity(playerId);
      if (!entity || !entity.isValid || !("applyKnockback" in entity)) {
        runtime.airBladderAscentTicks = 0;
        continue;
      }
      const player = entity as Player;
      const headY = player.getHeadLocation().y;

      if (!player.isInWater || headY >= SEA_LEVEL_Y - 0.5) {
        runtime.airBladderAscentTicks = 0;
        continue;
      }

      runtime.airBladderAscentTicks--;
      try {
        // ~20 m/s de empuje vertical limpio hacia la superficie
        player.applyKnockback({ x: 0, z: 0 }, 0.95);
        player.dimension.spawnParticle("minecraft:bubble_column_up_particle", player.location);
      } catch {
        runtime.airBladderAscentTicks = 0;
      }
    }
  }

  private getOrCreateRuntime(player: Player): PlayerOxygenRuntime {
    let runtime = this.states.get(player.id);
    if (!runtime) {
      const gear = getPlayerPelagosGear(player);
      const maxO2 = computeMaxOxygenSeconds(gear.equippedTank?.bonusOxygenSeconds ?? 0);
      const saved = this.loadOxygenProperty(player);
      const initialO2 = saved !== undefined ? clamp(saved, 0, maxO2) : maxO2;

      runtime = {
        playerId: player.id,
        currentOxygenSeconds: initialO2,
        maxOxygenSeconds: maxO2,
        vanillaReserveSeconds: BASE_OXYGEN_SECONDS,
        drowningSeconds: 0,
        airBladderReady: this.loadBladderReady(player),
        airBladderAscentTicks: 0,
        isSubmerged: false,
        isInBubbles: false,
        equippedTank: gear.equippedTank,
        equippedFins: gear.equippedFins,
        managedWaterBreathing: false,
        warned30s: initialO2 <= 30,
        warned10s: initialO2 <= 10,
        unequippedTankHinted: false,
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
      // Ignorar
    }
  }

  private loadBladderReady(player: Player): boolean {
    try {
      const raw = player.getDynamicProperty(BLADDER_READY_PROP);
      return typeof raw === "boolean" ? raw : true;
    } catch {
      return true;
    }
  }

  private saveBladderReady(player: Player, ready: boolean): void {
    try {
      player.setDynamicProperty(BLADDER_READY_PROP, ready);
    } catch {
      // Ignorar
    }
  }

  private tick(): void {
    const dtSeconds = this.options.tickInterval / 20;

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;

      const runtime = this.getOrCreateRuntime(player);
      const submersion = getPlayerSubmersionInfo(player);
      const gear = getPlayerPelagosGear(player);
      const isCreative = this.gameModes.isCreative(player);

      // Consultar hábitat / vehículo vía Puente Parte 1
      const habitat = PelagosBridge.getPlayerHabitat(player);
      const vehicle = PelagosBridge.getPlayerVehicle(player);

      const habitatProvidesAir =
        habitat !== undefined &&
        !habitat.isFlooded &&
        (habitat.hasPower || habitat.isAboveWater || habitat.kind === "lifepod");
      const vehicleProvidesAir = vehicle?.providesOxygen === true;
      const inBreathableAir = habitatProvidesAir || vehicleProvidesAir || !submersion.isHeadInWater;

      // Actualizar capacidad máxima (45 s base + tanque, tope 225 s)
      const prevMax = runtime.maxOxygenSeconds;
      const newMax = computeMaxOxygenSeconds(gear.equippedTank?.bonusOxygenSeconds ?? 0);
      runtime.equippedTank = gear.equippedTank;
      runtime.equippedFins = gear.equippedFins;
      runtime.maxOxygenSeconds = newMax;

      if (newMax > prevMax && inBreathableAir) {
        runtime.currentOxygenSeconds = newMax;
      } else if (runtime.currentOxygenSeconds > newMax) {
        runtime.currentOxygenSeconds = newMax;
      }

      runtime.isSubmerged = !habitatProvidesAir && !vehicleProvidesAir && submersion.isUnderwater;
      runtime.isInBubbles = !habitatProvidesAir && submersion.isInBubbleColumn;

      // Aviso no invasivo si lleva tanque en inventario sin equipar
      if (
        runtime.isSubmerged &&
        gear.hasUnequippedTankInInventory &&
        !runtime.unequippedTankHinted
      ) {
        runtime.unequippedTankHinted = true;
        player.sendMessage(
          "§3[PELAGOS]§r Llevas un §bTanque de O2§r en el inventario. Equípalo en el pecho para aumentar tu reserva."
        );
      } else if (!runtime.isSubmerged) {
        runtime.unequippedTankHinted = false;
      }

      const existingWb = player.getEffect("water_breathing");
      const hasVanillaWaterBreathing =
        existingWb !== undefined && existingWb.duration > VANILLA_POTION_THRESHOLD_TICKS;

      const multiplier = getOxygenDrainMultiplier(submersion.currentY, gear.hasRebreather);

      let isRecharging = false;

      if (isCreative) {
        runtime.currentOxygenSeconds = newMax;
        runtime.drowningSeconds = 0;
        runtime.airBladderReady = true;
        runtime.warned30s = false;
        runtime.warned10s = false;
        this.removeManagedWaterBreathing(player, runtime);
      } else if (inBreathableAir) {
        // Recarga 30 O2/s en aire / superficie / hábitat con energía / vehículo
        isRecharging = runtime.currentOxygenSeconds < newMax;
        runtime.currentOxygenSeconds = Math.min(
          newMax,
          runtime.currentOxygenSeconds + OXYGEN_RECHARGE_PER_SECOND * dtSeconds
        );
        runtime.drowningSeconds = 0;
        if (!runtime.airBladderReady) {
          runtime.airBladderReady = true;
          this.saveBladderReady(player, true);
        }
        if (runtime.currentOxygenSeconds > 30) runtime.warned30s = false;
        if (runtime.currentOxygenSeconds > 10) runtime.warned10s = false;
        this.removeManagedWaterBreathing(player, runtime);
      } else if (submersion.isInBubbleColumn) {
        isRecharging = runtime.currentOxygenSeconds < newMax;
        runtime.currentOxygenSeconds = Math.min(
          newMax,
          runtime.currentOxygenSeconds + BUBBLE_RECHARGE_PER_SECOND * dtSeconds
        );
        runtime.drowningSeconds = 0;
        if (!hasVanillaWaterBreathing) {
          this.applyManagedWaterBreathing(player, runtime);
        }
        runtime.bubbleSoundCounter++;
        if (isRecharging && runtime.bubbleSoundCounter >= 3) {
          runtime.bubbleSoundCounter = 0;
          this.safePlaySound(player, "bubble.pop", 0.35, 1.25);
        }
      } else {
        // Sumergido en agua
        if (hasVanillaWaterBreathing) {
          runtime.drowningSeconds = 0;
        } else if (runtime.currentOxygenSeconds > 0) {
          runtime.currentOxygenSeconds = Math.max(
            0,
            runtime.currentOxygenSeconds - multiplier * dtSeconds
          );
          runtime.drowningSeconds = 0;

          // Suprimir ahogamiento vanilla prematuro (15 s) mientras el pool Subnautica tenga O2
          this.applyManagedWaterBreathing(player, runtime);

          if (this.gameModes.areVoiceAlertsEnabled()) {
            if (runtime.currentOxygenSeconds <= 30 && !runtime.warned30s) {
              runtime.warned30s = true;
              this.safePlaySound(player, "note.pling", 0.6, 0.8);
              player.sendMessage("§e[PDA]§r 30 segundos de oxígeno.");
            }
            if (runtime.currentOxygenSeconds <= 10 && !runtime.warned10s) {
              runtime.warned10s = true;
              this.safePlaySound(player, "note.pling", 0.75, 0.6);
              player.sendMessage("§c[PDA]§r ¡Oxígeno crítico (10 s)!");
            }
          }
        } else {
          // O2 en 0: secuencia de ahogamiento de ~5-10 s (8 s) con fundido progresivo a negro
          this.removeManagedWaterBreathing(player, runtime);
          runtime.drowningSeconds += dtSeconds;

          const progress = clamp(runtime.drowningSeconds / DROWNING_BLACKOUT_SECONDS, 0, 1);
          try {
            player.addEffect("darkness", 35, { amplifier: 0, showParticles: false });
            if (runtime.drowningSeconds >= 2.0 && Math.floor(runtime.drowningSeconds * 2) % 4 === 0) {
              player.camera.fade({
                fadeColor: { red: 0, green: 0, blue: 0 },
                fadeTime: {
                  fadeInTime: 0.45,
                  holdTime: progress * 1.1,
                  fadeOutTime: 0.35,
                },
              });
            }
          } catch {
            // Ignorar
          }

          if (Math.floor(runtime.drowningSeconds * 2) % 2 === 0) {
            this.safePlaySound(player, "mob.warden.heartbeat", 0.65 + progress * 0.3, 0.85);
            const health = player.getComponent(EntityComponentTypes.Health);
            if (health && health.currentValue > 0) {
              const dmg =
                runtime.drowningSeconds >= DROWNING_BLACKOUT_SECONDS
                  ? health.effectiveMax * 2
                  : Math.max(1, Math.round(subnauticaHpToEntityHp(14, health.effectiveMax)));
              try {
                player.applyDamage(dmg, { cause: EntityDamageCause.drowning });
              } catch {
                // Ignorar
              }
            }
          }
        }
      }

      // Persistencia ligera cada ~2 s
      runtime.persistCounter++;
      if (runtime.persistCounter >= 4) {
        runtime.persistCounter = 0;
        this.saveOxygenProperty(player, runtime.currentOxygenSeconds);
      }

      this.renderActionBarHud(
        player,
        runtime,
        submersion,
        gear,
        multiplier,
        !isCreative,
        isRecharging,
        habitatProvidesAir
      );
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
    if (!runtime?.managedWaterBreathing) return;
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
    multiplier: number,
    survivalLike: boolean,
    isRecharging: boolean,
    inBreathableHabitat: boolean
  ): void {
    const showTankBar = gear.equippedTank !== undefined;
    const isUnderwaterOutsideBase = !inBreathableHabitat && submersion.isUnderwater;
    const vitalsState = this.vitals?.getPlayerVitals(player);
    const vitalsLow =
      survivalLike &&
      this.gameModes.isVitalsEnabled(player) &&
      vitalsState !== undefined &&
      (vitalsState.food <= 35 || vitalsState.water <= 35);

    const extraSuffix = this.hudSuffixProvider ? this.hudSuffixProvider(player) : "";
    const shouldShowHud =
      isUnderwaterOutsideBase ||
      (survivalLike && isRecharging) ||
      vitalsLow ||
      extraSuffix.length > 0;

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

    // Preservar protocolo exacto `O2:<10 glyphs>` usado por `packs/resource_pack/ui/hud_screen.json`
    const tankPrefix = showTankBar
      ? `O2:${this.buildMiniTankGlyphs(runtime.currentOxygenSeconds, runtime.maxOxygenSeconds)}`
      : "";

    const o2Sec = Math.ceil(runtime.currentOxygenSeconds);
    const o2Max = Math.round(runtime.maxOxygenSeconds);
    const vitalsBadge =
      this.gameModes.isVitalsEnabled(player) && vitalsState
        ? ` §7| §6F:${Math.round(vitalsState.food)} §bW:${Math.round(vitalsState.water)}`
        : "";

    if (!isUnderwaterOutsideBase) {
      const locTag = inBreathableHabitat
        ? "§3⌂ Hábitat §a↑"
        : isRecharging
          ? "§a↑ Superficie"
          : "§7Superficie";
      try {
        player.onScreenDisplay.setActionBar(
          `${tankPrefix}§b${o2Sec}/${o2Max}s ${locTag}${vitalsBadge}${extraSuffix}`
        );
      } catch {
        // Ignorar
      }
      return;
    }

    const hydroState = this.hydro?.getPlayerState(player.id);
    const speedTag = hydroState ? ` §8${hydroState.targetSpeedMps.toFixed(1)}m/s` : "";
    const depthText = `§f${submersion.effectiveDepthMeters}m §8(Y=${submersion.currentY})`;
    const rebreatherTag = gear.hasRebreather ? " §a[Resp]" : "";
    const rateTag = multiplier > 1 ? ` §c(${multiplier.toFixed(1)}x)` : "";
    const statusText =
      runtime.currentOxygenSeconds <= 0
        ? "§4§l☠ SIN OXÍGENO"
        : submersion.isInBubbleColumn
          ? "§b↑ Burbujas"
          : `${submersion.zone?.hudColor ?? "§b"}${submersion.zone?.shortLabel ?? "Agua"}${rateTag}${rebreatherTag}`;

    const modePrefix = survivalLike ? "" : "§7[Creativo] ";
    const line = `${tankPrefix}${modePrefix}§b${o2Sec}/${o2Max}s §7| ${depthText} §7| ${statusText}${speedTag}${vitalsBadge}${extraSuffix}`;

    try {
      player.onScreenDisplay.setActionBar(line);
    } catch {
      // Ignorar
    }
  }

  private buildMiniTankGlyphs(currentSeconds: number, maxSeconds: number): string {
    if (maxSeconds <= 0) return "";
    const totalHalfUnits = TANK_GLYPH_SLOTS * 2;
    const clamped = clamp(currentSeconds, 0, maxSeconds);
    const filledHalfUnits =
      clamped <= 0
        ? 0
        : Math.max(1, Math.min(totalHalfUnits, Math.ceil((clamped / maxSeconds) * totalHalfUnits)));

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
