import { ACU_EGGS } from "./acuEggs.js";
import { PLANT_CROPS } from "./agriculture.js";

export interface ConsumableStats {
  readonly itemId: string;
  readonly displayName: string;
  readonly food: number;
  readonly water: number;
  /** Cocinados y plantas caducas se pudren con el tiempo; curados con Sal y peces vivos nunca se pudren. */
  readonly perishable: boolean;
  /** Duración en segundos hasta llegar a 0% frescura (por defecto 1200 s = 20 min). */
  readonly decaySeconds?: number;
  /** Valor energético en el Biorreactor (E). */
  readonly bioreactorEnergy: number;
  /** O2 instantáneo otorgado al consumir (ej. Bladderfish crudo +15 O2). */
  readonly instantOxygenSeconds?: number;
}

export interface EdibleFishSpec {
  readonly slug: string;
  readonly displayName: string;
  readonly rawFood: number;
  readonly rawWater: number;
  readonly cookedFood: number;
  readonly cookedWater: number;
  readonly curedFood: number;
  readonly curedWater: number;
  readonly bioreactorEnergy: number;
  readonly rawInstantOxygen?: number;
}

export const DEFAULT_DECAY_SECONDS = 1200; // 20 minutos (1 día completo)

/**
 * Tabla exacta de los 14 Peces Comestibles (Bloque 3 §3.1):
 * Cada pez genera 3 variantes:
 *  - `pelagos:live_<slug>`   (Crudo/Vivo: NUNCA se pudre)
 *  - `pelagos:cooked_<slug>` (Cocinado: se pudre con el tiempo)
 *  - `pelagos:cured_<slug>`  (Curado con Sal: NUNCA se pudre, siempre -2 Agua)
 */
export const EDIBLE_FISH_SPECS: readonly EdibleFishSpec[] = [
  {
    slug: "reginald",
    displayName: "Reginald",
    rawFood: 25,
    rawWater: -10,
    cookedFood: 44,
    cookedWater: 4,
    curedFood: 44,
    curedWater: -2,
    bioreactorEnergy: 490,
  },
  {
    slug: "peeper",
    displayName: "Peeper",
    rawFood: 20,
    rawWater: -15,
    cookedFood: 32,
    cookedWater: 5,
    curedFood: 32,
    curedWater: -2,
    bioreactorEnergy: 420,
  },
  {
    slug: "oculus",
    displayName: "Oculus",
    rawFood: 11,
    rawWater: -7,
    cookedFood: 30,
    cookedWater: 2,
    curedFood: 30,
    curedWater: -2,
    bioreactorEnergy: 630,
  },
  {
    slug: "hoverfish",
    displayName: "Hoverfish",
    rawFood: 13,
    rawWater: -9,
    cookedFood: 23,
    cookedWater: 3,
    curedFood: 23,
    curedWater: -2,
    bioreactorEnergy: 350,
  },
  {
    slug: "spadefish",
    displayName: "Spadefish",
    rawFood: 13,
    rawWater: -6,
    cookedFood: 23,
    cookedWater: 3,
    curedFood: 23,
    curedWater: -2,
    bioreactorEnergy: 420,
  },
  {
    slug: "hoopfish",
    displayName: "Hoopfish",
    rawFood: 12,
    rawWater: -6,
    cookedFood: 23,
    cookedWater: 3,
    curedFood: 23,
    curedWater: -2,
    bioreactorEnergy: 280,
  },
  {
    slug: "spinefish",
    displayName: "Spinefish",
    rawFood: 7,
    rawWater: -1,
    cookedFood: 23,
    cookedWater: 3,
    curedFood: 23,
    curedWater: -2,
    bioreactorEnergy: 280,
  },
  {
    slug: "boomerang",
    displayName: "Boomerang",
    rawFood: 12,
    rawWater: -8,
    cookedFood: 21,
    cookedWater: 3,
    curedFood: 21,
    curedWater: -2,
    bioreactorEnergy: 280,
  },
  {
    slug: "holefish",
    displayName: "Holefish",
    rawFood: 8,
    rawWater: -5,
    cookedFood: 21,
    cookedWater: 3,
    curedFood: 21,
    curedWater: -2,
    bioreactorEnergy: 280,
  },
  {
    slug: "magmarang",
    displayName: "Magmarang",
    rawFood: 12,
    rawWater: -3,
    cookedFood: 20,
    cookedWater: 3,
    curedFood: 21,
    curedWater: -2,
    bioreactorEnergy: 280,
  },
  {
    slug: "eyeye",
    displayName: "Eyeye",
    rawFood: 10,
    rawWater: 0,
    cookedFood: 18,
    cookedWater: 10,
    curedFood: 18,
    curedWater: -2,
    bioreactorEnergy: 420,
  },
  {
    slug: "red_eyeye",
    displayName: "Red Eyeye",
    rawFood: 10,
    rawWater: 0,
    cookedFood: 18,
    cookedWater: 9,
    curedFood: 18,
    curedWater: -2,
    bioreactorEnergy: 420,
  },
  {
    slug: "bladderfish",
    displayName: "Pez Vejiga",
    rawFood: 9,
    rawWater: -4,
    cookedFood: 16,
    cookedWater: 4,
    curedFood: 16,
    curedWater: -2,
    bioreactorEnergy: 210,
    rawInstantOxygen: 15, // +15 O2 instantáneo al comerlo crudo
  },
  {
    slug: "garryfish",
    displayName: "Garryfish",
    rawFood: 4,
    rawWater: -3,
    cookedFood: 13,
    cookedWater: 5,
    curedFood: 13,
    curedWater: -2,
    bioreactorEnergy: 420,
  },
];

