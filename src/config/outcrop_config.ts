export interface WeightedBagEntry {
  readonly itemId: string;
  readonly count: number;
}

export interface OutcropConfig {
  readonly bagKey: "limestone" | "sandstone" | "shale" | "reefback_barnacle";
  /** Definición exacta de la bolsa Shuffle-Bag (Parte 2 §3.1). */
  readonly weightedBag: readonly [WeightedBagEntry, ...WeightedBagEntry[]];
  /** Si usa sub-bolsas anidadas (Arenisca bolsa 8) para evitar rachas largas. */
  readonly nestedSubBag?: boolean;
  /** Lista plana de IDs posibles (mantenida por compatibilidad). */
  readonly pool: readonly [string, ...string[]];
  readonly rareItems: readonly string[];
  readonly breakSound: "dig.stone" | "dig.deepslate";
}

export const LARGE_DEPOSIT_KYANITE_BLOCK_ID = "pelagos:large_deposit_kyanite";
export const ION_CUBE_FABRICATOR_BLOCK_ID = "pelagos:ion_cube_fabricator";
export const REEFBACK_BARNACLE_BLOCK_ID = "pelagos:reefback_barnacle";

/**
 * Parte 2 §3.1 — Configuración exacta de Shuffle-Bag:
 *  - Caliza   (bolsa 2)         : 50% Titanio, 50% Cobre
 *  - Arenisca (bolsa 8 anidada) : 37.5% Plomo (3), 37.5% Plata (3), 25% Oro (2)
 *  - Esquisto (bolsa 200)       : 30% Oro (60), 38.5% Diamante (77), 31.5% Litio (63)
 *  - Percebes Reefback (bolsa 10): 90% Cobre (9), 10% Plata (1)
 */
export const OUTCROPS: ReadonlyMap<string, OutcropConfig> = new Map<string, OutcropConfig>([
  [
    "pelagos:limestone_outcrop",
    {
      bagKey: "limestone",
      weightedBag: [
        { itemId: "pelagos:titanium", count: 1 },
        { itemId: "minecraft:raw_copper", count: 1 },
      ],
      pool: ["pelagos:titanium", "minecraft:raw_copper"],
      rareItems: [],
      breakSound: "dig.stone",
    },
  ],
  [
    "pelagos:sandstone_outcrop",
    {
      bagKey: "sandstone",
      nestedSubBag: true,
      weightedBag: [
        { itemId: "pelagos:lead", count: 3 },
        { itemId: "pelagos:silver", count: 3 },
        { itemId: "minecraft:raw_gold", count: 2 },
      ],
      pool: ["pelagos:lead", "pelagos:silver", "minecraft:raw_gold"],
      rareItems: ["minecraft:raw_gold"],
      breakSound: "dig.stone",
    },
  ],
  [
    "pelagos:shale_outcrop",
    {
      bagKey: "shale",
      weightedBag: [
        { itemId: "minecraft:raw_gold", count: 60 },
        { itemId: "minecraft:diamond", count: 77 },
        { itemId: "pelagos:lithium", count: 63 },
      ],
      pool: ["minecraft:raw_gold", "minecraft:diamond", "pelagos:lithium"],
      rareItems: ["minecraft:diamond", "pelagos:lithium"],
      breakSound: "dig.deepslate",
    },
  ],
  [
    REEFBACK_BARNACLE_BLOCK_ID,
    {
      bagKey: "reefback_barnacle",
      weightedBag: [
        { itemId: "minecraft:raw_copper", count: 9 },
        { itemId: "pelagos:silver", count: 1 },
      ],
      pool: ["minecraft:raw_copper", "pelagos:silver"],
      rareItems: ["pelagos:silver"],
      breakSound: "dig.stone",
    },
  ],
]);
