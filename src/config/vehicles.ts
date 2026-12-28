import type { Vector3 } from "@minecraft/server";
import type { VehicleKind } from "../contracts/part1Bridge.js";
import { clamp } from "../core/mathUtils.js";
import type { RecipeIngredient } from "./recipesCatalog.js";

// ── Entity / Block / Item IDs (Parte 1C) ──────────────────────────────────────
export const SEAMOTH_ENTITY_ID = "pelagos:seamoth";
export const PRAWN_ENTITY_ID = "pelagos:prawn_suit";
export const CYCLOPS_ENTITY_ID = "pelagos:cyclops";
export const MVB_ENTITY_ID = "pelagos:mobile_vehicle_bay";

export const MVB_ITEM_ID = "pelagos:mobile_vehicle_bay";
export const VEHICLE_CONTROL_ITEM_ID = "pelagos:vehicle_control";
export const VEHICLE_UPGRADE_CONSOLE_BLOCK_ID = "pelagos:vehicle_upgrade_console";

export const CYCLOPS_HELM_BLOCK_ID = "pelagos:cyclops_helm";
export const CYCLOPS_PANEL_BLOCK_ID = "pelagos:cyclops_panel";
export const CYCLOPS_ENGINE_BLOCK_ID = "pelagos:cyclops_engine_console";
export const CYCLOPS_DOCK_BLOCK_ID = "pelagos:cyclops_dock_console";
export const CYCLOPS_HATCH_BLOCK_ID = "pelagos:cyclops_hatch";

export const PRAWN_DRILL_ARM_ITEM_ID = "pelagos:prawn_drill_arm";
export const PRAWN_GRAPPLE_ARM_ITEM_ID = "pelagos:prawn_grappling_arm";
export const PRAWN_PROPULSION_ARM_ITEM_ID = "pelagos:prawn_propulsion_arm";
export const PRAWN_TORPEDO_ARM_ITEM_ID = "pelagos:prawn_torpedo_arm";

export const VORTEX_TORPEDO_ITEM_ID = "pelagos:vortex_torpedo";
export const GAS_TORPEDO_ITEM_ID = "pelagos:gas_torpedo";

export const SEAMOTH_DEPTH_MK1_ID = "pelagos:seamoth_depth_mk1";
export const SEAMOTH_DEPTH_MK2_ID = "pelagos:seamoth_depth_mk2";
export const SEAMOTH_DEPTH_MK3_ID = "pelagos:seamoth_depth_mk3";
export const SEAMOTH_SOLAR_CHARGER_ID = "pelagos:seamoth_solar_charger";
export const SEAMOTH_PERIMETER_DEFENSE_ID = "pelagos:seamoth_perimeter_defense";
export const SEAMOTH_SONAR_ID = "pelagos:seamoth_sonar";
export const SEAMOTH_TORPEDO_SYSTEM_ID = "pelagos:seamoth_torpedo_system";
export const VEHICLE_STORAGE_MODULE_ID = "pelagos:vehicle_storage_module";
export const VEHICLE_HULL_REINFORCEMENT_ID = "pelagos:vehicle_hull_reinforcement";

export const PRAWN_DEPTH_MK1_ID = "pelagos:prawn_depth_mk1";
export const PRAWN_DEPTH_MK2_ID = "pelagos:prawn_depth_mk2";
export const PRAWN_JUMP_JET_UPGRADE_ID = "pelagos:prawn_jump_jet_upgrade";
export const PRAWN_THERMAL_REACTOR_ID = "pelagos:prawn_thermal_reactor";

export const CYCLOPS_DEPTH_MK1_ID = "pelagos:cyclops_depth_mk1";
export const CYCLOPS_DEPTH_MK2_ID = "pelagos:cyclops_depth_mk2";
export const CYCLOPS_DEPTH_MK3_ID = "pelagos:cyclops_depth_mk3";
export const CYCLOPS_ENGINE_EFFICIENCY_ID = "pelagos:cyclops_engine_efficiency";
export const CYCLOPS_THERMAL_REACTOR_ID = "pelagos:cyclops_thermal_reactor";
export const CYCLOPS_SHIELD_GENERATOR_ID = "pelagos:cyclops_shield_generator";
export const CYCLOPS_SONAR_ID = "pelagos:cyclops_sonar";
export const CYCLOPS_FIRE_SUPPRESSION_ID = "pelagos:cyclops_fire_suppression";
export const CYCLOPS_DOCKING_REPAIR_ID = "pelagos:cyclops_docking_repair";