const FISH_CONSUMABLES: ConsumableStats[] = EDIBLE_FISH_SPECS.flatMap((f) => [
  {
    itemId: `pelagos:live_${f.slug}`,
    displayName: `${f.displayName} Crudo`,
    food: f.rawFood,
    water: f.rawWater,
    perishable: false,
    bioreactorEnergy: f.bioreactorEnergy,
    instantOxygenSeconds: f.rawInstantOxygen,
  },
  {
    itemId: `pelagos:cooked_${f.slug}`,
    displayName: `${f.displayName} Cocinado`,
    food: f.cookedFood,
    water: f.cookedWater,
    perishable: true,
    decaySeconds: DEFAULT_DECAY_SECONDS,
    bioreactorEnergy: Math.round(f.bioreactorEnergy * 0.6),
  },
  {
    itemId: `pelagos:cured_${f.slug}`,
    displayName: `${f.displayName} Curado`,
    food: f.curedFood,
    water: f.curedWater,
    perishable: false,
    bioreactorEnergy: Math.round(f.bioreactorEnergy * 0.6),
  },
]);

const PLANT_CONSUMABLES: ConsumableStats[] = PLANT_CROPS.filter(
  (p) => p.food !== 0 || p.water !== 0
).map((p) => ({
  itemId: p.itemId,
  displayName: p.displayName,
  food: p.food,
  water: p.water,
  perishable: p.perishable,
  decaySeconds: p.perishable ? 900 : undefined,
  bioreactorEnergy: p.bioreactorEnergy,
}));

