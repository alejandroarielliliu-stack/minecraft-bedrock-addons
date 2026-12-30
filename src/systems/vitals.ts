import {
  EntityComponentTypes,
  EntityDamageCause,
  type ItemStack,
  type Player,
  system,
  world,
} from "@minecraft/server";
import {
  CONSUMABLE_BY_ID,
  DEFAULT_DECAY_SECONDS,
} from "../config/consumables.js";
import { clamp, subnauticaHpToEntityHp } from "../core/mathUtils.js";
import type { GameModeManager } from "./gameModes.js";

/**
 * Constantes exactas de Vitales y Frescura (Parte 2 §1.2).
 */
export const VITALS_CONSTANTS = {
  FOOD_NORMAL_MAX: 100,
  FOOD_OVERFEED_MAX: 200,
  FOOD_DRAIN_PER_SECOND: 100 / (42 * 60), // -100 cada 42 min (~0.0396825/s)
  WATER_MAX: 100, // tope rígido 100
  WATER_DRAIN_PER_SECOND: 1 / 20, // -1 cada 20 s (-100 cada 33.33 min)
  VITALS_EFFECT_INTERVAL_SECONDS: 10,
  STARVATION_SUBNAUTICA_HP_PER_SECOND: 1.0, // ~1 HP/s en 0 comida
  DEHYDRATION_SUBNAUTICA_HP_PER_SECOND: 1.4, // ~1.4 HP/s en 0 agua
  REGEN_THRESHOLD_SUM: 150, // (Comida + Agua) >= 150
  REGEN_SUBNAUTICA_HP_PER_10S: 0.41666, // ~2.5 HP/min
} as const;

const FOOD_DYNAMIC_PROP = "pelagos:food_v1";
const WATER_DYNAMIC_PROP = "pelagos:water_v1";
// V2 usa el reloj persistente del mundo. V1 usaba los ticks de una sola sesión.
const ITEM_BORN_TICK_PROP = "pelagos:born_world_tick_v2";
const LOT_PREFIX = "§8Lote · ";
const FOOD_LORE = /^§(?:[ae]Frescura: (\d+)%|cPodrido \(0%\))$/;

function readBornTick(stack: ItemStack): number | undefined {
  if (stack.maxAmount === 1) {
    const raw = stack.getDynamicProperty(ITEM_BORN_TICK_PROP);
    return typeof raw === "number" ? raw : undefined;
  }
  // La API de Bedrock no permite propiedades dinámicas en ítems apilables.
  const lot = stack.getLore().find(line => line.startsWith(LOT_PREFIX));
  if (!lot) return undefined;
  const tick = Number(lot.slice(LOT_PREFIX.length));
  return Number.isSafeInteger(tick) ? tick : undefined;
}

function previousFreshness(stack: ItemStack): number {
  const old = FOOD_LORE.exec(stack.getLore()[0] ?? "");
  return old ? clamp(Number(old[1] ?? 0) / 100, 0, 1) : 1;
}

export interface PlayerVitalsState {
  readonly playerId: string;
  food: number;
  water: number;
}

interface PlayerVitalsRuntime extends PlayerVitalsState {
  tenSecondAccumulator: number;
  damageRemainderMcHp: number;
  healRemainderMcHp: number;
  warnedFood20: boolean;
  warnedWater20: boolean;
  persistCounter: number;
}

/**
 * Calcula frescura normalizada [0..1] para un ítem perecedero según los ticks transcurridos.
 */
export function computeItemFreshnessRatio(
  bornTick: number,
  currentTick: number,
  decaySeconds: number
): number {
  if (decaySeconds <= 0) return 1;
  const elapsedSeconds = Math.max(0, (currentTick - bornTick) / 20);
  return clamp(1 - elapsedSeconds / decaySeconds, 0, 1);
}

