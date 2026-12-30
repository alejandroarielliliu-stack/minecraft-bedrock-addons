import type { Vector3 } from "@minecraft/server";
import { SEA_LEVEL_Y } from "./zones.js";
import { clamp } from "../core/mathUtils.js";

export type PelagosBiomeId =
  | "safe_shallows"
  | "kelp_forest"
  | "grassy_plateaus"
  | "mushroom_forest"
  | "bulb_zone"
  | "crash_zone"
  | "dunes"
  | "mountains"
  | "mountain_island"
  | "floating_island"
  | "grand_reef"
  | "deep_grand_reef"
  | "sparse_reef"
  | "sea_treaders_path"
  | "crag_field"
  | "blood_kelp"
  | "underwater_islands"
  | "jellyshroom_cave"
  | "lost_river"
  | "inactive_lava_zone"
  | "active_lava_zone"
  | "crater_edge_void";

export interface BiomeWeightedSpawn {
  readonly id: string;
  readonly weight: number;
}

export interface PelagosBiomeSpec {
  readonly index: number; // 1..22
  readonly id: PelagosBiomeId;
  readonly displayName: string;
  readonly minDepthMeters: number;
  readonly maxDepthMeters: number;
  /** True para islas sobre el nivel del mar (Mountain Island, Floating Island). */
  readonly isTerrestrial?: boolean;
  /** Temperatura ambiental base en °C (o rango min/max). */
  readonly ambientTempMinC: number;
  readonly ambientTempMaxC: number;
  /** Niebla submarina asignada (`pelagos:fog_zone_1`, `pelagos:fog_zone_2`, `pelagos:fog_abyss`). */
  readonly fogId: string;
  readonly waterTintColor: string;
  readonly hasPredators: boolean;
  /** Recursos/bloques que spawnean en este bioma (pesos relativos). */
  readonly resourceSpawns: readonly BiomeWeightedSpawn[];
  /** Planos/fragmentos destacables en este bioma. */
  readonly fragmentBlueprints: readonly string[];
  /** Fauna de Bloque 4 y peces comestibles del bioma (fauna Parte 1 reservada para Codex). */
  readonly faunaSpawns: readonly BiomeWeightedSpawn[];
  /** Nota informativa para Parte 1 (Codex) sobre qué depredadores/leviatanes reserva este bioma. */
  readonly part1ReservedNote?: string;
}

/**
 * Tabla completa y exacta de los 22 Biomas de PELAGOS (Bloque 4 §5.1).
 */
