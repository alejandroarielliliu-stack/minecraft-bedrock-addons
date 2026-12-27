export type GrowEnvironment = "indoor" | "outdoor";

export interface PlantCropSpec {
  readonly id: string;
  readonly itemId: string;
  readonly displayName: string;
  readonly environment: GrowEnvironment;
  /** Tiempo real de crecimiento en segundos. */
  readonly growthSeconds: number;
  readonly food: number;
  readonly water: number;
  readonly perishable: boolean;
  readonly bioreactorEnergy: number;
  /** Cantidad entregada al cosechar maduro (y semillas extra al cortar con cuchillo). */
  readonly harvestYield: number;
  readonly knifeSeedYield: number;
  /** Solo Coral Cerebro: número de burbujas de O2 emitidas por ciclo bajo el agua. */
  readonly oxygenBubblesPerCycle?: number;
}

/**
 * Las 17 Plantas Útiles y Cultivos de PELAGOS (Bloque 3 §3.2).
 */
export const PLANT_CROPS: readonly PlantCropSpec[] = [
  {
    id: "marblemelon",
    itemId: "pelagos:marblemelon",
    displayName: "Melón Marmoleado",
    environment: "indoor",
    growthSeconds: 13 * 60, // 13 min = 780 s
    food: 12,
    water: 14,
    perishable: true,
    bioreactorEnergy: 420,
    harvestYield: 1,
    knifeSeedYield: 4,
  },
  {
    id: "bulbo_tree",
    itemId: "pelagos:bulbo_tree",
    displayName: "Árbol Bulbo",
    environment: "indoor",
    growthSeconds: 26 * 60 + 40, // 26 min 40 s = 1600 s
    food: 8,
    water: 10,
    perishable: true,
    bioreactorEnergy: 420,
    harvestYield: 2,
    knifeSeedYield: 3,
  },
  {
    id: "chinese_potato",
    itemId: "pelagos:chinese_potato",
    displayName: "Patata China",
    environment: "indoor",
    growthSeconds: 10 * 60, // 10 min = 600 s
    food: 12,
    water: 3,
    perishable: true,
    bioreactorEnergy: 140,
    harvestYield: 2,
    knifeSeedYield: 2,
  },
  {
    id: "lantern_fruit",
    itemId: "pelagos:lantern_fruit",
    displayName: "Fruta Linterna",
    environment: "indoor",
    growthSeconds: 20 * 60, // 20 min = 1200 s
    food: 10,
    water: 3,
    perishable: true,
    bioreactorEnergy: 210,
    harvestYield: 4,
    knifeSeedYield: 2,
  },
  {
    id: "gel_sack",
    itemId: "pelagos:gel_sack",
    displayName: "Saco de Gel",
    environment: "outdoor",
    growthSeconds: 20 * 60, // 20 min
    food: 5,
    water: 4,
    perishable: false, // NO se pudre
    bioreactorEnergy: 245,
    harvestYield: 1,
    knifeSeedYield: 3,
  },
  {
    id: "acid_mushroom",
    itemId: "pelagos:acid_mushroom",
    displayName: "Hongo Ácido",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 0,
    water: 0,
    perishable: false,
    bioreactorEnergy: 210,
    harvestYield: 2,
    knifeSeedYield: 4,
  },
  {
    id: "deep_shroom",
    itemId: "pelagos:deep_shroom",
    displayName: "Hongo Profundo",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 0,
    water: 0,
    perishable: false,
    bioreactorEnergy: 210,
    harvestYield: 2,
    knifeSeedYield: 4,
  },
  {
    id: "blood_oil",
    itemId: "pelagos:blood_oil",
    displayName: "Aceite de Sangre",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 0,
    water: 0,
    perishable: false,
    bioreactorEnergy: 420,
    harvestYield: 2,
    knifeSeedYield: 2,
  },
  {
    id: "creepvine_sample",
    itemId: "pelagos:creepvine_sample",
    displayName: "Muestra de Alga",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 3,
    water: 1,
    perishable: true,
    bioreactorEnergy: 210,
    harvestYield: 2,
    knifeSeedYield: 2,
  },
  {
    id: "creepvine_seed_cluster",
    itemId: "pelagos:creepvine_seed_cluster",
    displayName: "Semilla de Alga",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 1,
    water: 3,
    perishable: false,
    bioreactorEnergy: 70,
    harvestYield: 2,
    knifeSeedYield: 2,
  },
  {
    id: "bulbo_sample",
    itemId: "pelagos:bulbo_sample",
    displayName: "Muestra de Bulbo",
    environment: "indoor",
    growthSeconds: 20 * 60,
    food: 3,
    water: 10,
    perishable: true,
    bioreactorEnergy: 420,
    harvestYield: 2,
    knifeSeedYield: 3,
  },
  {
    id: "table_coral_sample",
    itemId: "pelagos:table_coral_sample",
    displayName: "Coral Mesa",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 0,
    water: 0,
    perishable: false,
    bioreactorEnergy: 70,
    harvestYield: 2,
    knifeSeedYield: 2,
  },
  {
    id: "brain_coral_sample",
    itemId: "pelagos:brain_coral_sample",
    displayName: "Coral Cerebro",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 0,
    water: 0,
    perishable: false,
    bioreactorEnergy: 70,
    harvestYield: 1,
    knifeSeedYield: 2,
    oxygenBubblesPerCycle: 3,
  },
  {
    id: "sea_crown_seed",
    itemId: "pelagos:sea_crown_seed",
    displayName: "Corona Marina",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 0,
    water: 0,
    perishable: false,
    bioreactorEnergy: 70,
    harvestYield: 1,
    knifeSeedYield: 2,
  },
  {
    id: "ghost_weed_seed",
    itemId: "pelagos:ghost_weed_seed",
    displayName: "Hierba Fantasma",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 0,
    water: 0,
    perishable: false,
    bioreactorEnergy: 70,
    harvestYield: 1,
    knifeSeedYield: 2,
  },
  {
    id: "eye_stalk_seed",
    itemId: "pelagos:eye_stalk_seed",
    displayName: "Tallo Ojo",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 0,
    water: 0,
    perishable: false,
    bioreactorEnergy: 70,
    harvestYield: 1,
    knifeSeedYield: 2,
  },
  {
    id: "fungal_sample",
    itemId: "pelagos:fungal_sample",
    displayName: "Muestra Fúngica",
    environment: "outdoor",
    growthSeconds: 20 * 60,
    food: 0,
    water: 0,
    perishable: false,
    bioreactorEnergy: 70,
    harvestYield: 2,
    knifeSeedYield: 2,
  },
];

export const PLANT_BY_ITEM_ID: ReadonlyMap<string, PlantCropSpec> = new Map(
  PLANT_CROPS.map((p) => [p.itemId, p])
);

export const PLANT_BY_ID: ReadonlyMap<string, PlantCropSpec> = new Map(
  PLANT_CROPS.map((p) => [p.id, p])
);