/**
 * Función pura de paso de vitales (usada tanto en runtime como en verificación unitaria).
 * Cuando `isSeated === true` (Silla o Banco, Bloque 3 §4.1), el drenaje de Comida y Agua se CONGELA.
 */
export function stepVitalsTick(
  food: number,
  water: number,
  dtSeconds: number,
  isSeated = false
): { food: number; water: number } {
  if (isSeated) {
    return {
      food: clamp(food, 0, VITALS_CONSTANTS.FOOD_OVERFEED_MAX),
      water: clamp(water, 0, VITALS_CONSTANTS.WATER_MAX),
    };
  }
  return {
    food: clamp(
      food - VITALS_CONSTANTS.FOOD_DRAIN_PER_SECOND * dtSeconds,
      0,
      VITALS_CONSTANTS.FOOD_OVERFEED_MAX
    ),
    water: clamp(
      water - VITALS_CONSTANTS.WATER_DRAIN_PER_SECOND * dtSeconds,
      0,
      VITALS_CONSTANTS.WATER_MAX
    ),
  };
}

/**
 * Sistema de Comida (0..200), Agua (0..100), Regeneración (0.41666 HP/10s si F+W>=150)
 * y Frescura por ítem (Parte 2 §1.2 + congelación al sentarse Bloque 3 §4.1).
 */
export class VitalsSystem {
  private readonly states = new Map<string, PlayerVitalsRuntime>();
  private readonly seatedPlayers = new Set<string>();
  private oxygenGainCallback: ((player: Player, seconds: number) => void) | undefined;
  private runHandle: number | undefined;
  private freshnessHandle: number | undefined;
  private consumeUnsub: (() => void) | undefined;

  constructor(private readonly gameModes: GameModeManager) {}

  public setOxygenGainCallback(cb: (player: Player, seconds: number) => void): void {
    this.oxygenGainCallback = cb;
  }

  public setPlayerSeated(playerId: string, seated: boolean): void {
    if (seated) {
      this.seatedPlayers.add(playerId);
    } else {
      this.seatedPlayers.delete(playerId);
    }
  }

  public isPlayerSeated(playerId: string): boolean {
    return this.seatedPlayers.has(playerId);
  }

  public init(): void {
    if (this.runHandle !== undefined) return;

    this.runHandle = system.runInterval(() => {
      this.tickVitals();
    }, 20);

    // Escaneo ligero de frescura cada 10 s (200 ticks) para no impactar rendimiento en móvil
    this.freshnessHandle = system.runInterval(() => {
      this.tickFreshness();
    }, 200);

    const handler = world.afterEvents.itemCompleteUse.subscribe((event) => {
      this.handleItemConsumed(event.source, event.itemStack);
    });
    this.consumeUnsub = () => world.afterEvents.itemCompleteUse.unsubscribe(handler);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    if (this.freshnessHandle !== undefined) {
      system.clearRun(this.freshnessHandle);
      this.freshnessHandle = undefined;
    }
    this.consumeUnsub?.();
    this.consumeUnsub = undefined;
    this.states.clear();
  }

  public getPlayerVitals(player: Player): PlayerVitalsState {
    return this.getOrCreateRuntime(player);
  }

  public refillPlayer(player: Player): PlayerVitalsState {
    const rt = this.getOrCreateRuntime(player);
    rt.food = VITALS_CONSTANTS.FOOD_NORMAL_MAX;
    rt.water = VITALS_CONSTANTS.WATER_MAX;
    rt.warnedFood20 = false;
    rt.warnedWater20 = false;
    rt.damageRemainderMcHp = 0;
    rt.healRemainderMcHp = 0;
    this.saveVitals(player, rt);
    return rt;
  }

  public resetOnRespawn(player: Player): void {
    const rt = this.getOrCreateRuntime(player);
    // Al reaparecer, restaurar a niveles saludables mínimos (>= 50)
    rt.food = Math.max(rt.food, 55);
    rt.water = Math.max(rt.water, 55);
    rt.warnedFood20 = false;
    rt.warnedWater20 = false;
    rt.tenSecondAccumulator = 0;
    rt.damageRemainderMcHp = 0;
    this.saveVitals(player, rt);
  }

