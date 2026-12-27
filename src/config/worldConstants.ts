/**
 * Constantes globales deterministas de Parte 2 §3.2 (Ciclo Solar, Aurora, Sunbeam, ACU, Neptuno).
 */

export const TICKS_PER_SECOND = 20;

// ── Ciclo Día / Noche y Eclipses ──────────────────────────────────────────────
export const DAY_CYCLE_SECONDS = 20 * 60; // 20 minutos (1200 s)
export const DAY_PHASE_SECONDS = 15 * 60; // 15 min de día (900 s)
export const NIGHT_PHASE_SECONDS = 5 * 60; // 5 min de noche (300 s)
export const ECLIPSE_MIN_DURATION_SECONDS = 10;
export const ECLIPSE_MAX_DURATION_SECONDS = 20;

// ── Evento Aurora ─────────────────────────────────────────────────────────────
export const AURORA_EXPLOSION_MIN_SECONDS = 46 * 60; // 46 min
export const AURORA_EXPLOSION_MAX_SECONDS = 80 * 60; // 80 min
export const AURORA_RADIATION_RADIUS_METERS = 940;
export const AURORA_RADIATION_DAMAGE_SUBNAUTICA = 4; // 4 daño cada 3 s
export const AURORA_RADIATION_INTERVAL_SECONDS = 3;
export const AURORA_REACTOR_LEAK_COUNT = 10;
export const AURORA_RADIATION_CLEAR_MIN_SECONDS = 2 * DAY_CYCLE_SECONDS; // 2 días (40 min)
export const AURORA_RADIATION_CLEAR_MAX_SECONDS = 3 * DAY_CYCLE_SECONDS; // 3 días (60 min)

/** 4 puertas exactas con teclado numérico en la Aurora (§3.2). */
export interface AuroraKeypadDoorDef {
  readonly doorId: string;
  readonly label: string;
  readonly code: string;
}

export const AURORA_KEYPAD_DOORS: readonly AuroraKeypadDoorDef[] = [
  { doorId: "cargo_bay", label: "Bahía de Carga", code: "1454" },
  { doorId: "cabin_1", label: "Camarote 1", code: "1869" },
  { doorId: "captains_quarters", label: "Camarote del Capitán", code: "2679" },
  { doorId: "robotics_lab", label: "Laboratorio / Bahía P.R.A.W.N.", code: "6483" },
];

export const AURORA_VALID_CODES: ReadonlyMap<string, AuroraKeypadDoorDef> = new Map(
  AURORA_KEYPAD_DOORS.map((d) => [d.code, d])
);

// ── Evento Sunbeam ────────────────────────────────────────────────────────────
export const SUNBEAM_COUNTDOWN_SECONDS = 40 * 60; // 40 min
export const SUNBEAM_NEAR_SITE_RADIUS = 160;

// ── Unidad de Contención Alienígena (ACU) ─────────────────────────────────────
export const ACU_HATCH_MIN_SECONDS = 1 * DAY_CYCLE_SECONDS; // 1 día (20 min)
export const ACU_HATCH_MAX_SECONDS = 3 * DAY_CYCLE_SECONDS; // 3 días (60 min)
export const ACU_CAP_MULTIPURPOSE = 10;
export const ACU_CAP_LARGE_ROOM = 20;
export const ACU_BREED_INTERVAL_SECONDS = 10 * 60; // 10 min

// ── Cohete Neptuno (5 etapas secuenciales) ────────────────────────────────────
export interface NeptuneStageDef {
  readonly stage: number;
  readonly name: string;
  readonly costs: readonly { readonly itemId: string; readonly displayName: string; readonly amount: number }[];
}

export const NEPTUNE_STAGES: readonly NeptuneStageDef[] = [
  {
    stage: 1,
    name: "Etapa 1: Plataforma de Lanzamiento",
    costs: [
      { itemId: "pelagos:titanium", displayName: "Titanio", amount: 8 },
      { itemId: "pelagos:lead", displayName: "Plomo", amount: 4 },
    ],
  },
  {
    stage: 2,
    name: "Etapa 2: Torre de Soporte",
    costs: [
      { itemId: "pelagos:titanium", displayName: "Titanio", amount: 8 },
      { itemId: "pelagos:lithium", displayName: "Litio", amount: 4 },
      { itemId: "minecraft:copper_ingot", displayName: "Cobre", amount: 4 },
    ],
  },
  {
    stage: 3,
    name: "Etapa 3: Propulsores (Boosters)",
    costs: [
      { itemId: "pelagos:titanium", displayName: "Titanio", amount: 6 },
      { itemId: "pelagos:lithium", displayName: "Litio", amount: 4 },
      { itemId: "pelagos:silver", displayName: "Plata", amount: 4 },
    ],
  },
  {
    stage: 4,
    name: "Etapa 4: Reserva de Combustible",
    costs: [
      { itemId: "pelagos:kyanite", displayName: "Cianita", amount: 4 },
      { itemId: "pelagos:cave_sulfur", displayName: "Azufre de Cueva", amount: 4 },
      { itemId: "minecraft:raw_gold", displayName: "Oro", amount: 4 },
    ],
  },
  {
    stage: 5,
    name: "Etapa 5: Cabina de Comando",
    costs: [
      { itemId: "pelagos:ion_cube", displayName: "Cubo de Iones", amount: 2 },
      { itemId: "pelagos:stalker_tooth", displayName: "Diente de Stalker", amount: 2 },
      { itemId: "minecraft:glass", displayName: "Vidrio", amount: 6 },
    ],
  },
];
