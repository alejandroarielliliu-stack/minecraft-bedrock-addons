import type { Vector3 } from "@minecraft/server";
import { SEA_LEVEL_Y } from "./zones.js";

export type PoiCategory = "lifepod" | "degasi" | "story" | "aurora";

export interface ReferenceCoordinatePoi {
  readonly id: string;
  readonly name: string;
  readonly category: PoiCategory;
  /** Coordenadas de referencia Subnautica (X, Y relativo al mar, Z). */
  readonly refCoord: Vector3;
  readonly defaultColor: string;
  readonly description: string;
}

export interface RadioMilestoneSpec {
  readonly id: string;
  readonly title: string;
  readonly sender: string;
  readonly body: string;
  /** Hito disparador: tiempo en segundos jugados o evento explícito. */
  readonly unlockAfterSeconds?: number;
  readonly unlockOnRepair?: boolean;
  readonly unlockOnCraftItemId?: string;
  readonly unlockDepthMeters?: number;
  /** POI/baliza activada automáticamente al reproducir el mensaje. */
  readonly unlocksPoiId?: string;
  /** Si true, inicia la cuenta regresiva del Sunbeam (40 min en worldEvents.ts). */
  readonly triggersSunbeamCountdown?: boolean;
}

/**
 * Coordenadas exactas de referencia (Bloque 3 §1.2).
 * Se transforman dinámicamente al mapa actual usando `scaleReferenceCoord`
 * (compatible tanto con escala vanilla 1:5 como con mapa 1:1).
 */
export const REFERENCE_POIS: readonly ReferenceCoordinatePoi[] = [
  // ── Cápsulas Salvavidas (LP2..LP19) ────────────────────────────────────────
  {
    id: "lp3",
    name: "Cápsula Salvavidas 3",
    category: "lifepod",
    refCoord: { x: -25, y: -20, z: 403 },
    defaultColor: "§b",
    description: "Bosque de Algas — Señal de baliza dañada (Seaglide).",
  },
  {
    id: "lp17",
    name: "Cápsula Salvavidas 17",
    category: "lifepod",
    refCoord: { x: -513, y: -95, z: -43 },
    defaultColor: "§b",
    description: "Mesetas Herbosas — Cerca de entrada a cueva Jellyshroom.",
  },
  {
    id: "lp6",
    name: "Cápsula Salvavidas 6",
    category: "lifepod",
    refCoord: { x: 362, y: -109, z: 305 },
    defaultColor: "§b",
    description: "Mesetas Herbosas Este — Pasajeros Alterra.",
  },
  {
    id: "lp4",
    name: "Cápsula Salvavidas 4",
    category: "lifepod",
    refCoord: { x: 705, y: -4, z: 161 },
    defaultColor: "§b",
    description: "Zona de Impacto — Flotando boca abajo cerca de la Aurora.",
  },
  {
    id: "lp13",
    name: "Cápsula Salvavidas 13",
    category: "lifepod",
    refCoord: { x: -919, y: -179, z: 502 },
    defaultColor: "§b",
    description: "Bosque de Hongos Noroeste — Emisario Khasar.",
  },
  {
    id: "lp7",
    name: "Cápsula Salvavidas 7",
    category: "lifepod",
    refCoord: { x: -64, y: -179, z: -1048 },
    defaultColor: "§b",
    description: "Riscos — Fabricador averiado.",
  },
  {
    id: "lp12",
    name: "Cápsula Salvavidas 12",
    category: "lifepod",
    refCoord: { x: -1109, y: -271, z: -556 },
    defaultColor: "§b",
    description: "Zona de Bulbos — Oficial Médico (síntomas Kharaa).",
  },
  {
    id: "lp19",
    name: "Cápsula Salvavidas 19",
    category: "lifepod",
    refCoord: { x: -820, y: -295, z: -875 },
    defaultColor: "§b",
    description: "Arrecife Disperso — Oficial Keen (punto de encuentro Isla Flotante).",
  },
  {
    id: "lp2",
    name: "Cápsula Salvavidas 2",
    category: "lifepod",
    refCoord: { x: -490, y: -500, z: 1333 },
    defaultColor: "§b",
    description: "Zona de Algas Sangrientas Norte — CTO Yu (500 m).",
  },

  // ── Bases Degasi ───────────────────────────────────────────────────────────
  {
    id: "degasi_island_west",
    name: "Base Degasi — Isla Flotante (Oeste)",
    category: "degasi",
    refCoord: { x: -800, y: 80, z: -1055 },
    defaultColor: "§a",
    description: "Observatorio occidental en la cima de la Isla Flotante.",
  },
  {
    id: "degasi_island_center",
    name: "Base Degasi — Isla Flotante (Central)",
    category: "degasi",
    refCoord: { x: -760, y: 15, z: -1115 },
    defaultColor: "§a",
    description: "Hábitat principal en tierra firme (cultivos y Macetero Interior).",
  },
  {
    id: "degasi_island_east",
    name: "Base Degasi — Isla Flotante (Este)",
    category: "degasi",
    refCoord: { x: -705, y: 80, z: -1165 },
    defaultColor: "§a",
    description: "Observatorio oriental de la Isla Flotante.",
  },
  {
    id: "degasi_jellyshroom",
    name: "Base Degasi — Jellyshroom (250 m)",
    category: "degasi",
    refCoord: { x: 112.8, y: -264.6, z: -359.9 },
    defaultColor: "§d",
    description: "Base submarina a 250 m — Purificadora de Agua y Estación de Modificaciones.",
  },
  {
    id: "degasi_deep_grand_reef",
    name: "Base Degasi — Deep Grand Reef (500 m)",
    category: "degasi",
    refCoord: { x: -680, y: -515, z: -941 },
    defaultColor: "§5",
    description: "Última base Degasi a 500 m — Tablilla Naranja y ACU.",
  },

  // ── Otros Hitos Clave ──────────────────────────────────────────────────────
  {
    id: "pcf_facility",
    name: "Instalación de Contención Primaria (PCF)",
    category: "story",
    refCoord: { x: 200, y: -1440, z: -222 },
    defaultColor: "§2",
    description: "Lagos de Lava — Enzima 42 y red de Arcos Teletransportadores.",
  },
  {
    id: "aurora_radiation",
    name: "Aurora — Centro de Radiación (r=940 m)",
    category: "aurora",
    refCoord: { x: 1040, y: 0, z: -160 },
    defaultColor: "§e",
    description: "Núcleo del reactor de la Aurora (radio de radiación 940 m).",
  },
];