  public removePlayerById(playerId: string): void {
    this.states.delete(playerId);
    this.seatedPlayers.delete(playerId);
  }

  /** Aplica un consumible (comida o agua) respetando tope de sobrealimentación 200 y agua rígido 100. */
  public applyConsumableDelta(
    player: Player,
    foodDelta: number,
    waterDelta: number
  ): PlayerVitalsState {
    const rt = this.getOrCreateRuntime(player);

    if (foodDelta > 0) {
      // Permite sobrealimentar hasta 200 si come cerca/por encima de 100
      rt.food = clamp(rt.food + foodDelta, 0, VITALS_CONSTANTS.FOOD_OVERFEED_MAX);
    } else if (foodDelta < 0) {
      rt.food = clamp(rt.food + foodDelta, 0, VITALS_CONSTANTS.FOOD_OVERFEED_MAX);
    }

    rt.water = clamp(rt.water + waterDelta, 0, VITALS_CONSTANTS.WATER_MAX);

    if (rt.food > 25) rt.warnedFood20 = false;
    if (rt.water > 25) rt.warnedWater20 = false;

    this.saveVitals(player, rt);
    return rt;
  }

  public getItemFreshness(stack: ItemStack): number | undefined {
    const spec = CONSUMABLE_BY_ID.get(stack.typeId);
    if (!spec || !spec.perishable) {
      return undefined;
    }
    const bornRaw = readBornTick(stack);
    if (typeof bornRaw !== "number") {
      return previousFreshness(stack);
    }
    return computeItemFreshnessRatio(
      bornRaw,
      world.getAbsoluteTime(),
      spec.decaySeconds ?? DEFAULT_DECAY_SECONDS
    );
  }

  private getOrCreateRuntime(player: Player): PlayerVitalsRuntime {
    let rt = this.states.get(player.id);
    if (!rt) {
      const savedFood = this.loadNumberProp(player, FOOD_DYNAMIC_PROP);
      const savedWater = this.loadNumberProp(player, WATER_DYNAMIC_PROP);
      rt = {
        playerId: player.id,
        food: savedFood !== undefined ? clamp(savedFood, 0, VITALS_CONSTANTS.FOOD_OVERFEED_MAX) : 100,
        water: savedWater !== undefined ? clamp(savedWater, 0, VITALS_CONSTANTS.WATER_MAX) : 100,
        tenSecondAccumulator: 0,
        damageRemainderMcHp: 0,
        healRemainderMcHp: 0,
        warnedFood20: false,
        warnedWater20: false,
        persistCounter: 0,
      };
      this.states.set(player.id, rt);
    }
    return rt;
  }

  private loadNumberProp(player: Player, key: string): number | undefined {
    try {
      const val = player.getDynamicProperty(key);
      return typeof val === "number" && Number.isFinite(val) ? val : undefined;
    } catch {
      return undefined;
    }
  }

  private saveVitals(player: Player, rt: PlayerVitalsRuntime): void {
    try {
      player.setDynamicProperty(FOOD_DYNAMIC_PROP, Math.round(rt.food * 10) / 10);
      player.setDynamicProperty(WATER_DYNAMIC_PROP, Math.round(rt.water * 10) / 10);
    } catch {
      // Ignorar si se desconectó
    }
  }

