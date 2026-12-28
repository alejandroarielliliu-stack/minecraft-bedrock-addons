export type RecipeStation = "fabricator" | "modification_station" | "habitat_builder";

export type RecipeCategory =
  | "materials"
  | "electronics"
  | "tools"
  | "equipment"
  | "stations"
  | "food_water";

export interface RecipeIngredient {
  readonly itemId: string;
  readonly count: number;
  readonly label: string;
}

export interface RecipeOutput {
  readonly itemId: string;
  readonly count: number;
}

export interface PelagosRecipeSpec {
  readonly id: string;
  readonly displayName: string;
  readonly station: RecipeStation;
  readonly category: RecipeCategory;
  readonly ingredients: readonly RecipeIngredient[];
  readonly output: RecipeOutput;
  /** Resultados adicionales (ej. Traje de Radiación entrega 3 piezas). */
  readonly extraOutputs?: readonly RecipeOutput[];
}

/**
 * Árbol completo de recetas (Bloque 3 §5) para:
 *  - Fabricador (`pelagos:fabricator`)
 *  - Estación de Modificaciones (`pelagos:modification_station`, marcado `[Mod]`)
 *  - Estaciones, Generadores y Muebles
 *  - PDA -> Pestaña "Recetas Fijadas" (hasta 4 recetas con seguimiento en vivo)
 *
 * (Excluye recetas de vehículos y sus mejoras, reservadas para Parte 1.)
 */
