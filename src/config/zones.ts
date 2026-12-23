export type DepthZoneId = "zone_1_shallows" | "zone_2_twilight" | "lethal_abyss";

export interface DepthZoneConfig {
  readonly id: DepthZoneId;
  readonly displayName: string;
  readonly shortLabel: string;
  /** Altura Y máxima incluida en la zona. */
  readonly maxY: number;
  /** Altura Y mínima incluida en la zona. */
  readonly minY: number;
  /** Multiplicador sobre el consumo base de oxígeno sin protección suficiente. */
  readonly oxygenDrainMultiplier: number;
  /** Multiplicador de consumo de oxígeno cuando el jugador cumple el tier de presión. */
  readonly protectedOxygenDrainMultiplier: number;
  /** Nivel de presión (0 = segura, 1 = requiere Tanque Mk1, 99 = presión crítica). */
  readonly pressureTier: number;
  /** Daño aplicado por cada golpe de presión cuando el jugador no está protegido. */
  readonly unprotectedDamageAmount: number;
  /** Intervalo en segundos entre golpes de presión sin protección (0 = sin daño). */
  readonly damageIntervalSeconds: number;
  /** Indica si cruzar esta zona representa el muro de presión crítica (Y <= 24). */
  readonly isLethalLimit: boolean;
  /** Código de color de chat/HUD de Minecraft (ej. §b, §9, §4). */
  readonly hudColor: string;
  /** Identificador de niebla en RP/fogs/*.json para `player.fogSettings`. */
  readonly fogId: string;
}

export const SEA_LEVEL_Y = 62;
export const CRITICAL_PRESSURE_MAX_Y = 24;
/** Alias mantenido por compatibilidad con módulos previos. */
export const LETHAL_DEPTH_Y = CRITICAL_PRESSURE_MAX_Y;

export const DEPTH_ZONES: readonly DepthZoneConfig[] = [
  {
    id: "zone_1_shallows",
    displayName: "Zona 1 - Plataforma Fótica",
    shortLabel: "Zona 1",
    maxY: 62,
    minY: 42,
    oxygenDrainMultiplier: 1.0,
    protectedOxygenDrainMultiplier: 1.0,
    pressureTier: 0,
    unprotectedDamageAmount: 0,
    damageIntervalSeconds: 0,
    isLethalLimit: false,
    hudColor: "§b",
    fogId: "pelagos:fog_zone_1",
  },
  {
    id: "zone_2_twilight",
    displayName: "Zona 2 - Talud Crepuscular",
    shortLabel: "Zona 2",
    maxY: 41,
    minY: 25,
    oxygenDrainMultiplier: 1.6,
    protectedOxygenDrainMultiplier: 1.0,
    pressureTier: 1,
    unprotectedDamageAmount: 2,
    damageIntervalSeconds: 2,
    isLethalLimit: false,
    hudColor: "§9",
    fogId: "pelagos:fog_zone_2",
  },
  {
    id: "lethal_abyss",
    displayName: "Umbral Hadal (Presión Crítica)",
    shortLabel: "Presión Crítica",
    maxY: 24,
    minY: -64,
    oxygenDrainMultiplier: 3.0,
    protectedOxygenDrainMultiplier: 3.0,
    pressureTier: 99,
    unprotectedDamageAmount: 4,
    damageIntervalSeconds: 1,
    isLethalLimit: true,
    hudColor: "§4",
    fogId: "pelagos:fog_abyss",
  },
] as const;

export const DEPTH_ZONE_BY_ID: Readonly<Record<DepthZoneId, DepthZoneConfig>> = {
  zone_1_shallows: DEPTH_ZONES[0]!,
  zone_2_twilight: DEPTH_ZONES[1]!,
  lethal_abyss: DEPTH_ZONES[2]!,
};

/**
 * Devuelve la zona submarina correspondiente a una coordenada vertical Y.
 * Calibrado a océanos vanilla:
 *  - Y > 62: Superficie (`undefined`)
 *  - Y = 62..42: Zona 1 (Segura)
 *  - Y = 41..25: Zona 2 (Presión Tier 1)
 *  - Y <= 24: Presión Crítica
 */
export function getDepthZoneForY(y: number): DepthZoneConfig | undefined {
  const flooredY = Math.floor(y);
  if (flooredY > SEA_LEVEL_Y) {
    return undefined;
  }
  if (flooredY <= CRITICAL_PRESSURE_MAX_Y) {
    return DEPTH_ZONE_BY_ID.lethal_abyss;
  }
  return DEPTH_ZONES.find((zone) => flooredY <= zone.maxY && flooredY >= zone.minY);
}

/**
 * Convierte una coordenada Y en profundidad aproximada en metros bajo el nivel del mar (Y=62).
 */
export function getDepthMeters(y: number): number {
  return Math.max(0, SEA_LEVEL_Y - Math.floor(y));
}
