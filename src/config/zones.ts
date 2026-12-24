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

export const SEA_LEVEL_Y = 62;

export const DEPTH_ZONES: readonly DepthZoneConfig[] = [
  {
    id: "zone_1_shallows",
    displayName: "Zona 1 - Plataforma Fótica",
    shortLabel: "Zona 1",
    maxY: SEA_LEVEL_Y,
    minY: 42,
    oxygenDrainMultiplier: 1,
    hudColor: "§b",
    fogId: "pelagos:fog_zone_1",
  },
  {
    id: "zone_2_twilight",
    displayName: "Zona 2 - Talud Crepuscular",
    shortLabel: "Zona 2",
    maxY: 41,
    minY: 25,
    oxygenDrainMultiplier: 2,
    hudColor: "§9",
    fogId: "pelagos:fog_zone_2",
  },
  {
    id: "zone_3_abyss",
    displayName: "Zona 3 - Umbral Hadal",
    shortLabel: "Zona 3",
    maxY: 24,
    minY: Number.NEGATIVE_INFINITY,
    oxygenDrainMultiplier: 3,
    hudColor: "§d",
    fogId: "pelagos:fog_abyss",
  },
];

export function getDepthZoneForY(y: number): DepthZoneConfig | undefined {
  const blockY = Math.floor(y);
  return DEPTH_ZONES.find((zone) => blockY <= zone.maxY && blockY >= zone.minY);
}

export function getOxygenDrainMultiplier(y: number, hasRebreather: boolean): number {
  return hasRebreather ? 1 : (getDepthZoneForY(y)?.oxygenDrainMultiplier ?? 1);
}

export function getDepthMeters(y: number): number {
  return Math.max(0, SEA_LEVEL_Y - Math.floor(y));
}