export const PELAGOS_RECIPES: readonly PelagosRecipeSpec[] = [
  // ── Materiales y Electrónica ───────────────────────────────────────────────
  {
    id: "titanium_from_salvage",
    displayName: "Titanio (×4)",
    station: "fabricator",
    category: "materials",
    ingredients: [{ itemId: "pelagos:metal_salvage", count: 1, label: "Chatarra Metálica" }],
    output: { itemId: "pelagos:titanium", count: 4 },
  },
  {
    id: "titanium_ingot",
    displayName: "Lingote de Titanio",
    station: "fabricator",
    category: "materials",
    ingredients: [{ itemId: "pelagos:titanium", count: 10, label: "Titanio" }],
    output: { itemId: "pelagos:titanium_ingot", count: 1 },
  },
  {
    id: "plasteel_ingot",
    displayName: "Lingote de Plastiacero",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "pelagos:titanium_ingot", count: 1, label: "Lingote Titanio" },
      { itemId: "pelagos:lithium", count: 2, label: "Litio" },
    ],
    output: { itemId: "pelagos:plasteel_ingot", count: 1 },
  },
  {
    id: "glass_from_quartz",
    displayName: "Vidrio",
    station: "fabricator",
    category: "materials",
    ingredients: [{ itemId: "minecraft:quartz", count: 2, label: "Cuarzo" }],
    output: { itemId: "minecraft:glass", count: 1 },
  },
  {
    id: "enameled_glass",
    displayName: "Vidrio Esmaltado",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "minecraft:glass", count: 1, label: "Vidrio" },
      { itemId: "pelagos:stalker_tooth", count: 1, label: "Diente Stalker" },
    ],
    output: { itemId: "pelagos:enameled_glass", count: 1 },
  },
  {
    id: "silicone_rubber",
    displayName: "Goma Silicona (×2)",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "pelagos:creepvine_seed_cluster", count: 1, label: "Racimo Sem. Alga" },
    ],
    output: { itemId: "pelagos:silicone_rubber", count: 2 },
  },
  {
    id: "lubricant",
    displayName: "Lubricante",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "pelagos:creepvine_seed_cluster", count: 1, label: "Racimo Sem. Alga" },
    ],
    output: { itemId: "pelagos:lubricant", count: 1 },
  },
  {
    id: "fiber_mesh",
    displayName: "Malla de Fibra",
    station: "fabricator",
    category: "materials",
    ingredients: [{ itemId: "pelagos:creepvine_sample", count: 2, label: "Muestra de Alga" }],
    output: { itemId: "pelagos:fiber_mesh", count: 1 },
  },
  {
    id: "aerogel",
    displayName: "Aerogel",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "pelagos:gel_sack", count: 1, label: "Saco de Gel" },
      { itemId: "pelagos:ruby", count: 1, label: "Rubí" },
    ],
    output: { itemId: "pelagos:aerogel", count: 1 },
  },
  {
    id: "bleach",
    displayName: "Lejía",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "pelagos:salt_deposit", count: 1, label: "Sal" },
      { itemId: "pelagos:coral_tube_sample", count: 1, label: "Coral Tubo" },
    ],
    output: { itemId: "pelagos:bleach", count: 1 },
  },
  {
    id: "benzene",
    displayName: "Benceno",
    station: "fabricator",
    category: "materials",
    ingredients: [{ itemId: "pelagos:blood_oil", count: 3, label: "Aceite de Sangre" }],
    output: { itemId: "pelagos:benzene", count: 1 },
  },
  {
    id: "hydrochloric_acid",
    displayName: "Ácido Clorhídrico",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "pelagos:deep_shroom", count: 3, label: "Hongo Profundo" },
      { itemId: "pelagos:salt_deposit", count: 1, label: "Sal" },
    ],
    output: { itemId: "pelagos:hydrochloric_acid", count: 1 },
  },
  {
    id: "polyaniline",
    displayName: "Polianilina",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "minecraft:gold_ingot", count: 1, label: "Oro" },
      { itemId: "pelagos:hydrochloric_acid", count: 1, label: "Ácido Clorhídrico" },
    ],
    output: { itemId: "pelagos:polyaniline", count: 1 },
  },
  {
    id: "synthetic_fibers",
    displayName: "Fibras Sintéticas",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "pelagos:benzene", count: 1, label: "Benceno" },
      { itemId: "pelagos:fiber_mesh", count: 1, label: "Malla Fibra" },
    ],
    output: { itemId: "pelagos:synthetic_fibers", count: 1 },
  },
  {
    id: "copper_wire",
    displayName: "Cable de Cobre",
    station: "fabricator",
    category: "electronics",
    ingredients: [{ itemId: "minecraft:copper_ingot", count: 2, label: "Cobre" }],
    output: { itemId: "pelagos:copper_wire", count: 1 },
  },
  {
    id: "wiring_kit",
    displayName: "Kit de Cableado",
    station: "fabricator",
    category: "electronics",
    ingredients: [{ itemId: "pelagos:silver", count: 2, label: "Plata" }],
    output: { itemId: "pelagos:wiring_kit", count: 1 },
  },
  {
    id: "advanced_wiring_kit",
    displayName: "Kit de Cableado Avanzado",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
      { itemId: "minecraft:gold_ingot", count: 2, label: "Oro" },
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
    ],
    output: { itemId: "pelagos:advanced_wiring_kit", count: 1 },
  },
  {
    id: "computer_chip",
    displayName: "Chip de Ordenador",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "pelagos:table_coral_sample", count: 2, label: "Coral Mesa" },
      { itemId: "minecraft:gold_ingot", count: 1, label: "Oro" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
    ],
    output: { itemId: "pelagos:computer_chip", count: 1 },
  },
  {
    id: "battery",
    displayName: "Batería",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "pelagos:acid_mushroom", count: 2, label: "Hongo Ácido" },
      { itemId: "minecraft:copper_ingot", count: 1, label: "Cobre" },
    ],
    output: { itemId: "pelagos:battery", count: 1 },
  },
  {
    id: "power_cell",
    displayName: "Celda de Energía",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "pelagos:battery", count: 2, label: "Batería" },
      { itemId: "pelagos:silicone_rubber", count: 1, label: "Goma Silicona" },
    ],
    output: { itemId: "pelagos:power_cell", count: 1 },
  },
  {
    id: "ion_battery",
    displayName: "Batería de Iones",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "pelagos:ion_cube", count: 1, label: "Cubo de Iones" },
      { itemId: "minecraft:gold_ingot", count: 1, label: "Oro" },
      { itemId: "pelagos:silver", count: 1, label: "Plata" },
    ],
    output: { itemId: "pelagos:ion_battery", count: 1 },
  },
  {
    id: "ion_power_cell",
    displayName: "Celda de Iones",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "pelagos:ion_battery", count: 2, label: "Batería Iones" },
      { itemId: "pelagos:silicone_rubber", count: 1, label: "Goma Silicona" },
    ],
    output: { itemId: "pelagos:ion_power_cell", count: 1 },
  },
  {
    id: "reactor_rod",
    displayName: "Barra de Reactor Nuclear",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "pelagos:uraninite", count: 3, label: "Uraninita" },
      { itemId: "pelagos:lead", count: 1, label: "Plomo" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "minecraft:glass", count: 1, label: "Vidrio" },
    ],
    output: { itemId: "pelagos:reactor_rod", count: 1 },
  },
  {
    id: "blue_tablet",
    displayName: "Tablilla Azul",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "pelagos:ion_cube", count: 1, label: "Cubo de Iones" },
      { itemId: "pelagos:kyanite", count: 2, label: "Cianita" },
    ],
    output: { itemId: "pelagos:blue_tablet", count: 1 },
  },

  // ── Herramientas, Equipo y Desplegables ────────────────────────────────────
  {
    id: "scanner",
    displayName: "Escáner",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:scanner", count: 1 },
  },
  {
    id: "repair_tool",
    displayName: "Herramienta Reparadora",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:silicone_rubber", count: 1, label: "Goma Silicona" },
      { itemId: "pelagos:cave_sulfur", count: 1, label: "Azufre Cueva" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:repair_tool", count: 1 },
  },
  {
    id: "flashlight",
    displayName: "Linterna",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
      { itemId: "minecraft:glass", count: 1, label: "Vidrio" },
    ],
    output: { itemId: "pelagos:flashlight", count: 1 },
  },
  {
    id: "marine_knife",
    displayName: "Cuchillo de Supervivencia",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "pelagos:silicone_rubber", count: 1, label: "Goma Silicona" },
    ],
    output: { itemId: "pelagos:marine_knife", count: 1 },
  },
  {
    id: "thermoblade",
    displayName: "Termocuchillo [Mod]",
    station: "modification_station",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:marine_knife", count: 1, label: "Cuchillo" },
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
    ],
    output: { itemId: "pelagos:thermoblade", count: 1 },
  },
  {
    id: "pathfinder",
    displayName: "Pathfinder",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:creepvine_seed_cluster", count: 2, label: "Semilla Alga" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:pathfinder", count: 1 },
  },
  {
    id: "air_bladder",
    displayName: "Vejiga de Aire",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:silicone_rubber", count: 1, label: "Goma Silicona" },
      { itemId: "pelagos:live_bladderfish", count: 1, label: "Pez Vejiga" },
    ],
    output: { itemId: "pelagos:air_bladder", count: 1 },
  },
  {
    id: "flare",
    displayName: "Bengala",
    station: "fabricator",
    category: "tools",
    ingredients: [{ itemId: "pelagos:cave_sulfur", count: 1, label: "Azufre Cueva" }],
    output: { itemId: "pelagos:flare", count: 1 },
  },
  {
    id: "habitat_builder",
    displayName: "Constructor de Hábitat",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
    ],
    output: { itemId: "pelagos:habitat_builder", count: 1 },
  },
  {
    id: "laser_cutter",
    displayName: "Cortador Láser",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "minecraft:diamond", count: 2, label: "Diamante" },
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "pelagos:cave_sulfur", count: 1, label: "Azufre Cueva" },
    ],
    output: { itemId: "pelagos:laser_cutter", count: 1 },
  },
  {
    id: "sea_propulsor",
    displayName: "Seaglide / Impulsor Manual",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
      { itemId: "pelagos:lubricant", count: 1, label: "Lubricante" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:sea_propulsor", count: 1 },
  },
  {
    id: "beacon",
    displayName: "Baliza",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "minecraft:copper_ingot", count: 1, label: "Cobre" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:beacon", count: 1 },
  },
  {
    id: "waterproof_locker",
    displayName: "Taquilla Impermeable",
    station: "fabricator",
    category: "tools",
    ingredients: [{ itemId: "pelagos:titanium", count: 4, label: "Titanio" }],
    output: { itemId: "pelagos:waterproof_locker", count: 1 },
  },
  {
    id: "grav_trap",
    displayName: "Trampa Gravitatoria",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
      { itemId: "minecraft:copper_ingot", count: 1, label: "Cobre" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:grav_trap", count: 1 },
  },
  {
    id: "creature_decoy",
    displayName: "Señuelo de Criaturas (×3)",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
    ],
    output: { itemId: "pelagos:creature_decoy", count: 3 },
  },
  {
    id: "fins_basic",
    displayName: "Aletas Básicas",
    station: "fabricator",
    category: "equipment",
    ingredients: [{ itemId: "pelagos:silicone_rubber", count: 2, label: "Goma Silicona" }],
    output: { itemId: "pelagos:fins_basic", count: 1 },
  },
  {
    id: "fins_ultraglide",
    displayName: "Aletas Ultra Glide [Mod]",
    station: "modification_station",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:fins_basic", count: 1, label: "Aletas" },
      { itemId: "pelagos:silicone_rubber", count: 2, label: "Goma Silicona" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
    ],
    output: { itemId: "pelagos:fins_ultraglide", count: 1 },
  },
  {
    id: "fins_swim_charge",
    displayName: "Aletas de Carga [Mod]",
    station: "modification_station",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:fins_basic", count: 1, label: "Aletas" },
      { itemId: "pelagos:polyaniline", count: 1, label: "Polianilina" },
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
    ],
    output: { itemId: "pelagos:fins_swim_charge", count: 1 },
  },
  {
    id: "oxygen_tank_mk1",
    displayName: "Tanque de O2 Estándar",
    station: "fabricator",
    category: "equipment",
    ingredients: [{ itemId: "pelagos:titanium", count: 3, label: "Titanio" }],
    output: { itemId: "pelagos:oxygen_tank_mk1", count: 1 },
  },
  {
    id: "o2_tank_high_capacity",
    displayName: "Tanque Alta Capacidad",
    station: "fabricator",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:oxygen_tank_mk1", count: 1, label: "Tanque Estándar" },
      { itemId: "minecraft:glass", count: 2, label: "Vidrio" },
      { itemId: "pelagos:titanium", count: 4, label: "Titanio" },
      { itemId: "pelagos:silver", count: 1, label: "Plata" },
    ],
    output: { itemId: "pelagos:o2_tank_high_capacity", count: 1 },
  },
  {
    id: "o2_tank_lightweight",
    displayName: "Tanque Ligero [Mod]",
    station: "modification_station",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:o2_tank_high_capacity", count: 1, label: "Tanque Alta Cap." },
      { itemId: "pelagos:plasteel_ingot", count: 1, label: "Plastiacero" },
    ],
    output: { itemId: "pelagos:o2_tank_lightweight", count: 1 },
  },
  {
    id: "o2_tank_ultra",
    displayName: "Tanque UHC [Mod]",
    station: "modification_station",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:o2_tank_high_capacity", count: 1, label: "Tanque Alta Cap." },
      { itemId: "pelagos:lithium", count: 4, label: "Litio" },
    ],
    output: { itemId: "pelagos:o2_tank_ultra", count: 1 },
  },
  {
    id: "rebreather",
    displayName: "Respirador",
    station: "fabricator",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
      { itemId: "pelagos:fiber_mesh", count: 1, label: "Malla Fibra" },
    ],
    output: { itemId: "pelagos:rebreather", count: 1 },
  },
  {
    id: "compass",
    displayName: "Brújula",
    station: "fabricator",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
    ],
    output: { itemId: "pelagos:compass", count: 1 },
  },
  {
    id: "radiation_suit_bundle",
    displayName: "Traje de Radiación (3 piezas)",
    station: "fabricator",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:fiber_mesh", count: 2, label: "Malla Fibra" },
      { itemId: "pelagos:lead", count: 2, label: "Plomo" },
    ],
    output: { itemId: "pelagos:radiation_suit", count: 1 },
    extraOutputs: [
      { itemId: "pelagos:radiation_helmet", count: 1 },
      { itemId: "pelagos:radiation_gloves", count: 1 },
    ],
  },
  {
    id: "reinforced_dive_suit",
    displayName: "Traje Reforzado",
    station: "fabricator",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:synthetic_fibers", count: 1, label: "Fibras Sintéticas" },
      { itemId: "minecraft:diamond", count: 2, label: "Diamante" },
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
    ],
    output: { itemId: "pelagos:reinforced_dive_suit", count: 1 },
  },
  {
    id: "stillsuit",
    displayName: "Traje Stillsuit",
    station: "fabricator",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:synthetic_fibers", count: 1, label: "Fibras Sintéticas" },
      { itemId: "pelagos:aerogel", count: 1, label: "Aerogel" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
    ],
    output: { itemId: "pelagos:stillsuit", count: 1 },
  },
  {
    id: "first_aid_kit",
    displayName: "Botiquín (+50 HP)",
    station: "fabricator",
    category: "equipment",
    ingredients: [{ itemId: "pelagos:fiber_mesh", count: 1, label: "Malla Fibra" }],
    output: { itemId: "pelagos:first_aid_kit", count: 1 },
  },
  {
    id: "fire_extinguisher",
    displayName: "Extintor",
    station: "fabricator",
    category: "tools",
    ingredients: [{ itemId: "pelagos:titanium", count: 3, label: "Titanio" }],
    output: { itemId: "pelagos:fire_extinguisher", count: 1 },
  },

  // ── Estaciones, Generadores y Muebles ──────────────────────────────────────
  {
    id: "solar_panel",
    displayName: "Panel Solar",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "minecraft:quartz", count: 2, label: "Cuarzo" },
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
      { itemId: "minecraft:copper_ingot", count: 1, label: "Cobre" },
    ],
    output: { itemId: "pelagos:solar_panel", count: 1 },
  },
  {
    id: "thermal_plant",
    displayName: "Planta Térmica",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 5, label: "Titanio" },
      { itemId: "pelagos:magnetite", count: 2, label: "Magnetita" },
      { itemId: "pelagos:aerogel", count: 1, label: "Aerogel" },
    ],
    output: { itemId: "pelagos:thermal_plant", count: 1 },
  },
  {
    id: "bioreactor",
    displayName: "Biorreactor",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
      { itemId: "pelagos:lubricant", count: 1, label: "Lubricante" },
    ],
    output: { itemId: "pelagos:bioreactor", count: 1 },
  },
  {
    id: "nuclear_reactor",
    displayName: "Reactor Nuclear",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:plasteel_ingot", count: 1, label: "Plastiacero" },
      { itemId: "pelagos:advanced_wiring_kit", count: 1, label: "Kit Avanzado" },
      { itemId: "pelagos:lead", count: 3, label: "Plomo" },
    ],
    output: { itemId: "pelagos:nuclear_reactor", count: 1 },
  },
  {
    id: "fabricator",
    displayName: "Fabricador",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "minecraft:gold_ingot", count: 1, label: "Oro" },
      { itemId: "pelagos:table_coral_sample", count: 1, label: "Coral Mesa" },
    ],
    output: { itemId: "pelagos:fabricator", count: 1 },
  },
  {
    id: "radio_console",
    displayName: "Radio",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "minecraft:copper_ingot", count: 1, label: "Cobre" },
    ],
    output: { itemId: "pelagos:radio_console", count: 1 },
  },
  {
    id: "medkit_fabricator",
    displayName: "Fabricador de Botiquines",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
      { itemId: "pelagos:fiber_mesh", count: 1, label: "Malla Fibra" },
      { itemId: "pelagos:silver", count: 1, label: "Plata" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:medkit_fabricator", count: 1 },
  },
  {
    id: "modification_station",
    displayName: "Estación de Modificaciones",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "minecraft:diamond", count: 1, label: "Diamante" },
      { itemId: "pelagos:lead", count: 1, label: "Plomo" },
    ],
    output: { itemId: "pelagos:modification_station", count: 1 },
  },
  {
    id: "battery_charger",
    displayName: "Cargador de Baterías",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:battery_charger", count: 1 },
  },
  {
    id: "power_cell_charger",
    displayName: "Cargador de Celdas",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:advanced_wiring_kit", count: 1, label: "Kit Avanzado" },
      { itemId: "pelagos:ruby", count: 2, label: "Rubí" },
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
    ],
    output: { itemId: "pelagos:power_cell_charger", count: 1 },
  },
  {
    id: "water_filtration_machine",
    displayName: "Filtradora de Agua",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
      { itemId: "pelagos:aerogel", count: 1, label: "Aerogel" },
    ],
    output: { itemId: "pelagos:water_filtration_machine", count: 1 },
  },
  {
    id: "acu_core",
    displayName: "Unidad de Contención Alienígena (ACU)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "minecraft:glass", count: 5, label: "Vidrio" },
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
    ],
    output: { itemId: "pelagos:acu_core", count: 1 },
  },
  {
    id: "exterior_growbed",
    displayName: "Macetero Exterior",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
    output: { itemId: "pelagos:exterior_growbed", count: 1 },
  },
  {
    id: "interior_growbed",
    displayName: "Macetero Interior",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 4, label: "Titanio" }],
    output: { itemId: "pelagos:interior_growbed", count: 1 },
  },
  {
    id: "disinfected_water_from_bleach",
    displayName: "Agua Desinfectada (×2)",
    station: "fabricator",
    category: "food_water",
    ingredients: [{ itemId: "pelagos:bleach", count: 1, label: "Lejía" }],
    output: { itemId: "pelagos:disinfected_water", count: 2 },
  },
  {
    id: "filtered_water_from_bladderfish",
    displayName: "Agua Filtrada",
    station: "fabricator",
    category: "food_water",
    ingredients: [{ itemId: "pelagos:live_bladderfish", count: 1, label: "Pez Vejiga" }],
    output: { itemId: "pelagos:filtered_water", count: 1 },
  },

  // ── Bloque 4: Tuberías, Bombas de Aire y Enzimas de Eclosión ───────────────
  {
    id: "floating_air_pump",
    displayName: "Bomba de Aire Flotante",
    station: "fabricator",
    category: "tools",
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
    output: { itemId: "pelagos:floating_air_pump", count: 1 },
  },
  {
    id: "base_air_pump",
    displayName: "Bomba de Aire de Base",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
    output: { itemId: "pelagos:base_air_pump", count: 1 },
  },
  {
    id: "pipe_x5",
    displayName: "Tubería de Aire (×5)",
    station: "fabricator",
    category: "tools",
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
    output: { itemId: "pelagos:pipe", count: 5 },
  },
  {
    id: "hatching_enzymes",
    displayName: "Enzimas de Eclosión",
    station: "fabricator",
    category: "materials",
    ingredients: [
      { itemId: "pelagos:sea_crown_seed", count: 1, label: "Corona Marina" },
      { itemId: "pelagos:ghost_weed_seed", count: 1, label: "Hierba Fantasma" },
      { itemId: "pelagos:eye_stalk_seed", count: 1, label: "Tallo Ojo" },
      { itemId: "pelagos:fungal_sample", count: 1, label: "Muestra Fúngica" },
      { itemId: "pelagos:bulbo_sample", count: 1, label: "Muestra de Bulbo" },
    ],
    output: { itemId: "pelagos:hatching_enzymes", count: 1 },
  },

  // ── Parte 1A: Piezas Estructurales de Base (§1.4) ──────────────────────────
  {
    id: "foundation",
    displayName: "Cimiento de Base (+2 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
      { itemId: "pelagos:lead", count: 2, label: "Plomo" },
    ],
    output: { itemId: "pelagos:foundation", count: 1 },
  },
  {
    id: "compartment_i",
    displayName: "Compartimento I (-1 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
    output: { itemId: "pelagos:compartment_i", count: 1 },
  },
  {
    id: "compartment_l",
    displayName: "Compartimento L (-1 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
    output: { itemId: "pelagos:compartment_l", count: 1 },
  },
  {
    id: "vertical_connector",
    displayName: "Conector Vertical (-0.5 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
    output: { itemId: "pelagos:vertical_connector", count: 1 },
  },
  {
    id: "compartment_t",
    displayName: "Compartimento T (-1 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 3, label: "Titanio" }],
    output: { itemId: "pelagos:compartment_t", count: 1 },
  },
  {
    id: "compartment_x",
    displayName: "Compartimento X (-1 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 3, label: "Titanio" }],
    output: { itemId: "pelagos:compartment_x", count: 1 },
  },
  {
    id: "glass_compartment_i",
    displayName: "Compartimento Vidrio I (-2 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "minecraft:glass", count: 2, label: "Vidrio" }],
    output: { itemId: "pelagos:glass_compartment_i", count: 1 },
  },
  {
    id: "glass_compartment_l",
    displayName: "Compartimento Vidrio L (-2 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "minecraft:glass", count: 2, label: "Vidrio" }],
    output: { itemId: "pelagos:glass_compartment_l", count: 1 },
  },
  {
    id: "multipurpose_room",
    displayName: "Sala Multiusos (-1.25 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 6, label: "Titanio" }],
    output: { itemId: "pelagos:multipurpose_room", count: 1 },
  },
  {
    id: "large_room",
    displayName: "Sala Grande (-4 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:plasteel_ingot", count: 2, label: "Plastiacero" }],
    output: { itemId: "pelagos:large_room", count: 1 },
  },
  {
    id: "partition",
    displayName: "Partición Interior",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 1, label: "Titanio" }],
    output: { itemId: "pelagos:partition", count: 1 },
  },
  {
    id: "partition_door",
    displayName: "Puerta de Partición",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "minecraft:quartz", count: 1, label: "Cuarzo" },
    ],
    output: { itemId: "pelagos:partition_door", count: 1 },
  },
  {
    id: "multipurpose_glass_dome",
    displayName: "Cúpula Multiusos (-2 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:enameled_glass", count: 2, label: "Vidrio Esmaltado" },
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
    ],
    output: { itemId: "pelagos:multipurpose_glass_dome", count: 1 },
  },
  {
    id: "large_room_glass_dome",
    displayName: "Cúpula Sala Grande (-8 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:enameled_glass", count: 4, label: "Vidrio Esmaltado" },
      { itemId: "pelagos:titanium", count: 4, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 2, label: "Litio" },
    ],
    output: { itemId: "pelagos:large_room_glass_dome", count: 1 },
  },
  {
    id: "moonpool",
    displayName: "Moonpool (-5 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium_ingot", count: 2, label: "Lingote Titanio" },
      { itemId: "pelagos:lubricant", count: 1, label: "Lubricante" },
      { itemId: "pelagos:lead", count: 2, label: "Plomo" },
    ],
    output: { itemId: "pelagos:moonpool", count: 1 },
  },
  {
    id: "scanner_room",
    displayName: "Sala de Escáner (-1 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 5, label: "Titanio" },
      { itemId: "minecraft:copper_ingot", count: 2, label: "Cobre" },
      { itemId: "minecraft:gold_ingot", count: 1, label: "Oro" },
      { itemId: "pelagos:table_coral_sample", count: 1, label: "Coral Mesa" },
    ],
    output: { itemId: "pelagos:scanner_room", count: 1 },
  },
  {
    id: "observatory",
    displayName: "Observatorio (-3 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:enameled_glass", count: 2, label: "Vidrio Esmaltado" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:observatory", count: 1 },
  },
  {
    id: "base_hatch",
    displayName: "Escotilla de Base (-1 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "minecraft:quartz", count: 1, label: "Cuarzo" },
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
    ],
    output: { itemId: "pelagos:base_hatch", count: 1 },
  },
  {
    id: "base_window",
    displayName: "Ventana de Base (-1 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "minecraft:glass", count: 1, label: "Vidrio" }],
    output: { itemId: "pelagos:base_window", count: 1 },
  },
  {
    id: "bulkhead",
    displayName: "Mamparo Estanco (+3 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:silicone_rubber", count: 1, label: "Goma Silicona" },
    ],
    output: { itemId: "pelagos:bulkhead", count: 1 },
  },
  {
    id: "reinforcement",
    displayName: "Refuerzo de Casco (+7 Int)",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
    ],
    output: { itemId: "pelagos:reinforcement", count: 1 },
  },

  // ── Parte 1A: Transmisores, Mejoras Sala Escáner y Herramientas Física (§2-3)
  {
    id: "power_transmitter",
    displayName: "Transmisor de Energía",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "minecraft:gold_ingot", count: 1, label: "Oro" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:power_transmitter", count: 1 },
  },
  {
    id: "scanner_range_module",
    displayName: "Módulo de Rango (+50 m)",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "minecraft:copper_ingot", count: 1, label: "Cobre" },
      { itemId: "pelagos:magnetite", count: 1, label: "Magnetita" },
    ],
    output: { itemId: "pelagos:scanner_range_module", count: 1 },
  },
  {
    id: "scanner_speed_module",
    displayName: "Módulo de Velocidad (Escáner)",
    station: "fabricator",
    category: "electronics",
    ingredients: [
      { itemId: "pelagos:silver", count: 1, label: "Plata" },
      { itemId: "minecraft:gold_ingot", count: 1, label: "Oro" },
    ],
    output: { itemId: "pelagos:scanner_speed_module", count: 1 },
  },
  {
    id: "scanner_hud_chip",
    displayName: "Chip HUD Sala de Escáner",
    station: "fabricator",
    category: "equipment",
    ingredients: [
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
      { itemId: "pelagos:magnetite", count: 1, label: "Magnetita" },
    ],
    output: { itemId: "pelagos:scanner_hud_chip", count: 1 },
  },
  {
    id: "stasis_rifle",
    displayName: "Rifle de Estasis",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
      { itemId: "pelagos:magnetite", count: 2, label: "Magnetita" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:stasis_rifle", count: 1 },
  },
  {
    id: "propulsion_cannon",
    displayName: "Cañón de Propulsión",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
    output: { itemId: "pelagos:propulsion_cannon", count: 1 },
  },
  {
    id: "repulsion_cannon",
    displayName: "Cañón de Repulsión [Mod]",
    station: "modification_station",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:propulsion_cannon", count: 1, label: "Cañón Propulsión" },
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
      { itemId: "pelagos:magnetite", count: 2, label: "Magnetita" },
    ],
    output: { itemId: "pelagos:repulsion_cannon", count: 1 },
  },
  {
    id: "light_stick",
    displayName: "Vara de Luz",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:battery", count: 1, label: "Batería" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "minecraft:glass", count: 1, label: "Vidrio" },
    ],
    output: { itemId: "pelagos:light_stick", count: 1 },
  },
  {
    id: "desk",
    displayName: "Escritorio Alterra",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 1, label: "Titanio" }],
    output: { itemId: "pelagos:desk", count: 1 },
  },
  {
    id: "trash_can",
    displayName: "Papelera de Base",
    station: "habitat_builder",
    category: "stations",
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
    output: { itemId: "pelagos:trash_can", count: 1 },
  },

  // ── Parte 1C: Bahía de Vehículos Móvil, Consola de Mejoras y Equipo de Vehículos
  {
    id: "mobile_vehicle_bay",
    displayName: "Bahía de Vehículos Móvil",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:titanium_ingot", count: 1, label: "Lingote Titanio" },
      { itemId: "pelagos:lubricant", count: 1, label: "Lubricante" },
      { itemId: "pelagos:power_cell", count: 1, label: "Celda Energía" },
    ],
    output: { itemId: "pelagos:mobile_vehicle_bay", count: 1 },
  },
  {
    id: "vehicle_upgrade_console",
    displayName: "Consola de Mejoras de Vehículos",
    station: "habitat_builder",
    category: "stations",
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
    ],
    output: { itemId: "pelagos:vehicle_upgrade_console", count: 1 },
  },
  {
    id: "vehicle_control",
    displayName: "Control de Cabina de Vehículo",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
    ],
    output: { itemId: "pelagos:vehicle_control", count: 1 },
  },
  {
    id: "vortex_torpedo",
    displayName: "Torpedo Vórtice (×2)",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "pelagos:magnetite", count: 1, label: "Magnetita" },
    ],
    output: { itemId: "pelagos:vortex_torpedo", count: 2 },
  },
  {
    id: "gas_torpedo",
    displayName: "Torpedo de Gas (×2)",
    station: "fabricator",
    category: "tools",
    ingredients: [
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "pelagos:gas_pod", count: 1, label: "Cápsula Gas" },
    ],
    output: { itemId: "pelagos:gas_torpedo", count: 2 },
  },
];

export const PELAGOS_RECIPE_BY_ID: ReadonlyMap<string, PelagosRecipeSpec> = new Map(
  PELAGOS_RECIPES.map((r) => [r.id, r])
);

export interface PinnedRecipeProgress {
  readonly recipe: PelagosRecipeSpec;
  readonly craftable: boolean;
  readonly lines: readonly {
    readonly itemId: string;
    readonly label: string;
    readonly have: number;
    readonly need: number;
    readonly missing: number;
  }[];
}

/**
 * Función pura que compara los ingredientes de una receta contra un mapa de conteos de inventario.
 */
export function evaluateRecipeProgress(
  recipe: PelagosRecipeSpec,
  inventoryCounts: Readonly<Record<string, number>>
): PinnedRecipeProgress {
  const lines = recipe.ingredients.map((ing) => {
    const have = inventoryCounts[ing.itemId] ?? 0;
    const missing = Math.max(0, ing.count - have);
    return {
      itemId: ing.itemId,
      label: ing.label,
      have,
      need: ing.count,
      missing,
    };
  });
  return {
    recipe,
    craftable: lines.every((l) => l.missing === 0),
    lines,
  };
}