export const PELAGOS_BIOMES: readonly PelagosBiomeSpec[] = [
  {
    index: 1,
    id: "safe_shallows",
    displayName: "Safe Shallows",
    minDepthMeters: 0,
    maxDepthMeters: 80,
    ambientTempMinC: 24,
    ambientTempMaxC: 26,
    fogId: "pelagos:fog_zone_1",
    waterTintColor: "§b",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:limestone_outcrop", weight: 32 },
      { id: "pelagos:sandstone_outcrop", weight: 12 },
      { id: "pelagos:sulfur_plant", weight: 14 },
      { id: "pelagos:metal_salvage", weight: 16 },
      { id: "minecraft:quartz", weight: 16 },
      { id: "pelagos:acid_mushroom_node", weight: 22 },
      { id: "pelagos:table_coral_node", weight: 18 },
      { id: "pelagos:brain_coral_node", weight: 12 },
      { id: "pelagos:supply_crate", weight: 8 },
      { id: "pelagos:egg_gasopod", weight: 4 },
      { id: "pelagos:egg_rabbit_ray", weight: 4 },
      { id: "pelagos:egg_crashfish", weight: 3 },
    ],
    fragmentBlueprints: ["sea_propulsor", "grav_trap"],
    faunaSpawns: [
      { id: "pelagos:gasopod", weight: 20 },
      { id: "pelagos:rabbit_ray", weight: 18 },
      { id: "pelagos:fish_peeper", weight: 30 },
      { id: "pelagos:fish_bladderfish", weight: 26 },
      { id: "pelagos:fish_boomerang", weight: 20 },
      { id: "pelagos:fish_garryfish", weight: 18 },
      { id: "pelagos:fish_holefish", weight: 16 },
    ],
  },
  {
    index: 2,
    id: "kelp_forest",
    displayName: "Kelp Forest",
    minDepthMeters: 0,
    maxDepthMeters: 160,
    ambientTempMinC: 21,
    ambientTempMaxC: 24,
    fogId: "pelagos:fog_zone_1",
    waterTintColor: "§a",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:limestone_outcrop", weight: 20 },
      { id: "pelagos:sandstone_outcrop", weight: 20 },
      { id: "pelagos:metal_salvage", weight: 24 },
      { id: "pelagos:salt_deposit", weight: 16 },
      { id: "pelagos:creepvine_node", weight: 28 },
      { id: "pelagos:acid_mushroom_node", weight: 10 },
      { id: "pelagos:brain_coral_node", weight: 8 },
      { id: "pelagos:supply_crate", weight: 7 },
      { id: "pelagos:egg_stalker", weight: 6 },
      { id: "pelagos:egg_mesmer", weight: 3 },
    ],
    fragmentBlueprints: ["sea_propulsor", "bioreactor"],
    faunaSpawns: [
      { id: "pelagos:stalker", weight: 28 },
      { id: "pelagos:mesmer", weight: 8 },
      { id: "pelagos:fish_hoverfish", weight: 24 },
      { id: "pelagos:fish_peeper", weight: 20 },
      { id: "pelagos:fish_hoopfish", weight: 18 },
      { id: "pelagos:fish_bladderfish", weight: 18 },
    ],
  },
  {
    index: 3,
    id: "grassy_plateaus",
    displayName: "Grassy Plateaus",
    minDepthMeters: 50,
    maxDepthMeters: 170,
    ambientTempMinC: 19,
    ambientTempMaxC: 22,
    fogId: "pelagos:fog_zone_1",
    waterTintColor: "§c",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:sandstone_outcrop", weight: 28 },
      { id: "pelagos:salt_deposit", weight: 20 },
      { id: "minecraft:quartz", weight: 20 },
      { id: "pelagos:reefback_barnacle", weight: 14 },
      { id: "pelagos:table_coral_node", weight: 12 },
      { id: "pelagos:brain_coral_node", weight: 10 },
      { id: "pelagos:sea_crown_node", weight: 5 },
      { id: "pelagos:supply_crate", weight: 7 },
      { id: "pelagos:egg_sand_shark", weight: 5 },
      { id: "pelagos:egg_spadefish", weight: 4 },
      { id: "pelagos:egg_reefback", weight: 2 },
    ],
    fragmentBlueprints: ["bioreactor", "seamoth", "grav_trap"],
    faunaSpawns: [
      { id: "pelagos:sand_shark", weight: 25 },
      { id: "pelagos:reefback", weight: 14 },
      { id: "pelagos:tiger_plant", weight: 10 },
      { id: "pelagos:fish_reginald", weight: 22 },
      { id: "pelagos:fish_spadefish", weight: 20 },
      { id: "pelagos:fish_boomerang", weight: 16 },
    ],
  },
  {
    index: 4,
    id: "mushroom_forest",
    displayName: "Mushroom Forest",
    minDepthMeters: 75,
    maxDepthMeters: 250,
    ambientTempMinC: 17,
    ambientTempMaxC: 20,
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§3",
    hasPredators: false,
    resourceSpawns: [
      { id: "pelagos:shale_outcrop", weight: 24 },
      { id: "pelagos:lithium", weight: 22 },
      { id: "pelagos:fungal_sample_node", weight: 24 },
      { id: "pelagos:eye_stalk_node", weight: 12 },
      { id: "pelagos:time_capsule", weight: 3 },
      { id: "pelagos:egg_jellyray", weight: 5 },
      { id: "pelagos:egg_shuttlebug", weight: 4 },
      { id: "pelagos:egg_spadefish", weight: 4 },
      { id: "pelagos:egg_cuddlefish", weight: 2 },
    ],
    fragmentBlueprints: ["cyclops", "bioreactor", "acu"],
    faunaSpawns: [
      { id: "pelagos:jellyray", weight: 24 },
      { id: "pelagos:shuttlebug", weight: 16 },
      { id: "pelagos:tiger_plant", weight: 8 },
      { id: "pelagos:fish_peeper", weight: 20 },
      { id: "pelagos:fish_spadefish", weight: 18 },
    ],
  },
  {
    index: 5,
    id: "bulb_zone",
    displayName: "Bulb Zone",
    minDepthMeters: 140,
    maxDepthMeters: 480,
    ambientTempMinC: 15,
    ambientTempMaxC: 22,
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§9",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:ruby", weight: 20 },
      { id: "pelagos:uraninite", weight: 20 },
      { id: "pelagos:lithium", weight: 18 },
      { id: "pelagos:thermal_vent", weight: 12 },
      { id: "pelagos:bulb_bush_node", weight: 22 },
      { id: "pelagos:gel_sack_node", weight: 14 },
      { id: "pelagos:table_coral_node", weight: 10 },
      { id: "pelagos:sea_crown_node", weight: 8 },
      { id: "pelagos:eye_stalk_node", weight: 8 },
      { id: "pelagos:time_capsule", weight: 3 },
      { id: "pelagos:egg_ampeel", weight: 5 },
      { id: "pelagos:egg_boneshark", weight: 5 },
      { id: "pelagos:egg_mesmer", weight: 4 },
    ],
    fragmentBlueprints: ["thermal_plant", "nuclear_reactor"],
    faunaSpawns: [
      { id: "pelagos:ampeel", weight: 20 },
      { id: "pelagos:boneshark", weight: 22 },
      { id: "pelagos:mesmer", weight: 14 },
      { id: "pelagos:fish_hoopfish", weight: 18 },
      { id: "pelagos:fish_eyeye", weight: 16 },
    ],
  },
  {
    index: 6,
    id: "crash_zone",
    displayName: "Crash Zone",
    minDepthMeters: 0,
    maxDepthMeters: 370,
    ambientTempMinC: 26,
    ambientTempMaxC: 28,
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§6",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:metal_salvage", weight: 38 },
      { id: "pelagos:sandstone_outcrop", weight: 18 },
      { id: "pelagos:supply_crate", weight: 16 },
    ],
    fragmentBlueprints: ["cyclops", "seamoth"],
    faunaSpawns: [
      { id: "pelagos:bleeder", weight: 16 },
      { id: "pelagos:sand_shark", weight: 18 },
      { id: "pelagos:fish_peeper", weight: 16 },
    ],
    part1ReservedNote: "Reaper Leviathan reservado para Parte 1 (Codex)",
  },
  {
    index: 7,
    id: "dunes",
    displayName: "Dunes",
    minDepthMeters: 65,
    maxDepthMeters: 400,
    ambientTempMinC: 16,
    ambientTempMaxC: 20,
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§e",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:silver", weight: 24 },
      { id: "pelagos:titanium", weight: 24 },
      { id: "minecraft:quartz", weight: 20 },
      { id: "pelagos:thermal_vent", weight: 10 },
      { id: "pelagos:sea_crown_node", weight: 6 },
      { id: "pelagos:time_capsule", weight: 3 },
      { id: "pelagos:egg_sand_shark", weight: 5 },
      { id: "pelagos:egg_cuddlefish", weight: 2 },
    ],
    fragmentBlueprints: ["nuclear_reactor", "thermal_plant"],
    faunaSpawns: [
      { id: "pelagos:sand_shark", weight: 26 },
      { id: "pelagos:fish_reginald", weight: 18 },
    ],
    part1ReservedNote: "Reaper Leviathan reservado para Parte 1 (Codex)",
  },
  {
    index: 8,
    id: "mountains",
    displayName: "Mountains",
    minDepthMeters: 0,
    maxDepthMeters: 500,
    ambientTempMinC: 15,
    ambientTempMaxC: 24,
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§8",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:magnetite", weight: 30 },
      { id: "pelagos:lithium", weight: 25 },
      { id: "pelagos:ruby", weight: 20 },
      { id: "pelagos:shale_outcrop", weight: 25 },
    ],
    fragmentBlueprints: ["thermal_plant", "nuclear_reactor"],
    faunaSpawns: [
      { id: "pelagos:boneshark", weight: 20 },
      { id: "pelagos:warper", weight: 12 },
      { id: "pelagos:fish_eyeye", weight: 18 },
    ],
    part1ReservedNote: "Reaper Leviathan fijo persistente en LeviathansSystem; Warper activo en WorldSpawnerSystem",
  },
  {
    index: 9,
    id: "mountain_island",
    displayName: "Mountain Island",
    minDepthMeters: 0,
    maxDepthMeters: 30,
    isTerrestrial: true,
    ambientTempMinC: 22,
    ambientTempMaxC: 26,
    fogId: "pelagos:fog_zone_1",
    waterTintColor: "§2",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:purple_tablet", weight: 15 },
      { id: "pelagos:shale_outcrop", weight: 25 },
      { id: "pelagos:bulbo_tree", weight: 20 },
    ],
    fragmentBlueprints: ["neptune_rocket"],
    faunaSpawns: [{ id: "pelagos:cave_crawler", weight: 35 }],
  },
  {
    index: 10,
    id: "floating_island",
    displayName: "Floating Island",
    minDepthMeters: 0,
    maxDepthMeters: 20,
    isTerrestrial: true,
    ambientTempMinC: 24,
    ambientTempMaxC: 28,
    fogId: "pelagos:fog_zone_1",
    waterTintColor: "§a",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:marblemelon_node", weight: 30 },
      { id: "pelagos:bulbo_tree", weight: 25 },
      { id: "pelagos:chinese_potato_node", weight: 25 },
      { id: "pelagos:lantern_fruit", weight: 25 },
    ],
    fragmentBlueprints: ["acu", "water_filtration"],
    faunaSpawns: [{ id: "pelagos:cave_crawler", weight: 28 }],
  },
  {
    index: 11,
    id: "grand_reef",
    displayName: "Grand Reef",
    minDepthMeters: 150,
    maxDepthMeters: 480,
    ambientTempMinC: 14,
    ambientTempMaxC: 18,
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§b",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:ruby", weight: 22 },
      { id: "pelagos:gel_sack_node", weight: 24 },
      { id: "pelagos:shale_outcrop", weight: 18 },
      { id: "pelagos:thermal_vent", weight: 10 },
      { id: "pelagos:brain_coral_node", weight: 10 },
      { id: "pelagos:eye_stalk_node", weight: 12 },
      { id: "pelagos:time_capsule", weight: 4 },
      { id: "pelagos:egg_crabsquid", weight: 5 },
    ],
    fragmentBlueprints: ["prawn_suit", "thermal_plant"],
    faunaSpawns: [
      { id: "pelagos:crabsquid", weight: 12 },
      { id: "pelagos:warper", weight: 12 },
      { id: "pelagos:sea_treader", weight: 10 },
      { id: "pelagos:fish_eyeye", weight: 18 },
      { id: "pelagos:fish_reginald", weight: 16 },
      { id: "pelagos:fish_spadefish", weight: 14 },
    ],
    part1ReservedNote: "Ghost Leviathan fijo persistente en LeviathansSystem; Crabsquid, Warper y Sea Treader activos",
  },
  {
    index: 12,
    id: "deep_grand_reef",
    displayName: "Deep Grand Reef",
    minDepthMeters: 425,
    maxDepthMeters: 630,
    ambientTempMinC: 12,
    ambientTempMaxC: 16,
    fogId: "pelagos:fog_abyss",
    waterTintColor: "§1",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:ruby", weight: 22 },
      { id: "pelagos:gel_sack_node", weight: 22 },
      { id: "pelagos:deep_shroom_node", weight: 14 },
      { id: "pelagos:eye_stalk_node", weight: 12 },
      { id: "pelagos:orange_tablet", weight: 6 },
      { id: "pelagos:time_capsule", weight: 4 },
      { id: "pelagos:egg_crabsquid", weight: 6 },
      { id: "pelagos:egg_cuddlefish", weight: 3 },
    ],
    fragmentBlueprints: ["acu", "nuclear_reactor"],
    faunaSpawns: [
      { id: "pelagos:crabsquid", weight: 22 },
      { id: "pelagos:warper", weight: 14 },
      { id: "pelagos:fish_oculus", weight: 18 },
      { id: "pelagos:fish_eyeye", weight: 16 },
    ],
    part1ReservedNote: "Crabsquid y Warper activos en WorldSpawnerSystem",
  },
  {
    index: 13,
    id: "sparse_reef",
    displayName: "Sparse Reef",
    minDepthMeters: 40,
    maxDepthMeters: 310,
    ambientTempMinC: 16,
    ambientTempMaxC: 19,
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§7",
    hasPredators: false, // Sin depredadores (§5.1)
    resourceSpawns: [
      { id: "pelagos:ruby", weight: 24 },
      { id: "pelagos:lithium", weight: 22 },
      { id: "pelagos:gel_sack_node", weight: 24 },
      { id: "pelagos:time_capsule", weight: 4 },
      { id: "pelagos:egg_shuttlebug", weight: 5 },
    ],
    fragmentBlueprints: ["water_filtration", "bioreactor"],
    faunaSpawns: [
      { id: "pelagos:fish_reginald", weight: 20 },
      { id: "pelagos:fish_peeper", weight: 20 },
      { id: "pelagos:shuttlebug", weight: 14 },
    ],
  },
  {
    index: 14,
    id: "sea_treaders_path",
    displayName: "Sea Treader's Path",
    minDepthMeters: 170,
    maxDepthMeters: 360,
    ambientTempMinC: 15,
    ambientTempMaxC: 18,
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§9",
    hasPredators: false,
    resourceSpawns: [
      { id: "pelagos:shale_outcrop", weight: 44 },
      { id: "pelagos:lithium", weight: 18 },
      { id: "pelagos:time_capsule", weight: 4 },
    ],
    fragmentBlueprints: ["nuclear_reactor", "cyclops"],
    faunaSpawns: [
      { id: "pelagos:sea_treader", weight: 28 },
      { id: "pelagos:fish_reginald", weight: 18 },
      { id: "pelagos:fish_spadefish", weight: 16 },
    ],
    part1ReservedNote: "Manadas de Sea Treader activas en WorldSpawnerSystem (2-3 individuos generando esquisto)",
  },
  {
    index: 15,
    id: "crag_field",
    displayName: "Crag Field",
    minDepthMeters: 125,
    maxDepthMeters: 460,
    ambientTempMinC: 15,
    ambientTempMaxC: 19,
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§8",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:silver", weight: 30 },
      { id: "minecraft:quartz", weight: 26 },
      { id: "pelagos:sandstone_outcrop", weight: 22 },
      { id: "pelagos:egg_boneshark", weight: 5 },
    ],
    fragmentBlueprints: ["cyclops", "prawn_suit"],
    faunaSpawns: [
      { id: "pelagos:boneshark", weight: 32 },
      { id: "pelagos:fish_boomerang", weight: 16 },
    ],
  },
  {
    index: 16,
    id: "blood_kelp",
    displayName: "Blood Kelp Zone",
    minDepthMeters: 150,
    maxDepthMeters: 675,
    ambientTempMinC: 11,
    ambientTempMaxC: 15,
    fogId: "pelagos:fog_abyss",
    waterTintColor: "§4",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:blood_oil_node", weight: 28 },
      { id: "pelagos:deep_shroom_node", weight: 28 },
      { id: "pelagos:gel_sack_node", weight: 14 },
      { id: "pelagos:uraninite", weight: 20 },
      { id: "pelagos:time_capsule", weight: 3 },
      { id: "pelagos:egg_crabsquid", weight: 5 },
      { id: "pelagos:egg_ampeel", weight: 4 },
    ],
    fragmentBlueprints: ["nuclear_reactor", "prawn_suit"],
    faunaSpawns: [
      { id: "pelagos:blood_crawler", weight: 22 },
      { id: "pelagos:crabsquid", weight: 16 },
      { id: "pelagos:warper", weight: 14 },
      { id: "pelagos:ampeel", weight: 12 },
      { id: "pelagos:fish_spinefish", weight: 18 },
    ],
    part1ReservedNote: "Ghost Leviathan fijo en LeviathansSystem; Crabsquid y Warper activos",
  },
  {
    index: 17,
    id: "underwater_islands",
    displayName: "Underwater Islands",
    minDepthMeters: 35,
    maxDepthMeters: 500,
    ambientTempMinC: 16,
    ambientTempMaxC: 26, // Vents locales alcanzan ~110 °C
    fogId: "pelagos:fog_zone_2",
    waterTintColor: "§3",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:uraninite", weight: 26 },
      { id: "minecraft:raw_gold", weight: 24 },
      { id: "pelagos:thermal_vent", weight: 20 },
      { id: "pelagos:egg_boneshark", weight: 6 },
    ],
    fragmentBlueprints: ["thermal_plant", "prawn_suit"],
    faunaSpawns: [
      { id: "pelagos:boneshark", weight: 36 },
      { id: "pelagos:fish_boomerang", weight: 18 },
    ],
  },
  {
    index: 18,
    id: "jellyshroom_cave",
    displayName: "Jellyshroom Cave",
    minDepthMeters: 180,
    maxDepthMeters: 300,
    ambientTempMinC: 18,
    ambientTempMaxC: 25,
    fogId: "pelagos:fog_abyss",
    waterTintColor: "§d",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:magnetite", weight: 34 },
      { id: "pelagos:lithium", weight: 24 },
      { id: "pelagos:shale_outcrop", weight: 20 },
      { id: "pelagos:egg_crabsnake", weight: 8 },
    ],
    fragmentBlueprints: ["thermal_plant", "water_filtration"],
    faunaSpawns: [
      { id: "pelagos:crabsnake", weight: 34 },
      { id: "pelagos:fish_oculus", weight: 28 },
    ],
  },
  {
    index: 19,
    id: "lost_river",
    displayName: "Lost River",
    minDepthMeters: 452,
    maxDepthMeters: 996,
    ambientTempMinC: 10,
    ambientTempMaxC: 16,
    fogId: "pelagos:fog_abyss",
    waterTintColor: "§2",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:nickel_ore", weight: 26 },
      { id: "pelagos:cave_sulfur", weight: 20 },
      { id: "pelagos:uraninite", weight: 18 },
      { id: "pelagos:acid_brine", weight: 22 },
      { id: "pelagos:ghost_weed_node", weight: 22 },
      { id: "pelagos:deep_shroom_node", weight: 14 },
      { id: "pelagos:table_coral_node", weight: 10 },
      { id: "pelagos:sea_crown_node", weight: 6 },
      { id: "pelagos:egg_mesmer", weight: 4 },
      { id: "pelagos:egg_cuddlefish", weight: 3 },
    ],
    fragmentBlueprints: ["nuclear_reactor", "prawn_suit"],
    faunaSpawns: [
      { id: "pelagos:river_prowler", weight: 24 },
      { id: "pelagos:warper", weight: 12 },
      { id: "pelagos:mesmer", weight: 12 },
      { id: "pelagos:fish_spinefish", weight: 22 },
      { id: "pelagos:fish_eyeye", weight: 16 },
    ],
    part1ReservedNote: "Ghost Leviathan Juvenil fijo persistente en LeviathansSystem; Warper y Mesmer activos",
  },
  {
    index: 20,
    id: "inactive_lava_zone",
    displayName: "Inactive Lava Zone",
    minDepthMeters: 900,
    maxDepthMeters: 1380,
    ambientTempMinC: 49.5,
    ambientTempMaxC: 51.0,
    fogId: "pelagos:fog_abyss",
    waterTintColor: "§c",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:large_deposit_kyanite", weight: 32 },
      { id: "pelagos:nickel_ore", weight: 24 },
      { id: "pelagos:thermal_vent", weight: 20 },
      { id: "pelagos:egg_lava_lizard", weight: 6 },
    ],
    fragmentBlueprints: ["neptune_rocket"],
    faunaSpawns: [
      { id: "pelagos:lava_lizard", weight: 24 },
      { id: "pelagos:lava_larva", weight: 24 },
      { id: "pelagos:warper", weight: 14 },
      { id: "pelagos:fish_magmarang", weight: 20 },
      { id: "pelagos:fish_red_eyeye", weight: 18 },
    ],
    part1ReservedNote: "Sea Dragon fijo persistente en LeviathansSystem; Warper y Lava Larva activos",
  },
  {
    index: 21,
    id: "active_lava_zone",
    displayName: "Active Lava Zone",
    minDepthMeters: 1300,
    maxDepthMeters: 1613,
    ambientTempMinC: 60.0,
    ambientTempMaxC: 70.5,
    fogId: "pelagos:fog_abyss",
    waterTintColor: "§4",
    hasPredators: true,
    resourceSpawns: [
      { id: "pelagos:large_deposit_kyanite", weight: 36 },
      { id: "pelagos:cave_sulfur", weight: 24 },
      { id: "pelagos:thermal_vent", weight: 26 },
      { id: "pelagos:egg_lava_lizard", weight: 6 },
    ],
    fragmentBlueprints: ["neptune_rocket"],
    faunaSpawns: [
      { id: "pelagos:lava_lizard", weight: 24 },
      { id: "pelagos:lava_larva", weight: 28 },
      { id: "pelagos:fish_magmarang", weight: 22 },
      { id: "pelagos:fish_red_eyeye", weight: 22 },
    ],
    part1ReservedNote: "Sea Dragon fijo persistente en LeviathansSystem; Lava Larva activa",
  },
  {
    index: 22,
    id: "crater_edge_void",
    displayName: "Crater Edge (Void)",
    minDepthMeters: 0,
    maxDepthMeters: 3000,
    ambientTempMinC: 6,
    ambientTempMaxC: 10,
    fogId: "pelagos:fog_abyss",
    waterTintColor: "§0",
    hasPredators: false,
    resourceSpawns: [], // Sin recursos (§5.1)
    fragmentBlueprints: [],
    faunaSpawns: [],
    part1ReservedNote: "Spawner de Ghost Leviathans Adultos reservado para Parte 1 (Codex)",
  },
];