  private tickVitals(): void {
    const dtSeconds = 1.0;

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;
      const rt = this.getOrCreateRuntime(player);

      if (!this.gameModes.isVitalsEnabled(player)) {
        rt.food = VITALS_CONSTANTS.FOOD_NORMAL_MAX;
        rt.water = VITALS_CONSTANTS.WATER_MAX;
        rt.tenSecondAccumulator = 0;
        continue;
      }

      const isSeated = this.seatedPlayers.has(player.id);
      const stepped = stepVitalsTick(rt.food, rt.water, dtSeconds, isSeated);
      rt.food = stepped.food;
      rt.water = stepped.water;

      // Mantener saturación vanilla en orden para que el hambre vanilla no duplique daño
      if (rt.food > 15) {
        try {
          player.addEffect("saturation", 25, { amplifier: 0, showParticles: false });
        } catch {
          // Ignorar
        }
      }

      // Avisos (silenciados en modo Extremo según Parte 2 §1.3)
      if (this.gameModes.areVoiceAlertsEnabled()) {
        if (rt.food <= 20 && !rt.warnedFood20) {
          rt.warnedFood20 = true;
          player.sendMessage("§e[PDA]§r Se recomienda ingesta de calorías (§6Comida ≤ 20§r).");
          try {
            player.playSound("note.pling", { volume: 0.5, pitch: 0.8 });
          } catch {
            // Ignorar
          }
        }
        if (rt.water <= 20 && !rt.warnedWater20) {
          rt.warnedWater20 = true;
          player.sendMessage("§b[PDA]§r Busca fluidos de inmediato (§cAgua ≤ 20§r).");
          try {
            player.playSound("note.pling", { volume: 0.55, pitch: 0.7 });
          } catch {
            // Ignorar
          }
        }
      }

      // Tics de daño y regeneración cada 10 segundos exactos
      rt.tenSecondAccumulator += dtSeconds;
      if (rt.tenSecondAccumulator >= VITALS_CONSTANTS.VITALS_EFFECT_INTERVAL_SECONDS) {
        rt.tenSecondAccumulator -= VITALS_CONSTANTS.VITALS_EFFECT_INTERVAL_SECONDS;
        this.applyTenSecondEffects(player, rt);
      }

      rt.persistCounter++;
      if (rt.persistCounter >= 5) {
        rt.persistCounter = 0;
        this.saveVitals(player, rt);
      }
    }
  }

  private applyTenSecondEffects(player: Player, rt: PlayerVitalsRuntime): void {
    const health = player.getComponent(EntityComponentTypes.Health);
    if (!health || health.currentValue <= 0) return;

    let subnauticaDamage = 0;
    if (rt.food <= 0) {
      subnauticaDamage +=
        VITALS_CONSTANTS.STARVATION_SUBNAUTICA_HP_PER_SECOND *
        VITALS_CONSTANTS.VITALS_EFFECT_INTERVAL_SECONDS;
    }
    if (rt.water <= 0) {
      subnauticaDamage +=
        VITALS_CONSTANTS.DEHYDRATION_SUBNAUTICA_HP_PER_SECOND *
        VITALS_CONSTANTS.VITALS_EFFECT_INTERVAL_SECONDS;
    }

    if (subnauticaDamage > 0) {
      const exactMcDmg = subnauticaHpToEntityHp(subnauticaDamage, health.effectiveMax) + rt.damageRemainderMcHp;
      const wholeDmg = Math.floor(exactMcDmg);
      rt.damageRemainderMcHp = exactMcDmg - wholeDmg;

      if (wholeDmg > 0) {
        try {
          player.applyDamage(wholeDmg, { cause: EntityDamageCause.starve });
        } catch {
          // Ignorar
        }
      }
      return;
    }

    // Regeneración: 0.41666 HP cada 10 s (~2.5 HP/min) si (Comida + Agua) >= 150
    if (rt.food + rt.water >= VITALS_CONSTANTS.REGEN_THRESHOLD_SUM && health.currentValue < health.effectiveMax) {
      const exactMcHeal =
        subnauticaHpToEntityHp(VITALS_CONSTANTS.REGEN_SUBNAUTICA_HP_PER_10S, health.effectiveMax) +
        rt.healRemainderMcHp;
      const wholeHeal = Math.floor(exactMcHeal);
      rt.healRemainderMcHp = exactMcHeal - wholeHeal;

      if (wholeHeal > 0) {
        try {
          health.setCurrentValue(Math.min(health.effectiveMax, health.currentValue + wholeHeal));
        } catch {
          // Ignorar
        }
      }
    }
  }

  private handleItemConsumed(player: Player, stack: ItemStack): void {
    if (!player.isValid) return;
    const spec = CONSUMABLE_BY_ID.get(stack.typeId);
    if (!spec) return;

    let foodGain = spec.food;
    let waterGain = spec.water;

    if (spec.perishable) {
      const freshness = this.getItemFreshness(stack) ?? 1;
      if (freshness <= 0) {
        // Alimento podrido: penalización de comida y agua + náusea
        foodGain = -Math.max(4, Math.round(spec.food * 0.4));
        waterGain = -Math.max(4, Math.round(Math.abs(spec.water) * 0.6 + 6));
        try {
          player.addEffect("nausea", 120, { amplifier: 0, showParticles: false });
          player.sendMessage("§c[PELAGOS]§r ¡Alimento podrido! Perdiste hidratación y nutrientes.");
        } catch {
          // Ignorar
        }
      } else if (freshness < 0.5) {
        // Parcialmente degradado: rinde menos
        const factor = 0.5 + freshness;
        foodGain = Math.round(spec.food * factor);
        waterGain = Math.round(spec.water * factor);
      }
    }

    this.applyConsumableDelta(player, foodGain, waterGain);

    // Pez Vejiga crudo otorga +15 s de O2 instantáneo (Bloque 3 §3.1)
    if (spec.instantOxygenSeconds && spec.instantOxygenSeconds > 0) {
      this.oxygenGainCallback?.(player, spec.instantOxygenSeconds);
      try {
        player.playSound("bubble.pop", { volume: 0.65, pitch: 1.35 });
        player.sendMessage(`§b[PELAGOS]§r +${spec.instantOxygenSeconds} s de O2 recuperados.`);
      } catch {
        // Ignorar
      }
    }
  }

  private tickFreshness(): void {
    const nowTick = world.getAbsoluteTime();

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;
      const container = player.getComponent(EntityComponentTypes.Inventory)?.container;
      if (!container) continue;

      for (let slot = 0; slot < container.size; slot++) {
        const stack = container.getItem(slot);
        if (!stack) continue;

        const spec = CONSUMABLE_BY_ID.get(stack.typeId);
        if (!spec || !spec.perishable) continue;

        let bornTick = readBornTick(stack);
        let changed = false;

        if (typeof bornTick !== "number") {
          const decay = spec.decaySeconds ?? DEFAULT_DECAY_SECONDS;
          bornTick = nowTick - Math.round((1 - previousFreshness(stack)) * decay * 20);
          if (stack.maxAmount === 1) stack.setDynamicProperty(ITEM_BORN_TICK_PROP, bornTick);
          changed = true;
        }

        const ratio = computeItemFreshnessRatio(
          bornTick,
          nowTick,
          spec.decaySeconds ?? DEFAULT_DECAY_SECONDS
        );
        const pct = Math.ceil(ratio * 100);
        const desiredLore =
          pct <= 0
            ? "§cPodrido (0%)"
            : pct <= 35
              ? `§eFrescura: ${pct}%`
              : `§aFrescura: ${pct}%`;

        const currentLore = stack.getLore();
        if (changed || currentLore[0] !== desiredLore) {
          const other = currentLore.filter(line => !FOOD_LORE.test(line) && !line.startsWith(LOT_PREFIX));
          const lines = [desiredLore];
          if (stack.maxAmount > 1) lines.push(LOT_PREFIX + bornTick);
          if (lines.length + other.length > 20) continue;
          stack.setLore([...lines, ...other]);
          changed = true;
        }

        if (changed) {
          try {
            container.setItem(slot, stack);
          } catch {
            // Ignorar si cambió el inventario durante el ciclo
          }
        }
      }
    }
  }
}
