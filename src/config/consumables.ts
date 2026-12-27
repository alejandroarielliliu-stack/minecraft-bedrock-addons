export interface ConsumableStats {
  readonly itemId: string;
  readonly displayName: string;
  readonly food: number;
  readonly water: number;
  /** Cocinados y plantas se pudren con el tiempo; curados con Sal y peces vivos nunca se pudren. */
  readonly perishable: boolean;
  /** Duración en segundos hasta llegar a 0% frescura (por defecto 1200 s = 20 min). */
  readonly decaySeconds?: number;
  /** Valor energético en el Biorreactor (E). */
  readonly bioreactorEnergy: number;
}

export const DEFAULT_DECAY_SECONDS = 1200; // 20 minutos (1 día completo)

export const CONSUMABLES: readonly ConsumableStats[] = [
  // ── Peces vivos (NO se pudren) ──────────────────────────────────────────────
  {
    itemId: "pelagos:live_peeper",
    displayName: "Peeper Vivo",
    food: 10,
    water: 0,
    perishable: false,
    bioreactorEnergy: 420,
  },
  {
    itemId: "pelagos:live_bladderfish",
    displayName: "Pez Vejiga Vivo",
    food: 6,
    water: 0,
    perishable: false,
    bioreactorEnergy: 210,
  },
  {
    itemId: "pelagos:live_boomerang",
    displayName: "Boomerang Vivo",
    food: 8,
    water: 0,
    perishable: false,
    bioreactorEnergy: 280,
  },

  // ── Peces cocinados (SE PUDREN con el tiempo) ───────────────────────────────
  {
    itemId: "pelagos:cooked_peeper",
    displayName: "Peeper Cocinado",
    food: 32,
    water: 5,
    perishable: true,
    decaySeconds: DEFAULT_DECAY_SECONDS,
    bioreactorEnergy: 250,
  },
  {
    itemId: "pelagos:cooked_bladderfish",
    displayName: "Pez Vejiga Cocinado",
    food: 18,
    water: 4,
    perishable: true,
    decaySeconds: DEFAULT_DECAY_SECONDS,
    bioreactorEnergy: 150,
  },
  {
    itemId: "pelagos:cooked_boomerang",
    displayName: "Boomerang Cocinado",
    food: 23,
    water: 3,
    perishable: true,
    decaySeconds: DEFAULT_DECAY_SECONDS,
    bioreactorEnergy: 180,
  },

  // ── Peces curados con Sal (NUNCA se pudren) ─────────────────────────────────
  {
    itemId: "pelagos:cured_peeper",
    displayName: "Peeper Curado",
    food: 32,
    water: -2,
    perishable: false,
    bioreactorEnergy: 250,
  },
  {
    itemId: "pelagos:cured_bladderfish",
    displayName: "Pez Vejiga Curado",
    food: 18,
    water: -2,
    perishable: false,
    bioreactorEnergy: 150,
  },
  {
    itemId: "pelagos:cured_boomerang",
    displayName: "Boomerang Curado",
    food: 23,
    water: -2,
    perishable: false,
    bioreactorEnergy: 180,
  },

  // ── Plantas recolectables (SE PUDREN con el tiempo) ─────────────────────────
  {
    itemId: "pelagos:marblemelon",
    displayName: "Melón Marmolado",
    food: 12,
    water: 14,
    perishable: true,
    decaySeconds: 900,
    bioreactorEnergy: 420,
  },
  {
    itemId: "pelagos:bulbo_sample",
    displayName: "Muestra de Árbol Bulbo",
    food: 8,
    water: 10,
    perishable: true,
    decaySeconds: 900,
    bioreactorEnergy: 420,
  },
  {
    itemId: "pelagos:lantern_fruit",
    displayName: "Fruta Linterna",
    food: 10,
    water: 3,
    perishable: true,
    decaySeconds: 1000,
    bioreactorEnergy: 210,
  },

  // ── Suministros y Agua (NUNCA se pudren) ────────────────────────────────────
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

/** Combustibles orgánicos adicionales aceptados por el Biorreactor (4x4). */
export const EXTRA_BIOREACTOR_FUELS: ReadonlyMap<string, number> = new Map<string, number>([
  ["pelagos:creature_egg", 450],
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
  "pelagos:live_peeper",
  "pelagos:live_bladderfish",
  "pelagos:live_boomerang",
  "minecraft:cod",
  "minecraft:salmon",
  "minecraft:tropical_fish",
]);