export const PELAGOS_BIOME_BY_ID: ReadonlyMap<PelagosBiomeId, PelagosBiomeSpec> = new Map(
  PELAGOS_BIOMES.map((b) => [b.id, b])
);

const playerBiomeOverrides = new Map<string, PelagosBiomeId>();

export function setPlayerBiomeOverride(playerId: string, biomeId: PelagosBiomeId | undefined): void {
  if (!biomeId) {
    playerBiomeOverrides.delete(playerId);
  } else {
    playerBiomeOverrides.set(playerId, biomeId);
  }
}

export function getPlayerBiomeOverride(playerId: string): PelagosBiomeId | undefined {
  return playerBiomeOverrides.get(playerId);
}

/**
 * Determina el bioma de PELAGOS (1..22) de forma determinista por profundidad efectiva y sector XZ.
 * Soporta también sobrescritura temporal por jugador (para pruebas con `/pelagos:biome <id>`).
 */
export function resolveBiomeAt(
  location: Vector3,
  effectiveDepthMeters: number,
  playerId?: string
): PelagosBiomeSpec {
  if (playerId) {
    const ov = playerBiomeOverrides.get(playerId);
    if (ov) {
      const spec = PELAGOS_BIOME_BY_ID.get(ov);
      if (spec) return spec;
    }
  }

  const x = location.x;
  const z = location.z;
  const radialDist = Math.sqrt(x * x + z * z);

  // 22. Crater Edge / Void más allá de 2000 bloques del centro
  if (radialDist > 2000) {
    return PELAGOS_BIOME_BY_ID.get("crater_edge_void")!;
  }

  // Biomas profundos por capa vertical efectiva
  if (effectiveDepthMeters >= 1300) return PELAGOS_BIOME_BY_ID.get("active_lava_zone")!;
  if (effectiveDepthMeters >= 900) return PELAGOS_BIOME_BY_ID.get("inactive_lava_zone")!;
  if (effectiveDepthMeters >= 452) return PELAGOS_BIOME_BY_ID.get("lost_river")!;
  if (effectiveDepthMeters >= 425 && x < -350 && z < -450) {
    return PELAGOS_BIOME_BY_ID.get("deep_grand_reef")!;
  }

  // Islas sobre el agua, relativas al nivel configurado
  if (location.y >= SEA_LEVEL_Y + 6) {
    if (z < -400 && x < -250) return PELAGOS_BIOME_BY_ID.get("floating_island")!;
    if (z < -250 && x > 150) return PELAGOS_BIOME_BY_ID.get("mountain_island")!;
  }

  // Crash Zone (Aurora al Este)
  if (effectiveDepthMeters <= 370 && x >= 550 && Math.abs(z + 160) <= 500) {
    return PELAGOS_BIOME_BY_ID.get("crash_zone")!;
  }

  // Selección determinista por cuadrante/celda y rango de profundidad
  if (effectiveDepthMeters <= 45 && radialDist < 220) {
    return PELAGOS_BIOME_BY_ID.get("safe_shallows")!;
  }

  const sectorHash = Math.abs(Math.floor(x / 180) * 31 + Math.floor(z / 180) * 17);

  // Conservar la celda original siempre que su bioma admita la profundidad.
  function atDepth(pool: readonly PelagosBiomeId[]): PelagosBiomeSpec {
    for (let offset = 0; offset < pool.length; offset++) {
      const spec = PELAGOS_BIOME_BY_ID.get(pool[(sectorHash + offset) % pool.length]!)!;
      if (effectiveDepthMeters >= spec.minDepthMeters && effectiveDepthMeters <= spec.maxDepthMeters) {
        return spec;
      }
    }
    return PELAGOS_BIOME_BY_ID.get("kelp_forest")!;
  }

  if (effectiveDepthMeters < 100) {
    const shallowPool: readonly PelagosBiomeId[] = [
      "safe_shallows",
      "kelp_forest",
      "grassy_plateaus",
      "sparse_reef",
    ];
    return atDepth(shallowPool);
  }

  if (effectiveDepthMeters < 210) {
    const midPool: readonly PelagosBiomeId[] = [
      "grassy_plateaus",
      "mushroom_forest",
      "bulb_zone",
      "dunes",
      "mountains",
      "underwater_islands",
      "jellyshroom_cave",
      "crag_field",
      "sparse_reef",
    ];
    return atDepth(midPool);
  }

  const deepPool: readonly PelagosBiomeId[] = [
    "grand_reef",
    "blood_kelp",
    "sea_treaders_path",
    "bulb_zone",
    "mountains",
    "jellyshroom_cave",
    "deep_grand_reef",
    "lost_river",
  ];
  return atDepth(deepPool);
}

/**
 * Calcula temperatura ambiental del bioma interpolada según profundidad dentro del rango del bioma.
 */
export function getBiomeAmbientTemperatureC(
  biome: PelagosBiomeSpec,
  effectiveDepthMeters: number
): number {
  const span = Math.max(1, biome.maxDepthMeters - biome.minDepthMeters);
  const t = clamp((effectiveDepthMeters - biome.minDepthMeters) / span, 0, 1);
  return Math.round((biome.ambientTempMinC + (biome.ambientTempMaxC - biome.ambientTempMinC) * t) * 10) / 10;
}

export function pickWeightedEntry(
  entries: readonly BiomeWeightedSpawn[],
  random: () => number = Math.random
): string | undefined {
  if (entries.length === 0) return undefined;
  let total = 0;
  for (const e of entries) total += Math.max(0, e.weight);
  if (total <= 0) return undefined;
  let lastValid: string | undefined;
  let roll = random() * total;
  for (const e of entries) {
    if (e.weight <= 0) continue;
    lastValid = e.id;
    roll -= e.weight;
    if (roll < 0) return e.id;
  }
  return lastValid;
}
