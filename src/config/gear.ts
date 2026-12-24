export type GearCategory = "oxygen_tank" | "fins" | "propulsor";

export type GearSlot = "chest" | "feet" | "mainhand" | "offhand";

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
  /** Capacidad adicional de oxígeno en segundos sobre la reserva pulmonar base. */
  readonly bonusOxygenSeconds: number;
  /** Nivel máximo de presión que tolera el tanque. */
  readonly pressureProtectionTier: number;
  /** Factor de velocidad al nadar por peso (1.0 = sin penalización). */
  readonly swimSpeedPenalty: number;
}

export interface FinsConfig extends BaseGearConfig {
  readonly category: "fins";
  readonly slot: "feet";
  /** Multiplicador aplicado sobre el atributo `minecraft:underwater_movement`. */
  readonly swimSpeedMultiplier: number;
  /** Amplificador del efecto `speed` bajo el agua (0 = Velocidad I, 1 = Velocidad II). */
  readonly waterSpeedEffectAmplifier: number;
  /** Reducción porcentual de consumo de oxígeno al nadar (0.0 a 1.0). */
  readonly oxygenEfficiencyBonus: number;
}

export interface PropulsorConfig extends BaseGearConfig {
  readonly category: "propulsor";
  readonly slot: "mainhand" | "offhand";
  readonly thrustPower: number;
  readonly maxBatterySeconds: number;
  readonly batteryDrainPerSecond: number;
  readonly hasHeadlight: boolean;
}

export type AnyGearConfig = OxygenTankConfig | FinsConfig | PropulsorConfig;

export const PELAGOS_NAMESPACE = "pelagos";
/** Reserva pulmonar nativa de Minecraft Bedrock (10 burbujas vanilla = 15 s). */
export const BASE_LUNG_OXYGEN_SECONDS = 15;

export const OXYGEN_TANK_MK1_ITEM_ID = "pelagos:oxygen_tank_mk1";
export const FINS_BASIC_ITEM_ID = "pelagos:fins_basic";
export const FLARE_ITEM_ID = "pelagos:flare";
export const SEA_PROPULSOR_ITEM_ID = "pelagos:sea_propulsor";
export const HABITAT_BUILDER_ITEM_ID = "pelagos:habitat_builder";
export const AIRLOCK_HATCH_BLOCK_ID = "pelagos:airlock_hatch";

export const OXYGEN_TANKS: readonly OxygenTankConfig[] = [
  {
    itemId: OXYGEN_TANK_MK1_ITEM_ID,
    displayName: "Tanque de O2 Mk1",
    shortTag: "Mk1",
    category: "oxygen_tank",
    slot: "chest",
    tier: 1,
    bonusOxygenSeconds: 75, // 75s de tanque Mk1 + 15s burbujas vanilla = 90s totales
    pressureProtectionTier: 1, // Anula presión de Zona 2 (Y=41..25)
    swimSpeedPenalty: 1.0,
  },
] as const;

export const SWIM_FINS: readonly FinsConfig[] = [
  {
    itemId: FINS_BASIC_ITEM_ID,
    displayName: "Aletas Básicas",
    category: "fins",
    slot: "feet",
    tier: 1,
    swimSpeedMultiplier: 2.2,
    waterSpeedEffectAmplifier: 1,
    oxygenEfficiencyBonus: 0.1,
  },
] as const;

/** Impulsor submarino manual activo en Hito 2. */
export const PROPULSORS: readonly PropulsorConfig[] = [
  {
    itemId: SEA_PROPULSOR_ITEM_ID,
    displayName: "Impulsor Manual",
    category: "propulsor",
    slot: "mainhand",
    tier: 1,
    thrustPower: 0.62,
    maxBatterySeconds: 240,
    batteryDrainPerSecond: 1.0,
    hasHeadlight: false,
  },
] as const;

export const OXYGEN_TANK_BY_ITEM_ID: ReadonlyMap<string, OxygenTankConfig> = new Map(
  OXYGEN_TANKS.map((tank) => [tank.itemId, tank])
);

export const SWIM_FINS_BY_ITEM_ID: ReadonlyMap<string, FinsConfig> = new Map(
  SWIM_FINS.map((fins) => [fins.itemId, fins])
);

export const GEAR_BY_ITEM_ID: ReadonlyMap<string, AnyGearConfig> = new Map<string, AnyGearConfig>(
  [...OXYGEN_TANKS, ...SWIM_FINS, ...PROPULSORS].map((gear) => [gear.itemId, gear])
);
