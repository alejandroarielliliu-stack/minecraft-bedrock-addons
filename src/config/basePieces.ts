import type { RecipeIngredient } from "./recipesCatalog.js";

export type StructuralPieceCategory =
  | "positive"
  | "compartment"
  | "room"
  | "attachment"
  | "partition";

export interface BaseStructuralPieceSpec {
  readonly blockId: string;
  readonly displayName: string;
  readonly category: StructuralPieceCategory;
  /** Peso estructural exacto (Parte 1A §1.2): positivo refuerza, negativo resta (escalado >100 m). */
  readonly integrityWeight: number;
  /** Radio aproximado de interior habitable en bloques (para detección de jugador y contenedores). */
  readonly interiorRadius: number;
  /** Clase de sala para ACU (`multipurpose` cap 10 / `large_room` cap 20). */
  readonly roomClass?: "multipurpose" | "large_room";
  /** True solo para Mamparos (`pelagos:bulkhead`), que particionan compartimentos contra inundación. */
  readonly isBulkhead?: boolean;
  /** True si es una pieza accesoria/hija montada sobre otro módulo (bloquea desconstruir el padre). */
  readonly isChildAttachment?: boolean;
  readonly ingredients: readonly RecipeIngredient[];
}

/**
 * Catálogo exacto de piezas estructurales de Base, pesos de integridad y materiales 100% reembolsables
 * (Parte 1A §1.2 y §1.4).
 */
export const BASE_STRUCTURAL_PIECES: readonly BaseStructuralPieceSpec[] = [
  // ── Positivos ──────────────────────────────────────────────────────────────
  {
    blockId: "pelagos:reinforcement",
    displayName: "Refuerzo de Casco",
    category: "positive",
    integrityWeight: 7.0,
    interiorRadius: 1,
    isChildAttachment: true,
    ingredients: [
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
    ],
  },
  {
    blockId: "pelagos:bulkhead",
    displayName: "Mamparo Estanco",
    category: "positive",
    integrityWeight: 3.0,
    interiorRadius: 2,
    isBulkhead: true,
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:silicone_rubber", count: 1, label: "Goma Silicona" },
    ],
  },
  {
    blockId: "pelagos:foundation",
    displayName: "Cimiento de Base",
    category: "positive",
    integrityWeight: 2.0,
    interiorRadius: 2,
    ingredients: [
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
      { itemId: "pelagos:lead", count: 2, label: "Plomo" },
    ],
  },

  // ── Compartimentos y Conectores ────────────────────────────────────────────
  {
    blockId: "pelagos:vertical_connector",
    displayName: "Conector Vertical",
    category: "compartment",
    integrityWeight: -0.5,
    interiorRadius: 2,
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
  },
  {
    blockId: "pelagos:compartment_i",
    displayName: "Compartimento I",
    category: "compartment",
    integrityWeight: -1.0,
    interiorRadius: 3,
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
  },
  {
    blockId: "pelagos:compartment_l",
    displayName: "Compartimento L",
    category: "compartment",
    integrityWeight: -1.0,
    interiorRadius: 3,
    ingredients: [{ itemId: "pelagos:titanium", count: 2, label: "Titanio" }],
  },
  {
    blockId: "pelagos:compartment_t",
    displayName: "Compartimento T",
    category: "compartment",
    integrityWeight: -1.0,
    interiorRadius: 3,
    ingredients: [{ itemId: "pelagos:titanium", count: 3, label: "Titanio" }],
  },
  {
    blockId: "pelagos:compartment_x",
    displayName: "Compartimento X",
    category: "compartment",
    integrityWeight: -1.0,
    interiorRadius: 3,
    ingredients: [{ itemId: "pelagos:titanium", count: 3, label: "Titanio" }],
  },
  {
    blockId: "pelagos:glass_compartment_i",
    displayName: "Compartimento de Vidrio I",
    category: "compartment",
    integrityWeight: -2.0,
    interiorRadius: 3,
    ingredients: [{ itemId: "minecraft:glass", count: 2, label: "Vidrio" }],
  },
  {
    blockId: "pelagos:glass_compartment_l",
    displayName: "Compartimento de Vidrio L",
    category: "compartment",
    integrityWeight: -2.0,
    interiorRadius: 3,
    ingredients: [{ itemId: "minecraft:glass", count: 2, label: "Vidrio" }],
  },

  // ── Salas Principales y Anexos ─────────────────────────────────────────────
  {
    blockId: "pelagos:multipurpose_room",
    displayName: "Sala Multiusos",
    category: "room",
    integrityWeight: -1.25,
    interiorRadius: 4,
    roomClass: "multipurpose",
    ingredients: [{ itemId: "pelagos:titanium", count: 6, label: "Titanio" }],
  },
  {
    blockId: "pelagos:large_room",
    displayName: "Sala Grande",
    category: "room",
    integrityWeight: -4.0,
    interiorRadius: 6,
    roomClass: "large_room",
    ingredients: [{ itemId: "pelagos:plasteel_ingot", count: 2, label: "Plastiacero" }],
  },
  {
    blockId: "pelagos:multipurpose_glass_dome",
    displayName: "Cúpula de Vidrio (Multiusos)",
    category: "attachment",
    integrityWeight: -2.0,
    interiorRadius: 3,
    isChildAttachment: true,
    ingredients: [
      { itemId: "pelagos:enameled_glass", count: 2, label: "Vidrio Esmaltado" },
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 1, label: "Litio" },
    ],
  },
  {
    blockId: "pelagos:large_room_glass_dome",
    displayName: "Cúpula de Vidrio (Sala Grande)",
    category: "attachment",
    integrityWeight: -8.0,
    interiorRadius: 5,
    isChildAttachment: true,
    ingredients: [
      { itemId: "pelagos:enameled_glass", count: 4, label: "Vidrio Esmaltado" },
      { itemId: "pelagos:titanium", count: 4, label: "Titanio" },
      { itemId: "pelagos:lithium", count: 2, label: "Litio" },
    ],
  },
  {
    blockId: "pelagos:moonpool",
    displayName: "Moonpool",
    category: "room",
    integrityWeight: -5.0,
    interiorRadius: 5,
    roomClass: "multipurpose",
    ingredients: [
      { itemId: "pelagos:titanium_ingot", count: 2, label: "Lingote Titanio" },
      { itemId: "pelagos:lubricant", count: 1, label: "Lubricante" },
      { itemId: "pelagos:lead", count: 2, label: "Plomo" },
    ],
  },
  {
    blockId: "pelagos:scanner_room",
    displayName: "Sala de Escáner",
    category: "room",
    integrityWeight: -1.0,
    interiorRadius: 4,
    roomClass: "multipurpose",
    ingredients: [
      { itemId: "pelagos:titanium", count: 5, label: "Titanio" },
      { itemId: "minecraft:copper_ingot", count: 2, label: "Cobre" },
      { itemId: "minecraft:gold_ingot", count: 1, label: "Oro" },
      { itemId: "pelagos:table_coral_sample", count: 1, label: "Coral Mesa" },
    ],
  },
  {
    blockId: "pelagos:observatory",
    displayName: "Observatorio",
    category: "room",
    integrityWeight: -3.0,
    interiorRadius: 3,
    ingredients: [
      { itemId: "pelagos:enameled_glass", count: 2, label: "Vidrio Esmaltado" },
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
    ],
  },
  {
    blockId: "pelagos:base_hatch",
    displayName: "Escotilla de Base",
    category: "attachment",
    integrityWeight: -1.0,
    interiorRadius: 2,
    isChildAttachment: true,
    ingredients: [
      { itemId: "minecraft:quartz", count: 1, label: "Cuarzo" },
      { itemId: "pelagos:titanium", count: 2, label: "Titanio" },
    ],
  },
  {
    blockId: "pelagos:base_window",
    displayName: "Ventana de Base",
    category: "attachment",
    integrityWeight: -1.0,
    interiorRadius: 1,
    isChildAttachment: true,
    ingredients: [{ itemId: "minecraft:glass", count: 1, label: "Vidrio" }],
  },
  {
    blockId: "pelagos:water_filtration_machine",
    displayName: "Filtradora de Agua",
    category: "attachment",
    integrityWeight: -1.0,
    interiorRadius: 1,
    isChildAttachment: true,
    ingredients: [
      { itemId: "pelagos:titanium", count: 3, label: "Titanio" },
      { itemId: "pelagos:copper_wire", count: 1, label: "Cable Cobre" },
      { itemId: "pelagos:aerogel", count: 1, label: "Aerogel" },
    ],
  },
  {
    blockId: "pelagos:partition",
    displayName: "Partición Interior",
    category: "partition",
    integrityWeight: 0.0,
    interiorRadius: 1,
    isChildAttachment: true,
    ingredients: [{ itemId: "pelagos:titanium", count: 1, label: "Titanio" }],
  },
  {
    blockId: "pelagos:partition_door",
    displayName: "Puerta de Partición",
    category: "partition",
    integrityWeight: 0.0,
    interiorRadius: 1,
    isChildAttachment: true,
    ingredients: [
      { itemId: "pelagos:titanium", count: 1, label: "Titanio" },
      { itemId: "minecraft:quartz", count: 1, label: "Cuarzo" },
    ],
  },
];

