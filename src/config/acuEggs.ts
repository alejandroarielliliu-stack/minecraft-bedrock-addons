import { DAY_CYCLE_SECONDS } from "./worldConstants.js";

export interface AcuEggSpec {
  readonly itemId: string;
  readonly species: string;
  readonly displayName: string;
  /** Días de 20 min reales para eclosionar (1, 2 o 3). */
  readonly hatchDays: 1 | 2 | 3;
  readonly hatchSeconds: number;
  /** Tiempo adicional de crecimiento a adulto si aplica (ej. Crabsnake 1.5 días). */
  readonly growthDays?: number;
  /** Energía entregada en Biorreactor (E). */
  readonly bioreactorEnergy: number;
  /** Ítem opcional al recoger individuo pequeño; si es fauna mayor se conserva como espécimen ACU. */
  readonly harvestItemId?: string;
}

/**
 * Los 16 Huevos para ACU (Bloque 3 §3.3) — 1 día = 20 min reales (1200 s).
 */
export const ACU_EGGS: readonly AcuEggSpec[] = [
  // ── 1 día (20 min = 1200 s) ────────────────────────────────────────────────
  {
    itemId: "pelagos:egg_crashfish",
    species: "crashfish",
    displayName: "Huevo de Crashfish",
    hatchDays: 1,
    hatchSeconds: 1 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 189,
  },
  {
    itemId: "pelagos:egg_cuddlefish",
    species: "cuddlefish",
    displayName: "Huevo de Cuddlefish",
    hatchDays: 1,
    hatchSeconds: 1 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 210,
  },
  {
    itemId: "pelagos:egg_mesmer",
    species: "mesmer",
    displayName: "Huevo de Mesmer",
    hatchDays: 1,
    hatchSeconds: 1 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 175,
  },
  {
    itemId: "pelagos:egg_rabbit_ray",
    species: "rabbit_ray",
    displayName: "Huevo de Rabbit Ray",
    hatchDays: 1,
    hatchSeconds: 1 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 140,
  },
  {
    itemId: "pelagos:egg_shuttlebug",
    species: "shuttlebug",
    displayName: "Huevo de Shuttlebug",
    hatchDays: 1,
    hatchSeconds: 1 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 140,
  },
  {
    itemId: "pelagos:egg_spadefish",
    species: "spadefish",
    displayName: "Huevo de Spadefish",
    hatchDays: 1,
    hatchSeconds: 1 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 140,
    harvestItemId: "pelagos:live_spadefish",
  },

  // ── 2 días (40 min = 2400 s) ───────────────────────────────────────────────
  {
    itemId: "pelagos:egg_ampeel",
    species: "ampeel",
    displayName: "Huevo de Ampeel",
    hatchDays: 2,
    hatchSeconds: 2 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 259,
  },
  {
    itemId: "pelagos:egg_boneshark",
    species: "boneshark",
    displayName: "Huevo de Boneshark",
    hatchDays: 2,
    hatchSeconds: 2 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 210,
  },
  {
    itemId: "pelagos:egg_crabsnake",
    species: "crabsnake",
    displayName: "Huevo de Crabsnake",
    hatchDays: 2,
    hatchSeconds: 2 * DAY_CYCLE_SECONDS,
    growthDays: 1.5,
    bioreactorEnergy: 231,
  },
  {
    itemId: "pelagos:egg_crabsquid",
    species: "crabsquid",
    displayName: "Huevo de Crabsquid",
    hatchDays: 2,
    hatchSeconds: 2 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 259,
  },
  {
    itemId: "pelagos:egg_gasopod",
    species: "gasopod",
    displayName: "Huevo de Gasopod",
    hatchDays: 2,
    hatchSeconds: 2 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 231,
  },
  {
    itemId: "pelagos:egg_jellyray",
    species: "jellyray",
    displayName: "Huevo de Jellyray",
    hatchDays: 2,
    hatchSeconds: 2 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 119,
  },
  {
    itemId: "pelagos:egg_stalker",
    species: "stalker",
    displayName: "Huevo de Stalker",
    hatchDays: 2,
    hatchSeconds: 2 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 105,
  },
  {
    itemId: "pelagos:egg_lava_lizard",
    species: "lava_lizard",
    displayName: "Huevo de Lava Lizard",
    hatchDays: 2,
    hatchSeconds: 2 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 189,
  },
  {
    itemId: "pelagos:egg_sand_shark",
    species: "sand_shark",
    displayName: "Huevo de Sand Shark",
    hatchDays: 2,
    hatchSeconds: 2 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 210,
  },

  // ── 3 días (60 min = 3600 s) ───────────────────────────────────────────────
  {
    itemId: "pelagos:egg_reefback",
    species: "reefback",
    displayName: "Huevo de Reefback",
    hatchDays: 3,
    hatchSeconds: 3 * DAY_CYCLE_SECONDS,
    bioreactorEnergy: 280,
  },
];

export const ACU_EGG_BY_ITEM_ID: ReadonlyMap<string, AcuEggSpec> = new Map(
  ACU_EGGS.map((e) => [e.itemId, e])
);

export const ACU_EGG_BY_SPECIES: ReadonlyMap<string, AcuEggSpec> = new Map(
  ACU_EGGS.map((e) => [e.species, e])
);
