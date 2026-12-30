import { world } from "@minecraft/server";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { clamp } from "../core/mathUtils.js";

export type DepthZoneId = "zone_1_shallows" | "zone_2_twilight" | "zone_3_abyss";

export interface DepthZoneConfig {
  readonly id: DepthZoneId;
  readonly displayName: string;
  readonly shortLabel: string;
  readonly maxY: number;
  readonly minY: number;
  readonly oxygenDrainMultiplier: 1 | 2 | 3;
  readonly hudColor: string;
  readonly fogId: string;
}

export let SEA_LEVEL_Y = 62;
const SEA_PROP = "pelagos:sea_level_y";

// Conservar la referencia del cráter después de cambiar el punto de aparición.
export function configureSeaLevel(spawn: {x:number; y:number; z:number}): void {
  const saved = world.getDynamicProperty(SEA_PROP);
  const isCrater = spawn.y === 253 && Math.abs(spawn.x) <= 4 && Math.abs(spawn.z) <= 4;
  SEA_LEVEL_Y = saved === 250 || saved === 62 ? saved : isCrater ? 250 : 62;
  if (saved === undefined && isCrater) world.setDynamicProperty(SEA_PROP, SEA_LEVEL_Y);
}

/**
 * Escala vertical por defecto para océanos vanilla de Bedrock (Y=62..22 -> 0..200m).
 *  - Y=62 -> 0 m
 *  - Y=42 -> 100 m (umbral 1.5x..2.0x O2 y límite Zona 1 / Zona 2)
 *  - Y=22 -> 200 m (umbral 3.0x O2 y límite Solar 0 EPM / Zona 3)
 * Puede cambiarse en partida con `/pelagos:config` o sobrescribirse vía `PelagosBridge.setDepthResolver`.
 */
export const DEFAULT_DEPTH_METERS_PER_BLOCK = 5;
const DEPTH_SCALE_WORLD_PROP = "pelagos:depth_scale_v1";

export const DEPTH_ZONES: readonly DepthZoneConfig[] = [
  {
    id: "zone_1_shallows",
    displayName: "Zona 1 - Plataforma Fótica",
    shortLabel: "Zona 1",
    get maxY() { return SEA_LEVEL_Y; },
    get minY() { return SEA_LEVEL_Y - 20; },
    oxygenDrainMultiplier: 1,
    hudColor: "§b",
    fogId: "pelagos:fog_zone_1",
  },
  {
    id: "zone_2_twilight",
    displayName: "Zona 2 - Talud Crepuscular",
    shortLabel: "Zona 2",
    get maxY() { return SEA_LEVEL_Y - 21; },
    get minY() { return SEA_LEVEL_Y - 37; },
    oxygenDrainMultiplier: 2,
    hudColor: "§9",
    fogId: "pelagos:fog_zone_2",
  },
  {
    id: "zone_3_abyss",
    displayName: "Zona 3 - Umbral Hadal",
    shortLabel: "Zona 3",
    get maxY() { return SEA_LEVEL_Y - 38; },
    minY: Number.NEGATIVE_INFINITY,
    oxygenDrainMultiplier: 3,
    hudColor: "§d",
    fogId: "pelagos:fog_abyss",
  },
];

export function getDepthScale(): number {
  try {
    const saved = world.getDynamicProperty(DEPTH_SCALE_WORLD_PROP);
    if (typeof saved === "number" && Number.isFinite(saved) && saved >= 1 && saved <= 20) {
      return saved;
    }
  } catch {
    // En pruebas fuera de Bedrock o arranque temprano usar el valor por defecto
  }
  return DEFAULT_DEPTH_METERS_PER_BLOCK;
}

export function setDepthScale(metersPerBlock: number): number {
  const clamped = Math.round(clamp(metersPerBlock, 1, 20));
  try {
    world.setDynamicProperty(DEPTH_SCALE_WORLD_PROP, clamped);
  } catch {
    // Ignorar fuera de runtime
  }
  return clamped;
}

export function getDepthZoneForY(y: number): DepthZoneConfig | undefined {
  const blockY = Math.floor(y);
  return DEPTH_ZONES.find((zone) => blockY <= zone.maxY && blockY >= zone.minY);
}

/** Profundidad literal en bloques bajo el nivel del mar configurado. */
export function getDepthMeters(y: number): number {
  return Math.max(0, SEA_LEVEL_Y - Math.floor(y));
}

/**
 * Profundidad efectiva en metros Subnautica (0..100..200+ m).
 * Respeta primero cualquier resolver personalizado inyectado por Parte 1 vía `PelagosBridge`.
 */
export function getEffectiveDepthMeters(y: number, scaleOverride?: number): number {
  const bridgeResolver = PelagosBridge.getDepthResolver();
  if (bridgeResolver) {
    return Math.max(0, bridgeResolver(y));
  }
  const scale = scaleOverride ?? getDepthScale();
  return Math.max(0, (SEA_LEVEL_Y - y) * scale);
}

/**
 * Fórmula exacta Parte 2 §1.1 — Consumo de O2 escalado por profundidad (sin Respirador):
 *  - 0 - 99 m    : 1.0x
 *  - 100 - 199 m : 1.5x a 2.0x (escalado continuo con la profundidad)
 *  - >= 200 m    : 3.0x
 * Con Respirador (`hasRebreather === true`): anula por completo la penalización (1.0x).
 */
export function getOxygenDrainMultiplierForDepth(
  depthMeters: number,
  hasRebreather: boolean
): number {
  if (hasRebreather || depthMeters < 100) {
    return 1.0;
  }
  if (depthMeters < 200) {
    const t = clamp((depthMeters - 100) / 99, 0, 1);
    return Math.round((1.5 + 0.5 * t) * 100) / 100;
  }
  return 3.0;
}

export function getOxygenDrainMultiplier(y: number, hasRebreather: boolean): number {
  return getOxygenDrainMultiplierForDepth(getEffectiveDepthMeters(y), hasRebreather);
}
