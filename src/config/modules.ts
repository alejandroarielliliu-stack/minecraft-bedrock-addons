import type { DepthZoneId } from "./zones.js";

export type BaseModuleCategory = "corridor" | "room" | "access" | "power" | "utility";

export interface ModuleResourceCost {
  /** Identificador de ítem en Bedrock (vanilla o custom). */
  readonly itemId: string;
  readonly displayName: string;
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
   * Identificador futuro de plantilla `.mcstructure` en `packs/behavior_pack/structures/`.
   * En Hito 2 Parte 2 se construye con un módulo modular de cobre + vidrio fácil de reemplazar.
   */
  readonly structureId: string;
  /** Dimensiones exteriores en bloques para validar espacio libre. */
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

export const HABITAT_CORE_MODULE_ID = "habitat_core";

export const BASE_MODULES: readonly BaseModuleConfig[] = [
  {
    id: HABITAT_CORE_MODULE_ID,
    displayName: "Módulo Hábitat Submarino (5×5×5)",
    description:
      "Cámara estanca de cobre y vidrio con interior seco, iluminación y escotilla hermética. Recarga O2 y anula la presión de Zona 2.",
    category: "room",
    structureId: "pelagos:base_habitat_core",
    dimensions: { width: 5, height: 5, length: 5 },
    hullIntegrityDelta: 0,
    powerDelta: 0,
    providesOxygen: true,
    allowedZones: ["zone_1_shallows", "zone_2_twilight"],
    costs: [
      { itemId: "minecraft:copper_ingot", displayName: "Lingote de cobre", amount: 6 },
      { itemId: "minecraft:glass", displayName: "Vidrio", amount: 6 },
      { itemId: "pelagos:corallite_titanium", displayName: "Titanio Coralino", amount: 2 },
    ],
    uiIconPath: "textures/blocks/pelagos_airlock_hatch",
  },
] as const;

export const BASE_MODULE_BY_ID: ReadonlyMap<string, BaseModuleConfig> = new Map(
  BASE_MODULES.map((module) => [module.id, module])
);