export const BASE_PIECE_BY_BLOCK_ID: ReadonlyMap<string, BaseStructuralPieceSpec> = new Map(
  BASE_STRUCTURAL_PIECES.map((p) => [p.blockId, p])
);

/** Bloques interiores considerados hijos dependientes al intentar desconstruir una sala (§1.4). */
export const DEPENDENT_INTERIOR_BLOCK_IDS: ReadonlySet<string> = new Set<string>([
  "pelagos:fabricator",
  "pelagos:modification_station",
  "pelagos:radio_console",
  "pelagos:medkit_fabricator",
  "pelagos:bioreactor",
  "pelagos:nuclear_reactor",
  "pelagos:nuclear_waste_disposal",
  "pelagos:water_filtration_machine",
  "pelagos:acu_core",
  "pelagos:interior_growbed",
  "pelagos:plant_pot",
  "pelagos:chair",
  "pelagos:bench",
  "pelagos:bed",
  "pelagos:desk",
  "pelagos:trash_can",
  "pelagos:battery_charger",
  "pelagos:power_cell_charger",
  "pelagos:vehicle_upgrade_console",
  "pelagos:coffee_machine",
  "pelagos:vending_machine",
  "pelagos:standing_locker",
  "pelagos:wall_locker",
  "pelagos:small_aquarium",
  "pelagos:wall_sign",
  "pelagos:partition",
  "pelagos:partition_door",
  "pelagos:base_window",
  "pelagos:base_hatch",
  "pelagos:reinforcement",
  "pelagos:multipurpose_glass_dome",
  "pelagos:large_room_glass_dome",
]);