export const REFERENCE_POI_BY_ID: ReadonlyMap<string, ReferenceCoordinatePoi> = new Map(
  REFERENCE_POIS.map((p) => [p.id, p])
);

/**
 * Mensajes de Radio por hitos (Bloque 3 §1.2).
 */
export const RADIO_MILESTONES: readonly RadioMilestoneSpec[] = [
  {
    id: "radio_lp3",
    title: "Señal de socorro: Cápsula 3",
    sender: "Cápsula Salvavidas 3",
    body: "Nuestro impulsor Seaglide falló en el Bosque de Algas. Coordenadas cargadas en tu PDA.",
    unlockOnRepair: true,
    unlockAfterSeconds: 60,
    unlocksPoiId: "lp3",
  },
  {
    id: "radio_lp17",
    title: "Señal de socorro: Cápsula 17",
    sender: "Cápsula Salvavidas 17 (Ozzy)",
    body: "Estamos hundidos cerca de una gran caverna de hongos luminosos. ¡Enviando posición!",
    unlockAfterSeconds: 240,
    unlocksPoiId: "lp17",
  },
  {
    id: "radio_lp6",
    title: "Transmisión automática: Cápsula 6",
    sender: "Cápsula Salvavidas 6",
    body: "El sistema de flotación falló a 109 m. Revisa radiación antes de acercarte a la Aurora.",
    unlockAfterSeconds: 420,
    unlocksPoiId: "lp6",
  },
  {
    id: "radio_aurora_alert",
    title: "Alerta de Reactor — Aurora",
    sender: "Sede Alterra / Aurora",
    body: "Fuga de radiación detectada en el centro de la Aurora (X=1040, Z=-160, radio 940 m). Fabrica el Traje de Radiación.",
    unlockAfterSeconds: 540,
    unlocksPoiId: "aurora_radiation",
  },
  {
    id: "radio_lp4",
    title: "Baliza de emergencia: Cápsula 4",
    sender: "Cápsula Salvavidas 4",
    body: "Aterrizamos junto al casco de la Aurora. Señuelo de Criaturas activado.",
    unlockAfterSeconds: 660,
    unlocksPoiId: "lp4",
  },
  {
    id: "radio_lp13",
    title: "Última transmisión: Cápsula 13",
    sender: "Emisario Khasar (LP13)",
    body: "Bosque de Hongos a 179 m. Coordenadas transferidas a la PDA.",
    unlockAfterSeconds: 840,
    unlocksPoiId: "lp13",
  },
  {
    id: "radio_lp19_keen",
    title: "Punto de encuentro: Oficial Keen (LP19)",
    sender: "Segundo Oficial Keen",
    body: "Abandonando Cápsula 19 hacia tierra firme al suroeste (Isla Flotante). Posición cargada.",
    unlockAfterSeconds: 1020,
    unlockDepthMeters: 90,
    unlocksPoiId: "lp19",
  },
  {
    id: "radio_degasi_island",
    title: "PDA Degasi interceptada: Isla Flotante",
    sender: "Tripulación Degasi",
    body: "Encontramos flora comestible y terreno seco en la Isla Flotante (-760, 15, -1115).",
    unlockAfterSeconds: 1140,
    unlocksPoiId: "degasi_island_center",
  },
  {
    id: "radio_sunbeam_landing",
    title: "Rescate entrante: Nave Sunbeam (40 min)",
    sender: "Capitán Avery Quinn (Sunbeam)",
    body: "¡4546B, te recibimos! Iniciamos descenso de rescate en 40 minutos. Mantente atento a la plataforma costera.",
    unlockAfterSeconds: 1320,
    triggersSunbeamCountdown: true,
  },
  {
    id: "radio_degasi_jellyshroom",
    title: "Registro Degasi: Base Jellyshroom (250 m)",
    sender: "Bart Torgal (Degasi)",
    body: "Nos trasladamos bajo tierra a 250 m para evitar tormentas. Coordenadas enviadas.",
    unlockAfterSeconds: 1500,
    unlocksPoiId: "degasi_jellyshroom",
  },
  {
    id: "radio_lp7",
    title: "Baliza débil: Cápsula 7",
    sender: "Cápsula Salvavidas 7",
    body: "Nuestro Fabricador solo produce piezas defectuosas. Posición estimada en los Riscos.",
    unlockAfterSeconds: 1680,
    unlocksPoiId: "lp7",
  },
  {
    id: "radio_lp12",
    title: "Emergencia médica: Cápsula 12",
    sender: "Oficial Médico Danby",
    body: "271 m en Zona de Bulbos. Presento síntomas cutáneos de infección bacteriana.",
    unlockAfterSeconds: 1860,
    unlocksPoiId: "lp12",
  },
  {
    id: "radio_degasi_500m",
    title: "Último registro Degasi: Deep Grand Reef (500 m)",
    sender: "Marguerit / Paul Torgal",
    body: "Hábitat profundo a 500 m bajo ataque. Requiere precaución extrema.",
    unlockAfterSeconds: 2040,
    unlocksPoiId: "degasi_deep_grand_reef",
  },
  {
    id: "radio_lp2",
    title: "Señal abisal: Cápsula 2 (500 m)",
    sender: "CTO Yu (LP2)",
    body: "Atrapados a 500 m en Zona de Algas Sangrientas cerca de una entrada al Río Perdido.",
    unlockAfterSeconds: 2220,
    unlockDepthMeters: 160,
    unlocksPoiId: "lp2",
  },
  {
    id: "radio_pcf_trace",
    title: "Lectura alienígena: Instalación PCF",
    sender: "Base de Datos QEP / Alien",
    body: "Fuente energética masiva detectada en la zona volcánica profunda (200, -1440, -222).",
    unlockAfterSeconds: 2520,
    unlockDepthMeters: 200,
    unlocksPoiId: "pcf_facility",
  },
];

/**
 * Escala una coordenada de referencia Subnautica al mundo de Bedrock actual.
 * - `horizontalScale`: 1.0 para mapa 1:1, o menor (ej. 0.5) si el usuario compacta distancias.
 * - `depthMetersPerBlock`: usa el mismo divisor vertical que `zones.ts` (por defecto 5 m/bloque).
 */
export function scaleReferenceCoord(
  ref: Vector3,
  originOffset: Vector3 = { x: 0, y: 0, z: 0 },
  horizontalScale = 1.0,
  depthMetersPerBlock = 5
): Vector3 {
  const scaledX = Math.round(originOffset.x + ref.x * horizontalScale);
  const scaledZ = Math.round(originOffset.z + ref.z * horizontalScale);
  const scaledY =
    ref.y <= 0
      ? Math.max(-60, Math.round(SEA_LEVEL_Y + ref.y / Math.max(1, depthMetersPerBlock)))
      : Math.min(319, Math.round(SEA_LEVEL_Y + ref.y / Math.max(1, depthMetersPerBlock)));
  return { x: scaledX, y: scaledY, z: scaledZ };
}
