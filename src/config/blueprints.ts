export interface BlueprintConfig {
  readonly id: string;
  readonly displayName: string;
  readonly requiredFragments: number;
  readonly category: "vehicles" | "base" | "power" | "tools" | "endgame";
  /** Bloques o entidades que otorgan progreso al escanearse con `pelagos:scanner`. */
  readonly scanTargets: readonly string[];
}

export const BLUEPRINTS: readonly BlueprintConfig[] = [
  {
    id: "sea_propulsor",
    displayName: "Seaglide / Impulsor Manual",
    requiredFragments: 2,
    category: "tools",
    scanTargets: ["pelagos:fragment_sea_propulsor"],
  },
  {
    id: "grav_trap",
    displayName: "Trampa Gravitatoria",
    requiredFragments: 2,
    category: "tools",
    scanTargets: ["pelagos:fragment_grav_trap"],
  },
  {
    id: "bioreactor",
    displayName: "Biorreactor",
    requiredFragments: 3,
    category: "power",
    scanTargets: ["pelagos:fragment_bioreactor", "pelagos:bioreactor"],
  },
  {
    id: "thermal_plant",
    displayName: "Planta Térmica",
    requiredFragments: 2,
    category: "power",
    scanTargets: ["pelagos:fragment_thermal_plant", "pelagos:thermal_plant"],
  },
  {
    id: "nuclear_reactor",
    displayName: "Reactor Nuclear",
    requiredFragments: 3,
    category: "power",
    scanTargets: ["pelagos:fragment_nuclear_reactor", "pelagos:nuclear_reactor"],
  },
  {
    id: "water_filtration",
    displayName: "Filtradora de Agua",
    requiredFragments: 2,
    category: "base",
    scanTargets: ["pelagos:fragment_water_filtration", "pelagos:water_filtration_machine"],
  },
  {
    id: "acu",
    displayName: "Unidad de Contención Alienígena",
    requiredFragments: 2,
    category: "base",
    scanTargets: ["pelagos:fragment_acu", "pelagos:acu_core"],
  },
  {
    id: "seamoth",
    displayName: "Seamoth",
    requiredFragments: 3,
    category: "vehicles",
    scanTargets: ["pelagos:fragment_seamoth"],
  },
  {
    id: "prawn_suit",
    displayName: "Traje P.R.A.W.N.",
    requiredFragments: 4,
    category: "vehicles",
    scanTargets: ["pelagos:fragment_prawn"],
  },
  {
    id: "cyclops",
    displayName: "Submarino Cyclops",
    requiredFragments: 3,
    category: "vehicles",
    scanTargets: ["pelagos:fragment_cyclops"],
  },
  {
    id: "neptune_rocket",
    displayName: "Cohete Neptuno",
    requiredFragments: 1,
    category: "endgame",
    scanTargets: ["pelagos:neptune_platform"],
  },
];

export const BLUEPRINT_BY_ID: ReadonlyMap<string, BlueprintConfig> = new Map(
  BLUEPRINTS.map((bp) => [bp.id, bp])
);

export const BLUEPRINT_BY_SCAN_TARGET: ReadonlyMap<string, BlueprintConfig> = new Map(
  BLUEPRINTS.flatMap((bp) => bp.scanTargets.map((target) => [target, bp] as const))
);