export type PrawnArmType = "claw" | "drill" | "grapple" | "propulsion" | "torpedo";
export type CyclopsSpeedMode = "off" | "slow" | "standard" | "flank";
export type CyclopsCameraMode = "bridge" | "conning_tower" | "keel" | "screw";
export type PowerCellKind = "standard" | "ion";

export const POWER_CELL_ENERGY: Readonly<Record<PowerCellKind, number>> = {
  standard: 200,
  ion: 1000,
};

export interface VehicleBaseStats {
  readonly kind: VehicleKind;
  readonly entityId: string;
  readonly displayName: string;
  readonly maxHp: number;
  readonly overshieldMax: number; // Solo Cyclops: 1200 overshield + 300 hull = 1500 total
  readonly hullHpMax: number;
  readonly cellSlots: number;
  readonly upgradeSlots: number;
  readonly baseCrushDepthMeters: number;
  readonly baseStorageSlots: number;
}

export const VEHICLE_BASE_STATS: Readonly<Record<VehicleKind, VehicleBaseStats>> = {
  seamoth: {
    kind: "seamoth",
    entityId: SEAMOTH_ENTITY_ID,
    displayName: "Seamoth",
    maxHp: 200,
    overshieldMax: 0,
    hullHpMax: 200,
    cellSlots: 1,
    upgradeSlots: 4,
    baseCrushDepthMeters: 200,
    baseStorageSlots: 0, // Requiere Storage Module (+16 slots c/u)
  },
  prawn: {
    kind: "prawn",
    entityId: PRAWN_ENTITY_ID,
    displayName: "Traje P.R.A.W.N.",
    maxHp: 600,
    overshieldMax: 0,
    hullHpMax: 600,
    cellSlots: 2,
    upgradeSlots: 4,
    baseCrushDepthMeters: 900,
    baseStorageSlots: 24,
  },
  cyclops: {
    kind: "cyclops",
    entityId: CYCLOPS_ENTITY_ID,
    displayName: "Submarino Cyclops",
    maxHp: 1500,
    overshieldMax: 1200,
    hullHpMax: 300,
    cellSlots: 6,
    upgradeSlots: 6,
    baseCrushDepthMeters: 500,
    baseStorageSlots: 48,
  },
};

export const PRAWN_CLAW_DAMAGE = 50;
export const PRAWN_GRAPPLE_MAX_RANGE_M = 35;
export const PRAWN_TORPEDO_MAX_PER_ARM = 6;
export const SEAMOTH_TORPEDO_MAX = 6;

// ── Recetas de la Bahía de Vehículos Móvil (Módulo 1) ─────────────────────────
export interface MvbRecipeSpec {
  readonly id: "seamoth" | "prawn_suit" | "cyclops" | "neptune_platform";
  readonly displayName: string;
  readonly blueprintId: string;
  readonly spawnType: "entity" | "block";
  readonly targetId: string;
  readonly ingredients: readonly RecipeIngredient[];
}

export const MVB_RECIPES: readonly MvbRecipeSpec[] = [
  {
    id: "seamoth",
    displayName: "Seamoth",
    blueprintId: "seamoth",
    spawnType: "entity",
    targetId: SEAMOTH_ENTITY_ID,
    ingredients: [
      { itemId: "pelagos:titanium_ingot", count: 1, label: "Lingote Titanio" },
      { itemId: "pelagos:power_cell", count: 1, label: "Celda Energía" },
      { itemId: "minecraft:glass", count: 2, label: "Vidrio" },
      { itemId: "pelagos:lubricant", count: 1, label: "Lubricante" },
      { itemId: "pelagos:lead", count: 1, label: "Plomo" },
    ],
  },
  {
    id: "prawn_suit",
    displayName: "Traje P.R.A.W.N.",
    blueprintId: "prawn_suit",
    spawnType: "entity",
    targetId: PRAWN_ENTITY_ID,
    ingredients: [
      { itemId: "pelagos:plasteel_ingot", count: 2, label: "Plastiacero" },
      { itemId: "pelagos:aerogel", count: 2, label: "Aerogel" },
      { itemId: "pelagos:enameled_glass", count: 1, label: "Vidrio Esmaltado" },
      { itemId: "minecraft:diamond", count: 2, label: "Diamante" },
      { itemId: "pelagos:lead", count: 2, label: "Plomo" },
    ],
  },
  {
    id: "cyclops",
    displayName: "Submarino Cyclops",
    blueprintId: "cyclops",
    spawnType: "entity",
    targetId: CYCLOPS_ENTITY_ID,
    ingredients: [
      { itemId: "pelagos:plasteel_ingot", count: 3, label: "Plastiacero" },
      { itemId: "pelagos:enameled_glass", count: 3, label: "Vidrio Esmaltado" },
      { itemId: "pelagos:lubricant", count: 1, label: "Lubricante" },
      { itemId: "pelagos:advanced_wiring_kit", count: 1, label: "Kit Cableado Avanz." },
      { itemId: "pelagos:lead", count: 3, label: "Plomo" },
    ],
  },
  {
    id: "neptune_platform",
    displayName: "Plataforma de Lanzamiento Neptuno",
    blueprintId: "neptune_rocket",
    spawnType: "block",
    targetId: "pelagos:neptune_platform",
    ingredients: [
      { itemId: "pelagos:lead", count: 2, label: "Plomo" },
      { itemId: "pelagos:titanium_ingot", count: 2, label: "Lingote Titanio" },
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
    ],
  },
];

