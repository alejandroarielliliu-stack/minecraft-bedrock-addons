import type { DepthZoneId } from "./zones.js";

export const CORALLITE_TITANIUM_ITEM_ID = "pelagos:corallite_titanium";
export const THERMAL_CRYSTAL_ITEM_ID = "pelagos:thermal_crystal";
export const MARINE_KNIFE_ITEM_ID = "pelagos:marine_knife";

export const MARINE_NODULE_BLOCK_ID = "pelagos:marine_nodule";
export const THERMAL_CRYSTAL_NODE_BLOCK_ID = "pelagos:thermal_crystal_node";

export interface OceanNodeConfig {
  readonly blockId: string;
  readonly displayName: string;
  readonly dropItemId: string;
  readonly zoneId: DepthZoneId;
  /** Rango vertical Y de generación sobre el lecho marino. */
  readonly minY: number;
  readonly maxY: number;
  /** Máximo de nodos generados por chunk 16x16 oceánico. */
  readonly maxPerChunk: number;
  readonly breakSound: string;
  readonly breakPitch: number;
  readonly particleId: string;
}

export const OCEAN_NODES: readonly OceanNodeConfig[] = [
  {
    blockId: MARINE_NODULE_BLOCK_ID,
    displayName: "Nódulo Marino",
    dropItemId: CORALLITE_TITANIUM_ITEM_ID,
    zoneId: "zone_1_shallows",
    minY: 42,
    maxY: 59,
    maxPerChunk: 4,
    breakSound: "dig.copper",
    breakPitch: 1.05,
    particleId: "minecraft:water_splash_particle",
  },
  {
    blockId: THERMAL_CRYSTAL_NODE_BLOCK_ID,
    displayName: "Veta de Cristal Termal",
    dropItemId: THERMAL_CRYSTAL_ITEM_ID,
    zoneId: "zone_2_twilight",
    minY: 25,
    maxY: 41,
    maxPerChunk: 3,
    breakSound: "random.orb",
    breakPitch: 1.35,
    particleId: "minecraft:endrod",
  },
] as const;

export const OCEAN_NODE_BY_BLOCK_ID: ReadonlyMap<string, OceanNodeConfig> = new Map(
  OCEAN_NODES.map((node) => [node.blockId, node])
);
