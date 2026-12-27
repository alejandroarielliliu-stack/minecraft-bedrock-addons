export type GearCategory = "oxygen_tank" | "fins" | "propulsor" | "helmet" | "suit" | "tool";

export type GearSlot = "head" | "chest" | "legs" | "feet" | "mainhand" | "offhand";

export interface BaseGearConfig {
  /** Identificador de ítem en Minecraft Bedrock (namespace:id). */
  readonly itemId: string;
  readonly displayName: string;
  readonly category: GearCategory;
  readonly slot: GearSlot;
  readonly tier: number;
}

export interface OxygenTankConfig extends BaseGearConfig {
  readonly category: "oxygen_tank";
  readonly slot: "chest";
  readonly shortTag: string;
  /** Capacidad adicional de oxígeno en segundos sobre la reserva base de 45 s (tope 225 s). */
  readonly bonusOxygenSeconds: number;
  /** Modificador aditivo de velocidad en m/s al llevarlo equipado (valores negativos frenan). */
  readonly swimSpeedDeltaMps: number;
  /** Penalización adicional por cada tanque extra en el inventario (UHC = -0.95 m/s). */
  readonly extraInventorySpeedDeltaMps: number;
}

export interface FinsConfig extends BaseGearConfig {
  readonly category: "fins";
  readonly slot: "feet";
  /** Modificador aditivo en m/s sobre velocidad de nado (+1.40 / +2.40 / +0.00). */
  readonly swimSpeedDeltaMps: number;
  /** Si recarga la herramienta en mano cuando la velocidad real >= 2.0 m/s. */
  readonly chargesHeldTool: boolean;
}

export interface PropulsorConfig extends BaseGearConfig {
  readonly category: "propulsor";
  readonly slot: "mainhand" | "offhand";
  readonly overrideSwimSpeedMps: number;
  readonly thrustPower: number;
  readonly maxBatterySeconds: number;
  readonly batteryDrainPerSecond: number;
  readonly hasHeadlight: boolean;
}

export type AnyGearConfig = OxygenTankConfig | FinsConfig | PropulsorConfig;

export const PELAGOS_NAMESPACE = "pelagos";

/** Parte 2 §1.1 — Base de oxígeno sin tanque: 45 s; tope máximo con UHC: 225 s. */
export const BASE_OXYGEN_SECONDS = 45;
export const MAX_OXYGEN_CAP_SECONDS = 225;
/** Alias mantenido por compatibilidad con llamadas anteriores. */
export const BASE_LUNG_OXYGEN_SECONDS = BASE_OXYGEN_SECONDS;

// ── Tanques de Oxígeno (Chest) ────────────────────────────────────────────────
export const OXYGEN_TANK_MK1_ITEM_ID = "pelagos:oxygen_tank_mk1"; // Estándar (+30 s)
export const OXYGEN_TANK_HC_ITEM_ID = "pelagos:o2_tank_high_capacity"; // Alta Cap. (+90 s)
export const OXYGEN_TANK_LIGHT_ITEM_ID = "pelagos:o2_tank_lightweight"; // Ligero (+90 s)
export const OXYGEN_TANK_UHC_ITEM_ID = "pelagos:o2_tank_ultra"; // Ultra Alta Cap. (+180 s)

// ── Aletas (Feet) ─────────────────────────────────────────────────────────────
export const FINS_BASIC_ITEM_ID = "pelagos:fins_basic";
export const FINS_ULTRAGLIDE_ITEM_ID = "pelagos:fins_ultraglide";
export const FINS_SWIM_CHARGE_ITEM_ID = "pelagos:fins_swim_charge";

// ── Cascos, Trajes y Protección ───────────────────────────────────────────────
export const REBREATHER_ITEM_ID = "pelagos:rebreather";
export const RADIATION_HELMET_ITEM_ID = "pelagos:radiation_helmet";
export const RADIATION_SUIT_ITEM_ID = "pelagos:radiation_suit";
export const RADIATION_GLOVES_ITEM_ID = "pelagos:radiation_gloves";
export const REINFORCED_DIVE_SUIT_ITEM_ID = "pelagos:reinforced_dive_suit";
export const STILLSUIT_ITEM_ID = "pelagos:stillsuit";
export const COMPASS_ITEM_ID = "pelagos:compass";