// ── Catálogo de Mejoras y Brazos (Consola de Mejoras de Vehículos) ────────────
export interface VehicleUpgradeSpec {
  readonly itemId: string;
  readonly displayName: string;
  readonly compatible: readonly VehicleKind[];
  readonly isPrawnArm?: PrawnArmType;
  readonly ingredients: readonly RecipeIngredient[];
}

export const VEHICLE_UPGRADES: readonly VehicleUpgradeSpec[] = [
  // Seamoth & compartidos
  {
    itemId: SEAMOTH_DEPTH_MK1_ID,
    displayName: "Seamoth Profundidad MK1 (300 m)",
    compatible: ["seamoth"],
    ingredients: [
      { itemId: "pelagos:titanium_ingot", count: 1, label: "Lingote Titanio" },
      { itemId: "minecraft:glass", count: 2, label: "Vidrio" },
    ],
  },
  {
    itemId: SEAMOTH_DEPTH_MK2_ID,
    displayName: "Seamoth Profundidad MK2 (500 m)",
    compatible: ["seamoth"],
    ingredients: [
      { itemId: SEAMOTH_DEPTH_MK1_ID, count: 1, label: "Seamoth MK1" },
      { itemId: "pelagos:plasteel_ingot", count: 1, label: "Plastiacero" },
      { itemId: "pelagos:magnetite", count: 2, label: "Magnetita" },
      { itemId: "pelagos:enameled_glass", count: 1, label: "Vidrio Esmaltado" },
    ],
  },
  {
    itemId: SEAMOTH_DEPTH_MK3_ID,
    displayName: "Seamoth Profundidad MK3 (900 m)",
    compatible: ["seamoth"],
    ingredients: [
      { itemId: SEAMOTH_DEPTH_MK2_ID, count: 1, label: "Seamoth MK2" },
      { itemId: "pelagos:plasteel_ingot", count: 1, label: "Plastiacero" },
      { itemId: "pelagos:ruby", count: 3, label: "Rubí" },
    ],
  },
  {
    itemId: SEAMOTH_SOLAR_CHARGER_ID,
    displayName: "Cargador Solar Seamoth",
    compatible: ["seamoth"],
    ingredients: [
      { itemId: "pelagos:advanced_wiring_kit", count: 1, label: "Kit Cableado Avanz." },
      { itemId: "pelagos:enameled_glass", count: 1, label: "Vidrio Esmaltado" },
    ],
  },
  {
    itemId: SEAMOTH_PERIMETER_DEFENSE_ID,
    displayName: "Defensa Perimetral Seamoth",
    compatible: ["seamoth"],
    ingredients: [
      { itemId: "pelagos:polyaniline", count: 1, label: "Polianilina" },
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
    ],
  },
  {
    itemId: SEAMOTH_SONAR_ID,
    displayName: "Sonar Seamoth",
    compatible: ["seamoth"],
    ingredients: [
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
      { itemId: "pelagos:magnetite", count: 2, label: "Magnetita" },
    ],
  },
  {
    itemId: SEAMOTH_TORPEDO_SYSTEM_ID,
    displayName: "Sistema Torpedos Seamoth",
    compatible: ["seamoth"],
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
      { itemId: "pelagos:aerogel", count: 1, label: "Aerogel" },
    ],
  },
  {
    itemId: VEHICLE_STORAGE_MODULE_ID,
    displayName: "Módulo de Almacenamiento",
    compatible: ["seamoth", "prawn"],
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
    ],
  },
  {
    itemId: VEHICLE_HULL_REINFORCEMENT_ID,
    displayName: "Refuerzo de Casco",
    compatible: ["seamoth", "prawn"],
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
      { itemId: "minecraft:diamond", count: 4, label: "Diamante" },
    ],
  },
  // P.R.A.W.N. mejoras y 4 brazos
  {
    itemId: PRAWN_DEPTH_MK1_ID,
    displayName: "P.R.A.W.N. Profundidad MK1 (1300 m)",
    compatible: ["prawn"],
    ingredients: [
      { itemId: "pelagos:plasteel_ingot", count: 1, label: "Plastiacero" },
      { itemId: "pelagos:nickel_ore", count: 3, label: "Níquel" },
      { itemId: "pelagos:ruby", count: 2, label: "Rubí" },
    ],
  },
  {
    itemId: PRAWN_DEPTH_MK2_ID,
    displayName: "P.R.A.W.N. Profundidad MK2 (1700 m)",
    compatible: ["prawn"],
    ingredients: [
      { itemId: PRAWN_DEPTH_MK1_ID, count: 1, label: "P.R.A.W.N. MK1" },
      { itemId: "pelagos:titanium", count: 5, label: "Titanio" },
      { itemId: "pelagos:nickel_ore", count: 2, label: "Níquel" },
      { itemId: "pelagos:kyanite", count: 3, label: "Cianita" },
    ],
  },
  {
    itemId: PRAWN_JUMP_JET_UPGRADE_ID,
    displayName: "Mejora Jump Jet P.R.A.W.N.",
    compatible: ["prawn"],
    ingredients: [
      { itemId: "pelagos:nickel_ore", count: 2, label: "Níquel" },
      { itemId: "pelagos:cave_sulfur", count: 3, label: "Azufre Cueva" },
      { itemId: "pelagos:titanium", count: 5, label: "Titanio" },
    ],
  },
  {
    itemId: PRAWN_THERMAL_REACTOR_ID,
    displayName: "Reactor Térmico P.R.A.W.N.",
    compatible: ["prawn"],
    ingredients: [
      { itemId: "pelagos:kyanite", count: 2, label: "Cianita" },
      { itemId: "pelagos:polyaniline", count: 2, label: "Polianilina" },
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
    ],
  },
  {
    itemId: PRAWN_DRILL_ARM_ITEM_ID,
    displayName: "Brazo Taladro P.R.A.W.N.",
    compatible: ["prawn"],
    isPrawnArm: "drill",
    ingredients: [
      { itemId: "pelagos:titanium", count: 5, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
      { itemId: "minecraft:diamond", count: 4, label: "Diamante" },
    ],
  },
  {
    itemId: PRAWN_GRAPPLE_ARM_ITEM_ID,
    displayName: "Brazo Gancho P.R.A.W.N.",
    compatible: ["prawn"],
    isPrawnArm: "grapple",
    ingredients: [
      { itemId: "pelagos:titanium", count: 5, label: "Titanio" },
      { itemId: "pelagos:benzene", count: 1, label: "Benceno" },
      { itemId: "pelagos:advanced_wiring_kit", count: 1, label: "Kit Cableado Avanz." },
    ],
  },
  {
    itemId: PRAWN_PROPULSION_ARM_ITEM_ID,
    displayName: "Brazo Propulsión P.R.A.W.N.",
    compatible: ["prawn"],
    isPrawnArm: "propulsion",
    ingredients: [
      { itemId: "pelagos:titanium", count: 5, label: "Titanio" },
      { itemId: "pelagos:magnetite", count: 2, label: "Magnetita" },
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
    ],
  },
  {
    itemId: PRAWN_TORPEDO_ARM_ITEM_ID,
    displayName: "Brazo Torpedo P.R.A.W.N.",
    compatible: ["prawn"],
    isPrawnArm: "torpedo",
    ingredients: [
      { itemId: "pelagos:titanium", count: 5, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
      { itemId: "pelagos:aerogel", count: 1, label: "Aerogel" },
    ],
  },
  // Cyclops mejoras
  {
    itemId: CYCLOPS_DEPTH_MK1_ID,
    displayName: "Cyclops Profundidad MK1 (900 m)",
    compatible: ["cyclops"],
    ingredients: [
      { itemId: "pelagos:plasteel_ingot", count: 1, label: "Plastiacero" },
      { itemId: "pelagos:ruby", count: 3, label: "Rubí" },
    ],
  },
  {
    itemId: CYCLOPS_DEPTH_MK2_ID,
    displayName: "Cyclops Profundidad MK2 (1300 m)",
    compatible: ["cyclops"],
    ingredients: [
      { itemId: CYCLOPS_DEPTH_MK1_ID, count: 1, label: "Cyclops MK1" },
      { itemId: "pelagos:plasteel_ingot", count: 1, label: "Plastiacero" },
      { itemId: "pelagos:nickel_ore", count: 3, label: "Níquel" },
    ],
  },
  {
    itemId: CYCLOPS_DEPTH_MK3_ID,
    displayName: "Cyclops Profundidad MK3 (1700 m)",
    compatible: ["cyclops"],
    ingredients: [
      { itemId: CYCLOPS_DEPTH_MK2_ID, count: 1, label: "Cyclops MK2" },
      { itemId: "pelagos:plasteel_ingot", count: 1, label: "Plastiacero" },
      { itemId: "pelagos:kyanite", count: 3, label: "Cianita" },
    ],
  },
  {
    itemId: CYCLOPS_ENGINE_EFFICIENCY_ID,
    displayName: "Eficiencia de Motor Cyclops",
    compatible: ["cyclops"],
    ingredients: [
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
      { itemId: "pelagos:polyaniline", count: 1, label: "Polianilina" },
    ],
  },
  {
    itemId: CYCLOPS_THERMAL_REACTOR_ID,
    displayName: "Reactor Térmico Cyclops",
    compatible: ["cyclops"],
    ingredients: [
      { itemId: "pelagos:polyaniline", count: 2, label: "Polianilina" },
      { itemId: "pelagos:kyanite", count: 4, label: "Cianita" },
      { itemId: "pelagos:wiring_kit", count: 1, label: "Kit Cableado" },
    ],
  },
  {
    itemId: CYCLOPS_SHIELD_GENERATOR_ID,
    displayName: "Generador de Escudo Cyclops",
    compatible: ["cyclops"],
    ingredients: [
      { itemId: "pelagos:advanced_wiring_kit", count: 1, label: "Kit Cableado Avanz." },
      { itemId: "pelagos:polyaniline", count: 1, label: "Polianilina" },
      { itemId: "pelagos:power_cell", count: 1, label: "Celda Energía" },
    ],
  },
  {
    itemId: CYCLOPS_SONAR_ID,
    displayName: "Sonar Cyclops",
    compatible: ["cyclops"],
    ingredients: [
      { itemId: "pelagos:computer_chip", count: 1, label: "Chip Ordenador" },
      { itemId: "pelagos:magnetite", count: 3, label: "Magnetita" },
    ],
  },
  {
    itemId: CYCLOPS_FIRE_SUPPRESSION_ID,
    displayName: "Extinción de Incendios Cyclops",
    compatible: ["cyclops"],
    ingredients: [
      { itemId: "pelagos:aerogel", count: 2, label: "Aerogel" },
      { itemId: "pelagos:cave_sulfur", count: 2, label: "Azufre Cueva" },
    ],
  },
  {
    itemId: CYCLOPS_DOCKING_REPAIR_ID,
    displayName: "Módulo Reparación Bahía Cyclops",
    compatible: ["cyclops"],
    ingredients: [
      { itemId: "pelagos:repair_tool", count: 1, label: "Reparador" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
    ],
  },
];

export const VEHICLE_UPGRADE_BY_ID: ReadonlyMap<string, VehicleUpgradeSpec> = new Map(
  VEHICLE_UPGRADES.map((u) => [u.itemId, u])
);

// ============================================================================
// FUNCIONES PURAS UNIT-TESTEABLES (PARTE 1C)
// ============================================================================

/**
 * Profundidad máxima de aplastamiento exacta (no acumulable, toma el módulo más alto):
 *  - Seamoth  : 200 m -> MK1 300 m -> MK2 500 m -> MK3 900 m
 *  - P.R.A.W.N: 900 m -> MK1 1300 m -> MK2 1700 m
 *  - Cyclops  : 500 m -> MK1 900 m -> MK2 1300 m -> MK3 1700 m
 */
export function computeVehicleCrushDepthMeters(
  kind: VehicleKind,
  installedModules: readonly string[]
): number {
  const mods = new Set(installedModules);
  if (kind === "seamoth") {
    if (mods.has(SEAMOTH_DEPTH_MK3_ID)) return 900;
    if (mods.has(SEAMOTH_DEPTH_MK2_ID)) return 500;
    if (mods.has(SEAMOTH_DEPTH_MK1_ID)) return 300;
    return 200;
  }
  if (kind === "prawn") {
    if (mods.has(PRAWN_DEPTH_MK2_ID)) return 1700;
    if (mods.has(PRAWN_DEPTH_MK1_ID)) return 1300;
    return 900;
  }
  // cyclops
  if (mods.has(CYCLOPS_DEPTH_MK3_ID)) return 1700;
  if (mods.has(CYCLOPS_DEPTH_MK2_ID)) return 1300;
  if (mods.has(CYCLOPS_DEPTH_MK1_ID)) return 900;
  return 500;
}

/** Daño periódico por segundo al superar la profundidad de aplastamiento. */
export function computeCrushDamagePerSecond(depthMeters: number, maxDepthMeters: number): number {
  const excess = depthMeters - maxDepthMeters;
  if (excess <= 0) return 0;
  return Math.round(clamp(5 + excess * 0.08, 5, 45) * 10) / 10;
}

/** Capacidad energética total del vehículo según las Power Cells instaladas (200 estándar / 1000 Ion). */
export function computeVehicleMaxEnergy(
  kind: VehicleKind,
  cells: readonly PowerCellKind[]
): number {
  const expected = VEHICLE_BASE_STATS[kind].cellSlots;
  let total = 0;
  for (let i = 0; i < expected; i++) {
    const c = cells[i] ?? "standard";
    total += POWER_CELL_ENERGY[c];
  }
  return total;
}

/** Reducción de daño por colisión con Hull Reinforcement (-50% por módulo, tope -75%). */
export function computeHullCollisionDamage(
  baseDamage: number,
  installedModules: readonly string[]
): number {
  let count = 0;
  for (const m of installedModules) if (m === VEHICLE_HULL_REINFORCEMENT_ID) count++;
  if (count <= 0) return Math.max(0, baseDamage);
  const mult = count === 1 ? 0.5 : 0.25;
  return Math.round(Math.max(0, baseDamage) * mult * 10) / 10;
}

/**
 * Radio de esfera de ruido del Cyclops (conectado a `PelagosBridge.getPlayerNoiseRadius`):
 *  - Motor apagado (off): 0 m (invisible a Leviatanes por ruido).
 *  - Slow: 18 m (Silent Running: 6 m).
 *  - Standard: 36 m (Silent Running: 12 m).
 *  - Flank: 64 m (Silent Running: 22 m).
 */
export function computeCyclopsNoiseRadius(
  speedMode: CyclopsSpeedMode,
  silentRunning: boolean
): number {
  if (speedMode === "off") return 0;
  const base = speedMode === "slow" ? 18 : speedMode === "standard" ? 36 : 64;
  return silentRunning ? Math.round(base / 3) : base;
}

/** Consumo energético del Cyclops por segundo (E/s). */
export function computeCyclopsEnergyRatePerSecond(
  speedMode: CyclopsSpeedMode,
  silentRunning: boolean,
  shieldActive: boolean,
  hasEfficiencyModule: boolean
): number {
  const effMult = hasEfficiencyModule ? 0.33 : 1.0;
  let rate = 0;
  if (speedMode === "slow") rate += 0.35 * effMult;
  else if (speedMode === "standard") rate += 0.75 * effMult;
  else if (speedMode === "flank") rate += 1.65 * effMult;
  if (silentRunning) rate += 5.0; // Consumo extra constante en Silent Running
  if (shieldActive) rate += 50.0; // Escudo consume energía alta (50 E/s)
  return Math.round(rate * 100) / 100;
}

/**
 * Daño y regeneración del casco del Cyclops:
 *  - 1200 Overshield regenerable fuera de combate (>= 10 s sin daño).
 *  - 300 Casco real; si recibe daño el casco real abre brecha externa reparable con Repair Tool.
 */
export function applyCyclopsHullDamage(
  overshield: number,
  hullHp: number,
  incomingDamage: number,
  shieldActive: boolean
): { nextOvershield: number; nextHullHp: number; openedBreach: boolean; blockedByShield: boolean } {
  if (shieldActive) {
    return {
      nextOvershield: overshield,
      nextHullHp: hullHp,
      openedBreach: false,
      blockedByShield: true,
    };
  }
  const dmg = Math.max(0, incomingDamage);
  if (dmg <= overshield) {
    return {
      nextOvershield: Math.round((overshield - dmg) * 10) / 10,
      nextHullHp: hullHp,
      openedBreach: false,
      blockedByShield: false,
    };
  }
  const spill = dmg - overshield;
  const nextHull = Math.max(0, Math.round((hullHp - spill) * 10) / 10);
  return {
    nextOvershield: 0,
    nextHullHp: nextHull,
    openedBreach: spill > 0,
    blockedByShield: false,
  };
}

/** Coordenada fija y aislada del interior instanciado para el Cyclops `slotIndex` (Y=280 seguro en Overworld). */
export function getCyclopsInteriorOrigin(slotIndex: number): Vector3 {
  const safeIdx = Math.max(0, Math.floor(slotIndex));
  return {
    x: 20000 + safeIdx * 64,
    y: 280,
    z: 20000,
  };
}

/**
 * Offsets locales exactos (en bloques, desde `pelagos_cyclops.geo.json` dividido entre 16)
 * para puente y las 3 cámaras externas:
 *  - bridge         : seat_helm@[0, 56, -214] -> [0, 3.5, -13.4]
 *  - conning_tower  : camera_conning_tower@[0, 158, -128] -> [0, 9.9, -8.0]
 *  - keel           : camera_keel@[0, 6, -148] -> [0, 0.4, -9.25]
 *  - screw          : camera_screw@[0, 144, 218] -> [0, 9.0, +13.6]
 */
export const CYCLOPS_CAMERA_LOCAL_OFFSETS: Readonly<Record<CyclopsCameraMode, Vector3>> = {
  bridge: { x: 0, y: 3.6, z: -14.2 },
  conning_tower: { x: 0, y: 10.2, z: -8.0 },
  keel: { x: 0, y: -0.6, z: -9.25 },
  screw: { x: 0, y: 9.0, z: 14.2 },
};

/** Transforma un socket local del Cyclops a coordenadas de mundo respetando su yaw. */
export function computeCyclopsCameraWorldTransform(
  hullLocation: Vector3,
  hullYawDeg: number,
  cameraMode: CyclopsCameraMode,
  lookPitchDeg = 0
): { readonly location: Vector3; readonly rotation: { readonly x: number; readonly y: number } } {
  const local = CYCLOPS_CAMERA_LOCAL_OFFSETS[cameraMode];
  const rad = (hullYawDeg * Math.PI) / 180;
  // En Bedrock yaw=0 mira +Z; el modelo Cyclops tiene proa en -Z -> forward = (-sin(yaw), cos(yaw))
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const wx = hullLocation.x + local.x * cos - local.z * sin;
  const wy = hullLocation.y + local.y;
  const wz = hullLocation.z + local.x * sin + local.z * cos;

  const camYaw = cameraMode === "screw" ? hullYawDeg + 180 : hullYawDeg;
  const camPitch = cameraMode === "keel" ? clamp(lookPitchDeg + 18, -75, 75) : clamp(lookPitchDeg, -75, 75);
  return {
    location: { x: wx, y: wy, z: wz },
    rotation: { x: camPitch, y: camYaw },
  };
}

export function itemIdToPrawnArm(itemId: string): PrawnArmType | undefined {
  switch (itemId) {
    case PRAWN_DRILL_ARM_ITEM_ID:
      return "drill";
    case PRAWN_GRAPPLE_ARM_ITEM_ID:
      return "grapple";
    case PRAWN_PROPULSION_ARM_ITEM_ID:
      return "propulsion";
    case PRAWN_TORPEDO_ARM_ITEM_ID:
      return "torpedo";
    default:
      return undefined;
  }
}

export function prawnArmToItemId(arm: PrawnArmType): string | undefined {
  switch (arm) {
    case "drill":
      return PRAWN_DRILL_ARM_ITEM_ID;
    case "grapple":
      return PRAWN_GRAPPLE_ARM_ITEM_ID;
    case "propulsion":
      return PRAWN_PROPULSION_ARM_ITEM_ID;
    case "torpedo":
      return PRAWN_TORPEDO_ARM_ITEM_ID;
    default:
      return undefined;
  }
}