export const CONSUMABLES: readonly ConsumableStats[] = [
  ...FISH_CONSUMABLES,

  // Variante especial Peeper Enzima 42 (estela brillante, no se pudre)
  {
    itemId: "pelagos:enzyme_peeper",
    displayName: "Peeper Enzima 42",
    food: 20,
    water: 5,
    perishable: false,
    bioreactorEnergy: 420,
  },

  ...PLANT_CONSUMABLES,

  // ── Suministros, Bebidas y Mobiliario (NUNCA se pudren) ─────────────────────
  {
    itemId: "pelagos:nutrient_block",
    displayName: "Bloque de Nutrientes",
    food: 75,
    water: 0,
    perishable: false,
    bioreactorEnergy: 0,
  },
  {
    itemId: "pelagos:filtered_water",
    displayName: "Agua Filtrada",
    food: 0,
    water: 20,
    perishable: false,
    bioreactorEnergy: 0,
  },
  {
    itemId: "pelagos:disinfected_water",
    displayName: "Agua Desinfectada",
    food: 0,
    water: 30,
    perishable: false,
    bioreactorEnergy: 0,
  },
  {
    itemId: "pelagos:large_filtered_water",
    displayName: "Agua Filtrada Grande",
    food: 0,
    water: 50,
    perishable: false,
    bioreactorEnergy: 0,
  },
  {
    itemId: "pelagos:reclaimed_water",
    displayName: "Agua Recuperada (Stillsuit)",
    food: -2,
    water: 20,
    perishable: false,
    bioreactorEnergy: 0,
  },
  {
    itemId: "pelagos:coffee",
    displayName: "Café Americano",
    food: 0,
    water: 4,
    perishable: false,
    bioreactorEnergy: 0,
  },
  {
    itemId: "pelagos:snacks",
    displayName: "Snacks Salados",
    food: 3,
    water: -2,
    perishable: false,
    bioreactorEnergy: 0,
  },

  // ── Compatibilidad con consumibles vanilla frecuentes ───────────────────────
  {
    itemId: "minecraft:cooked_cod",
    displayName: "Bacalao Cocinado",
    food: 22,
    water: 2,
    perishable: true,
    decaySeconds: DEFAULT_DECAY_SECONDS,
    bioreactorEnergy: 200,
  },
  {
    itemId: "minecraft:cooked_salmon",
    displayName: "Salmón Cocinado",
    food: 26,
    water: 3,
    perishable: true,
    decaySeconds: DEFAULT_DECAY_SECONDS,
    bioreactorEnergy: 240,
  },
  {
    itemId: "minecraft:dried_kelp",
    displayName: "Alga Seca",
    food: 6,
    water: -1,
    perishable: false,
    bioreactorEnergy: 120,
  },
  {
    itemId: "minecraft:bread",
    displayName: "Pan",
    food: 24,
    water: -2,
    perishable: false,
    bioreactorEnergy: 180,
  },
  {
    itemId: "minecraft:cooked_beef",
    displayName: "Filete",
    food: 35,
    water: 0,
    perishable: true,
    decaySeconds: DEFAULT_DECAY_SECONDS,
    bioreactorEnergy: 260,
  },
  {
    itemId: "minecraft:apple",
    displayName: "Manzana",
    food: 12,
    water: 8,
    perishable: true,
    decaySeconds: DEFAULT_DECAY_SECONDS,
    bioreactorEnergy: 180,
  },
  {
    itemId: "minecraft:melon_slice",
    displayName: "Rodaja de Sandía",
    food: 8,
    water: 12,
    perishable: true,
    decaySeconds: 900,
    bioreactorEnergy: 160,
  },
  {
    itemId: "minecraft:potion",
    displayName: "Frasco de Agua",
    food: 0,
    water: 18,
    perishable: false,
    bioreactorEnergy: 0,
  },
];

export const CONSUMABLE_BY_ID: ReadonlyMap<string, ConsumableStats> = new Map(
  CONSUMABLES.map((item) => [item.itemId, item])
);

export const FISH_BY_SLUG: ReadonlyMap<string, EdibleFishSpec> = new Map(
  EDIBLE_FISH_SPECS.map((f) => [f.slug, f])
);

/** Combustibles orgánicos adicionales aceptados por el Biorreactor (plantas no comestibles + 16 huevos ACU + vanilla). */
export const EXTRA_BIOREACTOR_FUELS: ReadonlyMap<string, number> = new Map<string, number>([
  ["pelagos:creature_egg", 210],
  ...PLANT_CROPS.map((p): [string, number] => [p.itemId, p.bioreactorEnergy]),
  ...ACU_EGGS.map((e): [string, number] => [e.itemId, e.bioreactorEnergy]),
  ["minecraft:kelp", 140],
  ["minecraft:seagrass", 90],
  ["minecraft:cod", 280],
  ["minecraft:salmon", 320],
  ["minecraft:tropical_fish", 240],
  ["minecraft:pufferfish", 260],
  ["minecraft:potato", 180],
  ["minecraft:carrot", 160],
  ["minecraft:sweet_berries", 140],
  ["minecraft:glow_berries", 200],
  ["minecraft:wheat_seeds", 70],
]);

export function getBioreactorEnergyForItem(itemId: string): number {
  const fromConsumable = CONSUMABLE_BY_ID.get(itemId)?.bioreactorEnergy;
  if (fromConsumable !== undefined && fromConsumable > 0) {
    return fromConsumable;
  }
  return EXTRA_BIOREACTOR_FUELS.get(itemId) ?? 0;
}

/** Peces válidos para alimentar a un Stalker y volverlo dócil temporalmente (§2.2). */
export const STALKER_FEED_FISH_IDS: ReadonlySet<string> = new Set<string>([
  ...EDIBLE_FISH_SPECS.map((f) => `pelagos:live_${f.slug}`),
  "pelagos:enzyme_peeper",
  "minecraft:cod",
  "minecraft:salmon",
  "minecraft:tropical_fish",
]);