// ── Herramientas ──────────────────────────────────────────────────────────────
export const PDA_ITEM_ID = "pelagos:pda";
export const BEACON_ITEM_ID = "pelagos:beacon";
export const FLARE_ITEM_ID = "pelagos:flare";
export const SEA_PROPULSOR_ITEM_ID = "pelagos:sea_propulsor";
export const HABITAT_BUILDER_ITEM_ID = "pelagos:habitat_builder";
export const AIR_BLADDER_ITEM_ID = "pelagos:air_bladder";
export const SCANNER_ITEM_ID = "pelagos:scanner";
export const GRAV_TRAP_ITEM_ID = "pelagos:grav_trap";
export const PATHFINDER_ITEM_ID = "pelagos:pathfinder";
export const REPAIR_TOOL_ITEM_ID = "pelagos:repair_tool";
export const THERMOBLADE_ITEM_ID = "pelagos:thermoblade";
export const FLASHLIGHT_ITEM_ID = "pelagos:flashlight";
export const FIRE_EXTINGUISHER_ITEM_ID = "pelagos:fire_extinguisher";
export const LASER_CUTTER_ITEM_ID = "pelagos:laser_cutter";
export const CREATURE_DECOY_ITEM_ID = "pelagos:creature_decoy";
export const FIRST_AID_KIT_ITEM_ID = "pelagos:first_aid_kit";

// ── Herramientas y Chips Parte 1A ─────────────────────────────────────────────
export const STASIS_RIFLE_ITEM_ID = "pelagos:stasis_rifle";
export const PROPULSION_CANNON_ITEM_ID = "pelagos:propulsion_cannon";
export const REPULSION_CANNON_ITEM_ID = "pelagos:repulsion_cannon";
export const SCANNER_HUD_CHIP_ITEM_ID = "pelagos:scanner_hud_chip";
export const SCANNER_RANGE_MODULE_ITEM_ID = "pelagos:scanner_range_module";
export const SCANNER_SPEED_MODULE_ITEM_ID = "pelagos:scanner_speed_module";

// ── Bloques clave ─────────────────────────────────────────────────────────────
export const AIRLOCK_HATCH_BLOCK_ID = "pelagos:airlock_hatch";
export const PATHFINDER_DISC_BLOCK_ID = "pelagos:pathfinder_disc";
export const DEATH_CACHE_BLOCK_ID = "pelagos:death_cache";

export const OXYGEN_TANKS: readonly OxygenTankConfig[] = [
  {
    itemId: OXYGEN_TANK_MK1_ITEM_ID,
    displayName: "Tanque de O2 Estándar",
    shortTag: "Est",
    category: "oxygen_tank",
    slot: "chest",
    tier: 1,
    bonusOxygenSeconds: 30, // 45 + 30 = 75 s
    swimSpeedDeltaMps: -0.3,
    extraInventorySpeedDeltaMps: 0,
  },
  {
    itemId: OXYGEN_TANK_HC_ITEM_ID,
    displayName: "Tanque Alta Capacidad",
    shortTag: "HC",
    category: "oxygen_tank",
    slot: "chest",
    tier: 2,
    bonusOxygenSeconds: 90, // 45 + 90 = 135 s
    swimSpeedDeltaMps: -0.35,
    extraInventorySpeedDeltaMps: 0,
  },
  {
    itemId: OXYGEN_TANK_LIGHT_ITEM_ID,
    displayName: "Tanque Ligero Alta Cap.",
    shortTag: "Lig",
    category: "oxygen_tank",
    slot: "chest",
    tier: 3,
    bonusOxygenSeconds: 90, // 45 + 90 = 135 s (menos arrastre: -0.10 m/s)
    swimSpeedDeltaMps: -0.1,
    extraInventorySpeedDeltaMps: 0,
  },
  {
    itemId: OXYGEN_TANK_UHC_ITEM_ID,
    displayName: "Tanque Ultra Alta Cap.",
    shortTag: "UHC",
    category: "oxygen_tank",
    slot: "chest",
    tier: 4,
    bonusOxygenSeconds: 180, // 45 + 180 = 225 s (tope)
    swimSpeedDeltaMps: -0.5,
    extraInventorySpeedDeltaMps: -0.95,
  },
] as const;

export const SWIM_FINS: readonly FinsConfig[] = [
  {
    itemId: FINS_BASIC_ITEM_ID,
    displayName: "Aletas Normales",
    category: "fins",
    slot: "feet",
    tier: 1,
    swimSpeedDeltaMps: 1.4,
    chargesHeldTool: false,
  },
  {
    itemId: FINS_ULTRAGLIDE_ITEM_ID,
    displayName: "Aletas Ultra Glide",
    category: "fins",
    slot: "feet",
    tier: 2,
    swimSpeedDeltaMps: 2.4,
    chargesHeldTool: false,
  },
  {
    itemId: FINS_SWIM_CHARGE_ITEM_ID,
    displayName: "Aletas de Carga",
    category: "fins",
    slot: "feet",
    tier: 2,
    swimSpeedDeltaMps: 0.0,
    chargesHeldTool: true,
  },
] as const;

