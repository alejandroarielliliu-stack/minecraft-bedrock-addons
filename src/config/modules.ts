import type { DepthZoneId } from "./zones.js";

export type BaseModuleCategory = "corridor" | "room" | "access" | "power" | "utility";

export interface ModuleResourceCost {
  /** Identificador de ítem en Bedrock (vanilla o custom). */
  readonly itemId: string;
  readonly amount: number;
}

export interface ModuleDimensions {
  readonly width: number;
  readonly height: number;
  readonly length: number;
}

export interface BaseModuleConfig {
  /** ID interno del módulo en el sistema constructor. */
  readonly id: string;
  readonly displayName: string;
  readonly description: string;
  readonly category: BaseModuleCategory;
  /**
   * Identificador de la estructura en `packs/behavior_pack/structures/`.
   * Ejemplo: `pelagos:base_corridor_i` -> `structures/pelagos/base_corridor_i.mcstructure`
   */
  readonly structureId: string;
  /** Dimensiones aproximadas en bloques para validar espacio libre. */
  readonly dimensions: ModuleDimensions;
  /** Cambio en la integridad estructural del casco al instalar este módulo. */
  readonly hullIntegrityDelta: number;
  /** Generación (+) o consumo (-) de energía base. */
  readonly powerDelta: number;
  /** Si el interior cuenta como cámara presurizada/con oxígeno respirable. */
  readonly providesOxygen: boolean;
  /** Zonas de profundidad permitidas para construir el módulo. */
  readonly allowedZones: readonly DepthZoneId[];
  /** Materiales requeridos en el inventario del jugador. */
  readonly costs: readonly ModuleResourceCost[];
  /** Ruta de icono opcional en el Resource Pack para la UI (`ActionFormData`). */
  readonly uiIconPath?: string;
}

export const BASE_MODULES: readonly BaseModuleConfig[] = [
  {
    id: "corridor_i",
    displayName: "Compartimento Tubular",
    description: "Módulo básico presurizado para conectar secciones de la base.",
    category: "corridor",
    structureId: "pelagos:base_corridor_i",
    dimensions: { width: 5, height: 5, length: 7 },
    hullIntegrityDelta: -1.0,
    powerDelta: -0.5,
    providesOxygen: true,
    allowedZones: ["zone_1_shallows", "zone_2_twilight"],
    costs: [
      { itemId: "minecraft:copper_ingot", amount: 4 },
      { itemId: "minecraft:glass", amount: 2 },
    ],
  },
  {
    id: "hatch",
    displayName: "Escotilla Estanca",
    description: "Entrada hermética para acceder a la base desde el exterior.",
    category: "access",
    structureId: "pelagos:base_hatch",
    dimensions: { width: 3, height: 3, length: 2 },
    hullIntegrityDelta: -0.5,
    powerDelta: 0,
    providesOxygen: false,
    allowedZones: ["zone_1_shallows", "zone_2_twilight"],
    costs: [
      { itemId: "minecraft:copper_ingot", amount: 2 },
      { itemId: "minecraft:iron_ingot", amount: 2 },
    ],
  },
  {
    id: "multipurpose_room",
    displayName: "Módulo Hábitat Central",
    description: "Cámara principal amplia para almacenamiento, fabricación y recarga de O2.",
    category: "room",
    structureId: "pelagos:base_multipurpose_room",
    dimensions: { width: 7, height: 5, length: 7 },
    hullIntegrityDelta: -2.0,
    powerDelta: -1.0,
    providesOxygen: true,
    allowedZones: ["zone_1_shallows", "zone_2_twilight"],
    costs: [
      { itemId: "minecraft:copper_ingot", amount: 8 },
      { itemId: "minecraft:iron_ingot", amount: 6 },
      { itemId: "minecraft:glass", amount: 6 },
    ],
  },
  {
    id: "solar_panel",
    displayName: "Colector Solar Marino",
    description: "Genera energía constante en Zona 1 cerca de la superficie.",
    category: "power",
    structureId: "pelagos:base_solar_panel",
    dimensions: { width: 3, height: 2, length: 3 },
    hullIntegrityDelta: 0,
    powerDelta: 5.0,
    providesOxygen: false,
    allowedZones: ["zone_1_shallows"],
    costs: [
      { itemId: "minecraft:copper_ingot", amount: 4 },
      { itemId: "minecraft:quartz", amount: 2 },
      { itemId: "minecraft:glass", amount: 2 },
    ],
  },
] as const;

export const BASE_MODULE_BY_ID: ReadonlyMap<string, BaseModuleConfig> = new Map(
  BASE_MODULES.map((module) => [module.id, module])
);