export const PROPULSORS: readonly PropulsorConfig[] = [
  {
    itemId: SEA_PROPULSOR_ITEM_ID,
    displayName: "Seaglide / Impulsor Manual",
    category: "propulsor",
    slot: "mainhand",
    tier: 1,
    overrideSwimSpeedMps: 11.0,
    thrustPower: 0.62,
    maxBatterySeconds: 240,
    batteryDrainPerSecond: 1.0,
    hasHeadlight: false,
  },
] as const;

/** Herramientas que aplican -0.75 m/s al llevarlas en mano y se conservan al morir. */
export const HELD_PENALTY_TOOL_IDS: ReadonlySet<string> = new Set<string>([
  "pelagos:marine_knife",
  THERMOBLADE_ITEM_ID,
  FLARE_ITEM_ID,
  FLASHLIGHT_ITEM_ID,
  FIRE_EXTINGUISHER_ITEM_ID,
  HABITAT_BUILDER_ITEM_ID,
  AIR_BLADDER_ITEM_ID,
  SCANNER_ITEM_ID,
  GRAV_TRAP_ITEM_ID,
  PATHFINDER_ITEM_ID,
  REPAIR_TOOL_ITEM_ID,
  LASER_CUTTER_ITEM_ID,
  "pelagos:stasis_rifle",
  "pelagos:propulsion_cannon",
  "pelagos:repulsion_cannon",
]);

/** Herramientas y equipo conservados siempre al morir (Checkpoint §1.3). */
export const ALWAYS_KEPT_TOOL_IDS: ReadonlySet<string> = new Set<string>([
  ...HELD_PENALTY_TOOL_IDS,
  PDA_ITEM_ID,
  COMPASS_ITEM_ID,
  SCANNER_HUD_CHIP_ITEM_ID,
  SEA_PROPULSOR_ITEM_ID,
  OXYGEN_TANK_MK1_ITEM_ID,
  OXYGEN_TANK_HC_ITEM_ID,
  OXYGEN_TANK_LIGHT_ITEM_ID,
  OXYGEN_TANK_UHC_ITEM_ID,
  FINS_BASIC_ITEM_ID,
  FINS_ULTRAGLIDE_ITEM_ID,
  FINS_SWIM_CHARGE_ITEM_ID,
  REBREATHER_ITEM_ID,
  RADIATION_HELMET_ITEM_ID,
  RADIATION_SUIT_ITEM_ID,
  RADIATION_GLOVES_ITEM_ID,
  REINFORCED_DIVE_SUIT_ITEM_ID,
  STILLSUIT_ITEM_ID,
]);

/** Objetos de historia (tablillas, enzima, cubos) siempre conservados al morir (§1.3). */
export const ALWAYS_KEPT_STORY_IDS: ReadonlySet<string> = new Set<string>([
  "pelagos:purple_tablet",
  "pelagos:orange_tablet",
  "pelagos:blue_tablet",
  "pelagos:enzyme_42",
  "pelagos:ion_cube",
]);

/** Herramientas recargables por las Aletas de Carga (Swim Charge Fins). */
export const RECHARGEABLE_TOOL_IDS: ReadonlySet<string> = new Set<string>([
  SEA_PROPULSOR_ITEM_ID,
  SCANNER_ITEM_ID,
  HABITAT_BUILDER_ITEM_ID,
  PATHFINDER_ITEM_ID,
  REPAIR_TOOL_ITEM_ID,
  FLASHLIGHT_ITEM_ID,
  LASER_CUTTER_ITEM_ID,
  "pelagos:stasis_rifle",
  "pelagos:propulsion_cannon",
  "pelagos:repulsion_cannon",
]);

export const OXYGEN_TANK_BY_ITEM_ID: ReadonlyMap<string, OxygenTankConfig> = new Map(
  OXYGEN_TANKS.map((tank) => [tank.itemId, tank])
);

export const SWIM_FINS_BY_ITEM_ID: ReadonlyMap<string, FinsConfig> = new Map(
  SWIM_FINS.map((fins) => [fins.itemId, fins])
);

export const GEAR_BY_ITEM_ID: ReadonlyMap<string, AnyGearConfig> = new Map<string, AnyGearConfig>(
  [...OXYGEN_TANKS, ...SWIM_FINS, ...PROPULSORS].map((gear) => [gear.itemId, gear])
);
