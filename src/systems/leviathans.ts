import { SEA_LEVEL_Y } from "../config/zones.js";
import { tryGetBlock } from "../core/playerContext.js";
import {
  type Dimension,
  type Entity,
  EntityComponentTypes,
  EntityDamageCause,
  Player,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import {
  getPlayerBiomeOverride,
  setPlayerBiomeOverride,
  type PelagosBiomeId,
} from "../config/biomes.js";
import {
  PelagosBridge,
  type ActiveCreatureDecoy,
  type VehicleKind,
} from "../contracts/part1Bridge.js";
import { clamp, distance3D, normalizeVector3, subnauticaHpToEntityHp } from "../core/mathUtils.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { GameModeManager } from "./gameModes.js";

// ── Entity IDs (Parte 1B §2) ──────────────────────────────────────────────────
export const REAPER_LEVIATHAN_ENTITY_ID = "pelagos:reaper_leviathan";
export const GHOST_LEVIATHAN_ADULT_ENTITY_ID = "pelagos:ghost_leviathan_adult";
export const GHOST_LEVIATHAN_JUVENILE_ENTITY_ID = "pelagos:ghost_leviathan_juvenile";
export const SEA_DRAGON_LEVIATHAN_ENTITY_ID = "pelagos:sea_dragon_leviathan";
export const SEA_TREADER_ENTITY_ID = "pelagos:sea_treader";

const FIXED_ROSTER_SHARD_PREFIX = "pelagos:leviathan_roster_v1";
const OVERWORLD_ID = "minecraft:overworld";

// ── Constantes exactas Parte 1B §2 ────────────────────────────────────────────
export const REAPER_MAX_HP = 5000;
export const REAPER_PLAYER_DAMAGE = 80;
export const REAPER_INSTANT_KILL_HP_THRESHOLD = 80;
export const REAPER_SEAMOTH_GRAB_MIN_PCT = 40;
export const REAPER_SEAMOTH_GRAB_MAX_PCT = 60;
export const REAPER_PRAWN_GRAB_MIN_PCT = 20;
export const REAPER_PRAWN_GRAB_MAX_PCT = 30;
export const REAPER_LOS_RANGE_M = 42;
export const REAPER_AGGRO_MEMORY_SECONDS = 4;

export const GHOST_MAX_HP = 8000;
export const GHOST_ADULT_DAMAGE = {
  player: 84,
  seamothPercent: 42,
  cyclops: 250,
} as const;
export const GHOST_JUVENILE_DAMAGE = {
  player: 55,
  seamothPercent: 27,
  cyclops: 220,
} as const;

export const VOID_FIRST_SPAWN_SECONDS = 3;
export const VOID_REINFORCE_MIN_SECONDS = 30;
export const VOID_REINFORCE_MAX_SECONDS = 40;
export const VOID_MAX_ACTIVE_GHOSTS = 3;

export const SEA_DRAGON_MAX_HP = 5000;
export const SEA_DRAGON_BITE_DAMAGE = 100; // Instant-kill jugador
export const SEA_DRAGON_CLAW_PLAYER_DAMAGE = 40;
export const SEA_DRAGON_CLAW_CYCLOPS_DAMAGE = 250;
export const SEA_DRAGON_FIREBALL_PLAYER_MIN = 12;
export const SEA_DRAGON_FIREBALL_PLAYER_MAX = 72;
export const SEA_DRAGON_FIREBALL_CYCLOPS_DAMAGE = 500;

export const SEA_TREADER_MAX_HP = 3000;
export const SEA_TREADER_KICK_DAMAGE = 40;
export const SEA_TREADER_SHALE_INTERVAL_SECONDS = 6;

export type FixedLeviathanKind = "reaper" | "ghost_adult" | "ghost_juvenile" | "sea_dragon";

export interface FixedLeviathanRecord {
  readonly id: string;
  readonly kind: FixedLeviathanKind;
  readonly entityTypeId: string;
  readonly biomeId: PelagosBiomeId;
  readonly homeLocation: Vector3;
  alive: boolean;
}

export interface FixedRosterSummary {
  readonly reaper: { readonly alive: number; readonly total: number };
  readonly ghostAdult: { readonly alive: number; readonly total: number };
  readonly ghostJuvenile: { readonly alive: number; readonly total: number };
  readonly ghostTotal: { readonly alive: number; readonly total: number };
  readonly seaDragon: { readonly alive: number; readonly total: number };
  readonly totalAlive: number;
  readonly totalFixed: number;
}

export interface VoidSpawnerState {
  inVoid: boolean;
  elapsedInVoidSeconds: number;
  nextSpawnCountdownSeconds: number;
  activeGhostIds: string[];
}

export interface LeviathanCandidatePlayer {
  readonly id: string;
  readonly location: Vector3;
  readonly noiseRadiusMeters: number;
  readonly hasLineOfSight: boolean;
}

export type LeviathanTargetChoice =
  | { readonly kind: "decoy"; readonly decoy: ActiveCreatureDecoy }
  | { readonly kind: "player"; readonly playerId: string; readonly location: Vector3 }
  | { readonly kind: "none" };

// ── Funciones puras unit-testeables (Parte 1B §2.1–§2.5) ──────────────────────

/**
 * §2.1–§2.4 Registro global exacto de Leviatanes fijos sin respawn:
 *  - 25 Reaper Leviathans (10 Crash Zone, 8 Dunes, 7 Mountains)
 *  - 6 Ghost Leviathans (3 Adultos: Grand Reef x2 + Blood Kelp Norte x1; 3 Juveniles: Lost River x3)
 *  - 3 Sea Dragon Leviathans (Inactive Lava Zone x2, Active Lava Zone x1)
 * Total = 34 individuos persistentes.
 */
export function createDefaultFixedLeviathanRoster(): FixedLeviathanRecord[] {
  const roster: FixedLeviathanRecord[] = [];

  // 10 Crash Zone Reapers
  for (let i = 1; i <= 10; i++) {
    const angle = (i / 10) * Math.PI * 2;
    roster.push({
      id: `reaper_crash_${String(i).padStart(2, "0")}`,
      kind: "reaper",
      entityTypeId: REAPER_LEVIATHAN_ENTITY_ID,
      biomeId: "crash_zone",
      homeLocation: {
        x: Math.round(920 + Math.cos(angle) * 260),
        y: 28,
        z: Math.round(-160 + Math.sin(angle) * 320),
      },
      alive: true,
    });
  }

  // 8 Dunes Reapers
  for (let i = 1; i <= 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    roster.push({
      id: `reaper_dunes_${String(i).padStart(2, "0")}`,
      kind: "reaper",
      entityTypeId: REAPER_LEVIATHAN_ENTITY_ID,
      biomeId: "dunes",
      homeLocation: {
        x: Math.round(-1150 + Math.cos(angle) * 320),
        y: 12,
        z: Math.round(280 + Math.sin(angle) * 320),
      },
      alive: true,
    });
  }

  // 7 Mountains Reapers
  for (let i = 1; i <= 7; i++) {
    const angle = (i / 7) * Math.PI * 2;
    roster.push({
      id: `reaper_mountains_${String(i).padStart(2, "0")}`,
      kind: "reaper",
      entityTypeId: REAPER_LEVIATHAN_ENTITY_ID,
      biomeId: "mountains",
      homeLocation: {
        x: Math.round(740 + Math.cos(angle) * 260),
        y: 16,
        z: Math.round(980 + Math.sin(angle) * 260),
      },
      alive: true,
    });
  }

  // 3 Ghost Adults (2 Grand Reef + 1 Blood Kelp Norte)
  roster.push(
    {
      id: "ghost_adult_grand_reef_01",
      kind: "ghost_adult",
      entityTypeId: GHOST_LEVIATHAN_ADULT_ENTITY_ID,
      biomeId: "grand_reef",
      homeLocation: { x: -580, y: -12, z: -1220 },
      alive: true,
    },
    {
      id: "ghost_adult_grand_reef_02",
      kind: "ghost_adult",
      entityTypeId: GHOST_LEVIATHAN_ADULT_ENTITY_ID,
      biomeId: "grand_reef",
      homeLocation: { x: -820, y: -18, z: -1380 },
      alive: true,
    },
    {
      id: "ghost_adult_blood_kelp_north_01",
      kind: "ghost_adult",
      entityTypeId: GHOST_LEVIATHAN_ADULT_ENTITY_ID,
      biomeId: "blood_kelp",
      homeLocation: { x: -640, y: -22, z: 1120 },
      alive: true,
    }
  );

  // 3 Ghost Juveniles (Lost River x3)
  roster.push(
    {
      id: "ghost_juvenile_lost_river_01",
      kind: "ghost_juvenile",
      entityTypeId: GHOST_LEVIATHAN_JUVENILE_ENTITY_ID,
      biomeId: "lost_river",
      homeLocation: { x: -680, y: -42, z: -320 },
      alive: true,
    },
    {
      id: "ghost_juvenile_lost_river_02",
      kind: "ghost_juvenile",
      entityTypeId: GHOST_LEVIATHAN_JUVENILE_ENTITY_ID,
      biomeId: "lost_river",
      homeLocation: { x: -240, y: -46, z: 360 },
      alive: true,
    },
    {
      id: "ghost_juvenile_lost_river_03",
      kind: "ghost_juvenile",
      entityTypeId: GHOST_LEVIATHAN_JUVENILE_ENTITY_ID,
      biomeId: "lost_river",
      homeLocation: { x: 260, y: -48, z: 540 },
      alive: true,
    }
  );

  // 3 Sea Dragons (Inactive Lava Zone x2, Active Lava Zone x1)
  roster.push(
    {
      id: "sea_dragon_ilz_01",
      kind: "sea_dragon",
      entityTypeId: SEA_DRAGON_LEVIATHAN_ENTITY_ID,
      biomeId: "inactive_lava_zone",
      homeLocation: { x: -160, y: -52, z: 80 },
      alive: true,
    },
    {
      id: "sea_dragon_ilz_02",
      kind: "sea_dragon",
      entityTypeId: SEA_DRAGON_LEVIATHAN_ENTITY_ID,
      biomeId: "inactive_lava_zone",
      homeLocation: { x: 180, y: -54, z: -120 },
      alive: true,
    },
    {
      id: "sea_dragon_alz_01",
      kind: "sea_dragon",
      entityTypeId: SEA_DRAGON_LEVIATHAN_ENTITY_ID,
      biomeId: "active_lava_zone",
      homeLocation: { x: 200, y: -58, z: -222 },
      alive: true,
    }
  );

  // Las referencias originales de los hogares se midieron con el mar a Y 62.
  const offset = SEA_LEVEL_Y - 62;
  for (const record of roster) record.homeLocation.y += offset;
  return roster;
}

export function summarizeFixedRoster(roster: readonly FixedLeviathanRecord[]): FixedRosterSummary {
  let rAlive = 0, rTotal = 0;
  let gaAlive = 0, gaTotal = 0;
  let gjAlive = 0, gjTotal = 0;
  let sdAlive = 0, sdTotal = 0;

  for (const entry of roster) {
    if (entry.kind === "reaper") {
      rTotal++;
      if (entry.alive) rAlive++;
    } else if (entry.kind === "ghost_adult") {
      gaTotal++;
      if (entry.alive) gaAlive++;
    } else if (entry.kind === "ghost_juvenile") {
      gjTotal++;
      if (entry.alive) gjAlive++;
    } else if (entry.kind === "sea_dragon") {
      sdTotal++;
      if (entry.alive) sdAlive++;
    }
  }

  return {
    reaper: { alive: rAlive, total: rTotal },
    ghostAdult: { alive: gaAlive, total: gaTotal },
    ghostJuvenile: { alive: gjAlive, total: gjTotal },
    ghostTotal: { alive: gaAlive + gjAlive, total: gaTotal + gjTotal },
    seaDragon: { alive: sdAlive, total: sdTotal },
    totalAlive: rAlive + gaAlive + gjAlive + sdAlive,
    totalFixed: rTotal + gaTotal + gjTotal + sdTotal,
  };
}

/**
 * §2.1 Regla global de Señuelos: todo Leviatán hostil prioriza un Señuelo de Criaturas activo
 * en rango antes que al jugador o vehículo.
 */
export function selectLeviathanTarget(
  leviathanLocation: Vector3,
  dimensionId: string,
  decoys: readonly ActiveCreatureDecoy[],
  players: readonly LeviathanCandidatePlayer[],
  maxDecoyRange = 48,
  maxSightRange = REAPER_LOS_RANGE_M
): LeviathanTargetChoice {
  let bestDecoy: ActiveCreatureDecoy | undefined;
  let bestDecoyDist = Infinity;

  for (const decoy of decoys) {
    if (decoy.dimensionId !== dimensionId) continue;
    const d = distance3D(leviathanLocation, decoy.location);
    const limit = Math.max(maxDecoyRange, decoy.radius);
    if (d <= limit && d < bestDecoyDist) {
      bestDecoy = decoy;
      bestDecoyDist = d;
    }
  }
  if (bestDecoy) {
    return { kind: "decoy", decoy: bestDecoy };
  }

  let bestPlayer: LeviathanCandidatePlayer | undefined;
  let bestDist = Infinity;
  for (const p of players) {
    const d = distance3D(leviathanLocation, p.location);
    if (canReaperDetectPlayer(d, p.hasLineOfSight, p.noiseRadiusMeters, maxSightRange) && d < bestDist) {
      bestPlayer = p;
      bestDist = d;
    }
  }
  if (bestPlayer) {
    return { kind: "player", playerId: bestPlayer.id, location: bestPlayer.location };
  }

  return { kind: "none" };
}

/**
 * §2.2 Reaper — Detección dual: línea de visión O esfera de ruido del jugador/vehículo.
 * Si el ruido es 0 (Cyclops apagado) y no hay línea de visión, no detecta.
 */
export function canReaperDetectPlayer(
  distanceMeters: number,
  hasLineOfSight: boolean,
  noiseRadiusMeters: number,
  losMaxMeters = REAPER_LOS_RANGE_M
): boolean {
  if (hasLineOfSight && distanceMeters <= losMaxMeters) return true;
  if (noiseRadiusMeters > 0 && distanceMeters <= noiseRadiusMeters) return true;
  return false;
}

/**
 * §2.2 Reaper — Ataque a jugador a pie: 80 daño (instant-kill si salud actual < 80 HP).
 */
export function computeReaperPlayerAttack(currentSubnauticaHp: number): {
  damage: number;
  instantKill: boolean;
} {
  return {
    damage: REAPER_PLAYER_DAMAGE,
    instantKill: currentSubnauticaHp < REAPER_INSTANT_KILL_HP_THRESHOLD,
  };
}

/**
 * §2.2 Reaper — Daño de agarre a vehículos (40–60% Seamoth, 20–30% P.R.A.W.N.).
 */
export function rollReaperVehicleGrabDamagePercent(
  vehicleKind: VehicleKind,
  random: () => number = Math.random
): number {
  const t = clamp(random(), 0, 1);
  if (vehicleKind === "seamoth") {
    return Math.round(REAPER_SEAMOTH_GRAB_MIN_PCT + t * (REAPER_SEAMOTH_GRAB_MAX_PCT - REAPER_SEAMOTH_GRAB_MIN_PCT));
  }
  if (vehicleKind === "prawn") {
    return Math.round(REAPER_PRAWN_GRAB_MIN_PCT + t * (REAPER_PRAWN_GRAB_MAX_PCT - REAPER_PRAWN_GRAB_MIN_PCT));
  }
  return 12;
}

/**
 * §2.3 Ghost Leviathan — Reconoce tanto `crater_edge_void` como `crater_edge`.
 */
export function isVoidBiomeId(biomeId: string | undefined): boolean {
  return biomeId === "crater_edge_void" || biomeId === "crater_edge";
}

export function createVoidSpawnerState(): VoidSpawnerState {
  return {
    inVoid: false,
    elapsedInVoidSeconds: 0,
    nextSpawnCountdownSeconds: VOID_FIRST_SPAWN_SECONDS,
    activeGhostIds: [],
  };
}

/**
 * §2.3 Spawner dinámico del Void (Crater Edge):
 *  - Al entrar al Void: 1er Ghost Adulto a los 3 s.
 *  - Refuerzos cada 30–40 s hasta un máximo de 3 activos.
 *  - Al salir al interior del cráter: `despawnAll = true` y reinicio limpio.
 */
export function stepVoidGhostSpawner(
  prev: VoidSpawnerState,
  inVoid: boolean,
  dtSeconds: number,
  random: () => number = Math.random
): { state: VoidSpawnerState; spawnCount: number; despawnAll: boolean } {
  const dt = Math.max(0, dtSeconds);

  if (!inVoid) {
    const hadActivity = prev.inVoid || prev.activeGhostIds.length > 0 || prev.elapsedInVoidSeconds > 0;
    return {
      state: createVoidSpawnerState(),
      spawnCount: 0,
      despawnAll: hadActivity,
    };
  }

  let countdown = prev.inVoid ? prev.nextSpawnCountdownSeconds : VOID_FIRST_SPAWN_SECONDS;
  const elapsed = (prev.inVoid ? prev.elapsedInVoidSeconds : 0) + dt;
  const activeIds = [...prev.activeGhostIds];
  let simulatedActive = activeIds.length;
  let spawnCount = 0;

  if (simulatedActive < VOID_MAX_ACTIVE_GHOSTS) {
    countdown -= dt;
    while (countdown <= 0 && simulatedActive < VOID_MAX_ACTIVE_GHOSTS) {
      spawnCount++;
      simulatedActive++;
      if (simulatedActive < VOID_MAX_ACTIVE_GHOSTS) {
        const nextInterval =
          VOID_REINFORCE_MIN_SECONDS +
          clamp(random(), 0, 1) * (VOID_REINFORCE_MAX_SECONDS - VOID_REINFORCE_MIN_SECONDS);
        countdown += nextInterval;
      } else {
        countdown = 0;
      }
    }
  }

  return {
    state: {
      inVoid: true,
      elapsedInVoidSeconds: Math.round(elapsed * 100) / 100,
      nextSpawnCountdownSeconds: Math.max(0, Math.round(countdown * 100) / 100),
      activeGhostIds: activeIds,
    },
    spawnCount,
    despawnAll: false,
  };
}

/**
 * §2.4 Sea Dragon — Tabla exacta de ataques (mordida 100 instant-kill, garra 40/250, fuego 12-72/500).
 */
export function computeSeaDragonAttack(
  attackKind: "bite" | "claw" | "fireball",
  targetKind: "player" | VehicleKind,
  random: () => number = Math.random
): { damage: number; instantKillPlayer: boolean } {
  if (attackKind === "bite") {
    if (targetKind === "player") {
      return { damage: SEA_DRAGON_BITE_DAMAGE, instantKillPlayer: true };
    }
    return {
      damage: targetKind === "cyclops" ? SEA_DRAGON_CLAW_CYCLOPS_DAMAGE : 80,
      instantKillPlayer: false,
    };
  }
  if (attackKind === "claw") {
    if (targetKind === "cyclops") {
      return { damage: SEA_DRAGON_CLAW_CYCLOPS_DAMAGE, instantKillPlayer: false };
    }
    return { damage: SEA_DRAGON_CLAW_PLAYER_DAMAGE, instantKillPlayer: false };
  }
  // fireball
  if (targetKind === "cyclops") {
    return { damage: SEA_DRAGON_FIREBALL_CYCLOPS_DAMAGE, instantKillPlayer: false };
  }
  const dmg = Math.round(
    SEA_DRAGON_FIREBALL_PLAYER_MIN +
      clamp(random(), 0, 1) * (SEA_DRAGON_FIREBALL_PLAYER_MAX - SEA_DRAGON_FIREBALL_PLAYER_MIN)
  );
  return { damage: dmg, instantKillPlayer: false };
}

/**
 * §2.5 Sea Treader — Verifica si el jugador se cruza frente a sus patas para lanzar patada de 40 daño.
 */
export function isPlayerInFrontOfSeaTreader(
  treaderLocation: Vector3,
  headingDirection: Vector3,
  playerLocation: Vector3,
  maxDistance = 5.0
): boolean {
  const dist = distance3D(treaderLocation, playerLocation);
  if (dist > maxDistance) return false;
  const toPlayer = normalizeVector3({
    x: playerLocation.x - treaderLocation.x,
    y: 0,
    z: playerLocation.z - treaderLocation.z,
  });
  const heading = normalizeVector3({ x: headingDirection.x, y: 0, z: headingDirection.z });
  return toPlayer.x * heading.x + toPlayer.z * heading.z >= 0.25;
}

/**
 * ============================================================================
 * SISTEMA DE LEVIATANES Y SPAWNER DEL VOID — PELAGOS PARTE 1B (§2)
 * ============================================================================
 */
export class LeviathansSystem {
  private roster: FixedLeviathanRecord[] = createDefaultFixedLeviathanRoster();
  private readonly fixedIdToEntityId = new Map<string, string>();
  private readonly entityIdToFixedId = new Map<string, string>();
  private readonly voidEntityIds = new Set<string>();
  private readonly voidStatesByPlayer = new Map<string, VoidSpawnerState>();
  private readonly attackCooldowns = new Map<string, number>();
  private readonly aggroMemoryUntilTick = new Map<string, { playerId: string; untilTick: number }>();
  private readonly seaTreaderHeading = new Map<string, Vector3>();
  private readonly seaTreaderShaleAccumulator = new Map<string, number>();
  private runHandle: number | undefined;
  private fixedCheckCounter = 0;

  constructor(private readonly gameModes: GameModeManager) {}

  public init(): void {
    if (this.runHandle !== undefined) return;

    // §2.4 Sea Dragon inmune al calor / Termocuchillo
    PelagosBridge.registerHeatImmuneEntityType(SEA_DRAGON_LEVIATHAN_ENTITY_ID);
    this.roster = createDefaultFixedLeviathanRoster();
    this.loadRoster();

    // Registro persistente de muerte de Leviatanes fijos (NUNCA reaparecen al morir)
    world.afterEvents.entityDie.subscribe((event) => {
      const dead = event.deadEntity;
      const deadId = dead.id;
      this.attackCooldowns.delete(deadId);
      this.aggroMemoryUntilTick.delete(deadId);
      this.seaTreaderHeading.delete(deadId);
      this.seaTreaderShaleAccumulator.delete(deadId);

      // Si era un Ghost del Void, retirarlo de las listas activas
      if (this.voidEntityIds.has(deadId)) {
        this.voidEntityIds.delete(deadId);
        for (const st of this.voidStatesByPlayer.values()) {
          const idx = st.activeGhostIds.indexOf(deadId);
          if (idx >= 0) st.activeGhostIds.splice(idx, 1);
        }
        return;
      }

      // Si estaba vinculado a un individuo fijo del mapa -> marcar alive = false para siempre
      let fixedId = this.entityIdToFixedId.get(deadId);
      if (!fixedId && this.isFixedLeviathanEntityType(dead.typeId)) {
        // Una invocación manual, aunque esté junto al hogar, no pertenece al censo.
        try {
          const tags = dead.getTags();
          fixedId = this.roster.find((r) =>
            r.entityTypeId === dead.typeId && tags.includes("pelagos_fixed:" + r.id)
          )?.id;
        } catch {
          // Entidad ya eliminada y sin vínculo en memoria.
        }
      }

      if (fixedId) {
        this.markFixedLeviathanDead(fixedId);
        this.entityIdToFixedId.delete(deadId);
        this.fixedIdToEntityId.delete(fixedId);
      }
    });

    this.runHandle = system.runInterval(() => {
      this.tick(0.5);
    }, 10); // Cada 0.5 s
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveRoster();
  }

  public removePlayerById(playerId: string): void {
    const st = this.voidStatesByPlayer.get(playerId);
    if (st) {
      this.despawnVoidGhosts(st.activeGhostIds);
      this.voidStatesByPlayer.delete(playerId);
    }
  }

  // ── API pública para comandos `/pelagos:leviathan` ──────────────────────────

  public getRosterSummary(): FixedRosterSummary {
    return summarizeFixedRoster(this.roster);
  }

  public getActiveVoidGhostCount(): number {
    let count = 0;
    for (const id of this.voidEntityIds) {
      try {
        if (world.getEntity(id)?.isValid) count++;
      } catch {
        // Ignorar
      }
    }
    return count;
  }

  public getVoidStateForPlayer(playerId: string): VoidSpawnerState {
    return this.voidStatesByPlayer.get(playerId) ?? createVoidSpawnerState();
  }

  public markFixedLeviathanDead(fixedId: string): boolean {
    const entry = this.roster.find((r) => r.id === fixedId);
    if (!entry || !entry.alive) return false;
    entry.alive = false;
    this.saveRoster();
    return true;
  }

  public resetFixedRoster(): FixedRosterSummary {
    this.roster = createDefaultFixedLeviathanRoster();
    this.fixedIdToEntityId.clear();
    this.entityIdToFixedId.clear();
    this.saveRoster();
    return this.getRosterSummary();
  }

  /**
   * Alterna el modo de prueba del Void (`crater_edge_void`) para el jugador,
   * permitiendo probar 3 s -> 30-40 s -> máx. 3 y despawn limpio al salir.
   */
  public toggleVoidTestForPlayer(player: Player): { active: boolean } {
    const current = getPlayerBiomeOverride(player.id);
    if (isVoidBiomeId(current)) {
      setPlayerBiomeOverride(player.id, undefined);
      const st = this.voidStatesByPlayer.get(player.id);
      if (st) {
        this.despawnVoidGhosts(st.activeGhostIds);
        this.voidStatesByPlayer.set(player.id, createVoidSpawnerState());
      }
      return { active: false };
    }
    setPlayerBiomeOverride(player.id, "crater_edge_void");
    return { active: true };
  }

  // ── Bucle principal ─────────────────────────────────────────────────────────

  private tick(dtSeconds: number): void {
    const players = world.getAllPlayers().filter((p) => p.isValid);
    if (players.length === 0) return;

    // 1. Spawner dinámico del Void (Crater Edge) por jugador
    for (const player of players) {
      this.tickVoidSpawnerForPlayer(player, dtSeconds);
    }

    // 2. Spawnear individuos fijos vivos cercanos cada 4 s (sin respawn si alive === false)
    this.fixedCheckCounter++;
    if (this.fixedCheckCounter >= 8) {
      this.fixedCheckCounter = 0;
      this.trySpawnNearbyFixedLeviathans(players);
    }

    // 3. IA de todos los Leviatanes cargados cerca de los jugadores
    const decoys = PelagosBridge.getActiveDecoys();
    const seen = new Set<string>();

    for (const player of players) {
      let nearby: Entity[] = [];
      try {
        nearby = player.dimension.getEntities({
          location: player.location,
          maxDistance: 72,
          families: ["pelagos_leviathan"],
        });
      } catch {
        continue;
      }

      for (const ent of nearby) {
        if (!ent.isValid || seen.has(ent.id)) continue;
        seen.add(ent.id);
        if (ent.hasTag("pelagos_tamed") && ent.typeId !== SEA_TREADER_ENTITY_ID) continue;

        switch (ent.typeId) {
          case REAPER_LEVIATHAN_ENTITY_ID:
            this.tickReaper(ent, players, decoys);
            break;
          case GHOST_LEVIATHAN_ADULT_ENTITY_ID:
            this.tickGhost(ent, true, players, decoys);
            break;
          case GHOST_LEVIATHAN_JUVENILE_ENTITY_ID:
            this.tickGhost(ent, false, players, decoys);
            break;
          case SEA_DRAGON_LEVIATHAN_ENTITY_ID:
            this.tickSeaDragon(ent, players, decoys);
            break;
          case SEA_TREADER_ENTITY_ID:
            this.tickSeaTreader(ent, players, dtSeconds);
            break;
        }
      }
    }
  }

  // ── Spawner dinámico del Void (§2.3) ────────────────────────────────────────

  private tickVoidSpawnerForPlayer(player: Player, dtSeconds: number): void {
    const apiBiome = PelagosBridge.getPart2Api()?.getBiomeIdAt?.(
      player.dimension.id,
      player.location,
      player.id
    );
    const overrideBiome = getPlayerBiomeOverride(player.id);
    const inVoid = isVoidBiomeId(overrideBiome ?? apiBiome);

    const prev = this.voidStatesByPlayer.get(player.id) ?? createVoidSpawnerState();
    // Depurar Ghosts del Void que ya no existan o hayan sido eliminados
    prev.activeGhostIds = prev.activeGhostIds.filter((id) => {
      try {
        return world.getEntity(id)?.isValid === true;
      } catch {
        return false;
      }
    });

    const step = stepVoidGhostSpawner(prev, inVoid, dtSeconds);
    if (step.despawnAll) {
      this.despawnVoidGhosts(prev.activeGhostIds);
      this.voidStatesByPlayer.set(player.id, step.state);
      player.sendMessage(
        "§b[VOID]§r Regresaste al cráter: los Ghost Leviathans del Void se retiran."
      );
      return;
    }

    if (inVoid && !prev.inVoid) {
      player.sendMessage(
        "§4⚠ [CRATER EDGE — VOID]§r Entrando a zona ecológica muerta. Detectando múltiples formas de vida clase Leviatán..."
      );
    }

    for (let i = 0; i < step.spawnCount; i++) {
      if (step.state.activeGhostIds.length >= VOID_MAX_ACTIVE_GHOSTS) break;
      const spawned = this.spawnVoidGhostNear(player);
      if (spawned) {
        step.state.activeGhostIds.push(spawned.id);
        this.voidEntityIds.add(spawned.id);
        player.sendMessage(
          `§c[VOID]§r ¡Ghost Leviathan Adulto del Void apareció! (${step.state.activeGhostIds.length}/${VOID_MAX_ACTIVE_GHOSTS})`
        );
      }
    }

    this.voidStatesByPlayer.set(player.id, step.state);
  }

  private spawnVoidGhostNear(player: Player): Entity | undefined {
    const angle = Math.random() * Math.PI * 2;
    const spawnPos: Vector3 = {
      x: player.location.x + Math.cos(angle) * 26,
      y: Math.min(SEA_LEVEL_Y - 8, player.location.y + (Math.random() - 0.5) * 6),
      z: player.location.z + Math.sin(angle) * 26,
    };
    try {
      const spot = this.openWater(player.dimension, spawnPos);
      if (!spot) return undefined;
      const ent = player.dimension.spawnEntity(GHOST_LEVIATHAN_ADULT_ENTITY_ID, spot);
      ent.addTag("pelagos_void_ghost");
      return ent;
    } catch {
      return undefined;
    }
  }

  private despawnVoidGhosts(ids: readonly string[]): void {
    for (const id of ids) {
      this.voidEntityIds.delete(id);
      try {
        const ent = world.getEntity(id);
        if (ent && ent.isValid) {
          ent.remove();
        }
      } catch {
        // Ignorar
      }
    }
  }

  // ── Spawner de Leviatanes fijos persistentes (§2.1) ─────────────────────────

  private trySpawnNearbyFixedLeviathans(players: readonly Player[]): void {
    let overworld: Dimension;
    try {
      overworld = world.getDimension(OVERWORLD_ID);
    } catch {
      return;
    }

    for (const entry of this.roster) {
      if (!entry.alive) continue;

      const existingEntId = this.fixedIdToEntityId.get(entry.id);
      if (existingEntId) {
        try {
          if (world.getEntity(existingEntId)?.isValid) continue;
        } catch {
          // Desapareció por chunk descargado -> permitir volver a cargarlo
        }
        this.fixedIdToEntityId.delete(entry.id);
        this.entityIdToFixedId.delete(existingEntId);
      }

      const nearPlayer = players.find(
        (p) =>
          p.dimension.id === OVERWORLD_ID &&
          Math.hypot(p.location.x - entry.homeLocation.x, p.location.z - entry.homeLocation.z) <= 64
      );
      if (!nearPlayer) continue;

      try {
        const tag = "pelagos_fixed:" + entry.id;
        // Los mapas en memoria desaparecen al reiniciar, las etiquetas en disco persisten.
        const existing = overworld.getEntities({ type: entry.entityTypeId, tags: [tag] })[0];
        if (existing) {
          this.fixedIdToEntityId.set(entry.id, existing.id);
          this.entityIdToFixedId.set(existing.id, entry.id);
          continue;
        }
        const spot = this.openWater(overworld, entry.homeLocation);
        if (!spot || !players.some(p => p.dimension.id === OVERWORLD_ID && distance3D(p.location, spot) <= 64)) continue;
        const spawned = overworld.spawnEntity(entry.entityTypeId, spot);
        spawned.addTag(tag);
        this.fixedIdToEntityId.set(entry.id, spawned.id);
        this.entityIdToFixedId.set(spawned.id, entry.id);
      } catch {
        // Chunk no cargado o volumen obstruido
      }
    }
  }

  // ── 2.2 Reaper Leviathan ────────────────────────────────────────────────────

  private tickReaper(
    ent: Entity,
    players: readonly Player[],
    decoys: readonly ActiveCreatureDecoy[]
  ): void {
    const now = system.currentTick;
    const candidates = this.buildCandidates(ent, players);
    const choice = selectLeviathanTarget(ent.location, ent.dimension.id, decoys, candidates, 48, REAPER_LOS_RANGE_M);

    if (choice.kind === "decoy") {
      this.aggroMemoryUntilTick.delete(ent.id);
      this.impulseTowards(ent, choice.decoy.location, 0.55);
      return;
    }

    let targetPlayer: Player | undefined;
    if (choice.kind === "player") {
      targetPlayer = players.find((p) => p.id === choice.playerId);
      if (targetPlayer) {
        const noise = PelagosBridge.getPlayerNoiseRadius(targetPlayer);
        if (noise > 0) {
          this.aggroMemoryUntilTick.set(ent.id, {
            playerId: targetPlayer.id,
            untilTick: now + REAPER_AGGRO_MEMORY_SECONDS * 20,
          });
        }
      }
    } else {
      // Si el ruido es 0 (Cyclops apagado), perder aggro tras 4 s
      const mem = this.aggroMemoryUntilTick.get(ent.id);
      if (mem && mem.untilTick > now) {
        const p = players.find((pl) => pl.id === mem.playerId && pl.dimension.id === ent.dimension.id);
        if (p && PelagosBridge.getPlayerNoiseRadius(p) > 0) {
          targetPlayer = p;
        }
      } else {
        this.aggroMemoryUntilTick.delete(ent.id);
      }
    }

    if (!targetPlayer) return;

    const dist = distance3D(ent.location, targetPlayer.location);
    if (dist > 5.0) {
      this.impulseTowards(ent, targetPlayer.location, 0.52);
      return;
    }

    if ((this.attackCooldowns.get(ent.id) ?? 0) > now) return;
    this.attackCooldowns.set(ent.id, now + 90); // 4.5 s

    const vehicle = PelagosBridge.getPlayerVehicle(targetPlayer);
    if (vehicle) {
      if (vehicle.kind === "seamoth" || vehicle.kind === "prawn") {
        const minPct = vehicle.kind === "seamoth" ? REAPER_SEAMOTH_GRAB_MIN_PCT : REAPER_PRAWN_GRAB_MIN_PCT;
        const maxPct = vehicle.kind === "seamoth" ? REAPER_SEAMOTH_GRAB_MAX_PCT : REAPER_PRAWN_GRAB_MAX_PCT;
        const grabbed = PelagosBridge.startLeviathanGrab(targetPlayer, {
          leviathanEntityId: ent.id,
          leviathanTypeId: ent.typeId,
          vehicleEntityId: vehicle.entityId,
          vehicleKind: vehicle.kind,
          minDamagePercent: minPct,
          maxDamagePercent: maxPct,
        });
        if (grabbed) {
          const pct = rollReaperVehicleGrabDamagePercent(vehicle.kind);
          PelagosBridge.applyVehicleDamage(targetPlayer, pct, "grab");
          targetPlayer.sendMessage(
            `§c[REAPER]§r ¡El Reaper atrapó tu ${vehicle.kind.toUpperCase()} (-${pct}% integridad)!`
          );
        }
      } else {
        PelagosBridge.applyVehicleDamage(targetPlayer, 120, "ram");
      }
      return;
    }

    // Jugador a pie: 80 daño (instant-kill si salud actual < 80 HP)
    const health = targetPlayer.getComponent(EntityComponentTypes.Health);
    const currentSubHp =
      health && health.effectiveMax > 0
        ? (health.currentValue / health.effectiveMax) * 100
        : 100;
    const atk = computeReaperPlayerAttack(currentSubHp);
    try {
      targetPlayer.playSound("mob.ravager.roar", { volume: 1.0, pitch: 0.65 });
    } catch {
      // Ignorar
    }
    if (atk.instantKill) {
      this.applyLethalDamage(targetPlayer, EntityDamageCause.entityAttack);
      targetPlayer.sendMessage("§4[REAPER]§r ¡Mordida letal de Reaper Leviathan (<80 HP)!");
    } else {
      this.applySubnauticaDamage(targetPlayer, atk.damage, EntityDamageCause.entityAttack);
      targetPlayer.sendMessage("§c[REAPER]§r ¡Mordida de Reaper Leviathan (-80 HP)!");
    }
  }

  // ── 2.3 Ghost Leviathan (Adulto y Juvenil) ──────────────────────────────────

  private tickGhost(
    ent: Entity,
    isAdult: boolean,
    players: readonly Player[],
    decoys: readonly ActiveCreatureDecoy[]
  ): void {
    const now = system.currentTick;
    const candidates = this.buildCandidates(ent, players);
    const choice = selectLeviathanTarget(ent.location, ent.dimension.id, decoys, candidates, 52, 48);

    if (choice.kind === "decoy") {
      this.impulseTowards(ent, choice.decoy.location, 0.58);
      return;
    }
    if (choice.kind !== "player") return;

    const target = players.find((p) => p.id === choice.playerId);
    if (!target) return;

    const dist = distance3D(ent.location, target.location);
    if (dist > 5.5) {
      this.impulseTowards(ent, target.location, 0.56);
      return;
    }

    if ((this.attackCooldowns.get(ent.id) ?? 0) > now) return;
    this.attackCooldowns.set(ent.id, now + 80); // 4 s

    const table = isAdult ? GHOST_ADULT_DAMAGE : GHOST_JUVENILE_DAMAGE;
    const vehicle = PelagosBridge.getPlayerVehicle(target);
    if (vehicle) {
      const dmg =
        vehicle.kind === "cyclops"
          ? table.cyclops
          : vehicle.kind === "seamoth"
            ? table.seamothPercent
            : Math.round(table.seamothPercent * 0.6);
      PelagosBridge.applyVehicleDamage(target, dmg, "ram");
      return;
    }

    this.applySubnauticaDamage(target, table.player, EntityDamageCause.entityAttack);
    try {
      target.playSound("mob.phantom.bite", { volume: 1.0, pitch: 0.55 });
    } catch {
      // Ignorar
    }
  }

  // ── 2.4 Sea Dragon Leviathan ────────────────────────────────────────────────

  private tickSeaDragon(
    ent: Entity,
    players: readonly Player[],
    decoys: readonly ActiveCreatureDecoy[]
  ): void {
    const now = system.currentTick;
    const candidates = this.buildCandidates(ent, players);
    const choice = selectLeviathanTarget(ent.location, ent.dimension.id, decoys, candidates, 56, 54);

    if (choice.kind === "decoy") {
      this.impulseTowards(ent, choice.decoy.location, 0.52);
      return;
    }
    if (choice.kind !== "player") return;

    const target = players.find((p) => p.id === choice.playerId);
    if (!target) return;

    const dist = distance3D(ent.location, target.location);
    const vehicle = PelagosBridge.getPlayerVehicle(target);
    const targetKind: "player" | VehicleKind = vehicle ? vehicle.kind : "player";

    if ((this.attackCooldowns.get(ent.id) ?? 0) <= now) {
      // 1. Mordida directa (<= 4.8 m): 100 daño (instant-kill jugador)
      if (dist <= 4.8) {
        this.attackCooldowns.set(ent.id, now + 90);
        const atk = computeSeaDragonAttack("bite", targetKind);
        if (vehicle) {
          PelagosBridge.applyVehicleDamage(target, atk.damage, "bite");
        } else if (atk.instantKillPlayer) {
          this.applyLethalDamage(target, EntityDamageCause.entityAttack);
          target.sendMessage("§4[SEA DRAGON]§r ¡Mordida letal directa de Sea Dragon Leviathan (-100 HP)!");
        }
        return;
      }

      // 2. Zarpazo / Garra (4.8–8.5 m): 40 daño jugador / 250 Cyclops
      if (dist <= 8.5) {
        this.attackCooldowns.set(ent.id, now + 70);
        const atk = computeSeaDragonAttack("claw", targetKind);
        if (vehicle) {
          PelagosBridge.applyVehicleDamage(target, atk.damage, "claw");
        } else {
          this.applySubnauticaDamage(target, atk.damage, EntityDamageCause.entityAttack);
          target.sendMessage("§c[SEA DRAGON]§r ¡Zarpazo de Sea Dragon (-40 HP)!");
        }
        return;
      }

      // 3. Bolas de fuego (9–36 m): 12–72 daño jugador / 500 daño Cyclops
      if (dist >= 9.0 && dist <= 36.0) {
        this.attackCooldowns.set(ent.id, now + 100); // 5 s
        const atk = computeSeaDragonAttack("fireball", targetKind);
        this.spawnFireballTrail(ent.dimension, ent.location, target.location);
        try {
          target.playSound("mob.ghast.fireball", { volume: 1.0, pitch: 0.65 });
        } catch {
          // Ignorar
        }
        if (vehicle) {
          PelagosBridge.applyVehicleDamage(target, atk.damage, "fireball");
        } else {
          this.applySubnauticaDamage(target, atk.damage, EntityDamageCause.fire);
          target.sendMessage(`§6[SEA DRAGON]§r ¡Impacto de bola de fuego (-${atk.damage} HP)!`);
        }
        return;
      }
    }

    this.impulseTowards(ent, target.location, 0.45);
  }

  private spawnFireballTrail(dim: Dimension, from: Vector3, to: Vector3): void {
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      try {
        dim.spawnParticle("minecraft:lava_particle", {
          x: from.x + (to.x - from.x) * t,
          y: from.y + (to.y - from.y) * t + 0.6,
          z: from.z + (to.z - from.z) * t,
        });
      } catch {
        // Ignorar
      }
    }
  }

  // ── 2.5 Sea Treader ─────────────────────────────────────────────────────────

  private tickSeaTreader(ent: Entity, players: readonly Player[], dtSeconds: number): void {
    const now = system.currentTick;
    let heading = this.seaTreaderHeading.get(ent.id);
    if (!heading) {
      heading = { x: 0, y: 0, z: 1 };
      this.seaTreaderHeading.set(ent.id, heading);
    }

    // Patrulla constante en manada
    try {
      ent.applyImpulse({ x: heading.x * 0.14, y: -0.02, z: heading.z * 0.14 });
    } catch {
      // Ignorar
    }

    // Defensa: patada de 40 daño si el jugador se cruza frente a sus patas (omitida si es dócil de ACU)
    if (!ent.hasTag("pelagos_tamed") && (this.attackCooldowns.get(ent.id) ?? 0) <= now) {
      for (const p of players) {
        if (p.dimension.id !== ent.dimension.id || this.gameModes.isCreative(p)) continue;
        if (isPlayerInFrontOfSeaTreader(ent.location, heading, p.location, 5.0)) {
          this.attackCooldowns.set(ent.id, now + 60); // 3 s
          this.applySubnauticaDamage(p, SEA_TREADER_KICK_DAMAGE, EntityDamageCause.entityAttack);
          try {
            p.applyKnockback({ x: heading.x * 1.4, z: heading.z * 1.4 }, 0.35);
            p.playSound("mob.irongolem.throw", { volume: 0.85, pitch: 0.7 });
          } catch {
            // Ignorar
          }
          p.sendMessage("§e[SEA TREADER]§r ¡Patada defensiva de Sea Treader (-40 HP)!");
          break;
        }
      }
    }

    // Recurso infinito: al caminar llama periódicamente a `PelagosBridge.getPart2Api().spawnSeaTreaderShale(...)`
    const nextAcc = (this.seaTreaderShaleAccumulator.get(ent.id) ?? 0) + dtSeconds;
    if (nextAcc >= SEA_TREADER_SHALE_INTERVAL_SECONDS) {
      this.seaTreaderShaleAccumulator.set(ent.id, 0);
      const behindPos: Vector3 = {
        x: Math.floor(ent.location.x - heading.x * 3),
        y: Math.floor(ent.location.y),
        z: Math.floor(ent.location.z - heading.z * 3),
      };
      PelagosBridge.getPart2Api()?.spawnSeaTreaderShale(ent.dimension, behindPos);
    } else {
      this.seaTreaderShaleAccumulator.set(ent.id, nextAcc);
    }
  }

  // ── Utilidades internas ─────────────────────────────────────────────────────

  private buildCandidates(ent: Entity, players: readonly Player[]): LeviathanCandidatePlayer[] {
    const out: LeviathanCandidatePlayer[] = [];
    for (const p of players) {
      if (p.dimension.id !== ent.dimension.id || this.gameModes.isCreative(p)) continue;
      if (PelagosBridge.getPlayerHabitat(p)) continue; // Seguro dentro de base/Lifepod
      const noise = PelagosBridge.getPlayerNoiseRadius(p);
      const dist = distance3D(ent.location, p.location);
      // Línea de visión si está dentro del rango visual y no está oculto con ruido 0
      const hasLos = dist <= REAPER_LOS_RANGE_M && (noise > 0 || dist <= 12);
      out.push({
        id: p.id,
        location: p.location,
        noiseRadiusMeters: noise,
        hasLineOfSight: hasLos,
      });
    }
    return out;
  }

  private isFixedLeviathanEntityType(typeId: string): boolean {
    return (
      typeId === REAPER_LEVIATHAN_ENTITY_ID ||
      typeId === GHOST_LEVIATHAN_ADULT_ENTITY_ID ||
      typeId === GHOST_LEVIATHAN_JUVENILE_ENTITY_ID ||
      typeId === SEA_DRAGON_LEVIATHAN_ENTITY_ID
    );
  }

  /** Caja conservadora de 4 × 3,4 × 4, la mayor de los leviatanes fijos. */
  private openWater(dim: Dimension, origin: Vector3): Vector3 | undefined {
    // Buscar también por encima si el lecho de otra edición cubre el hogar.
    const x = Math.round(origin.x), z = Math.round(origin.z);
    for (let y = Math.floor(origin.y); y <= SEA_LEVEL_Y - 4; y += 4) {
      if (tryGetBlock(dim, {x, y, z})?.typeId !== "minecraft:water") continue;
      let clear = true;
      volume: for (let dx = -2; dx < 2; dx++) {
        for (let dz = -2; dz < 2; dz++) {
          for (let dy = 0; dy < 4; dy++) {
            const p = { x: x + dx, y: y + dy, z: z + dz };
            if (tryGetBlock(dim, p)?.typeId !== "minecraft:water") {
              clear = false;
              break volume;
            }
          }
        }
      }
      if (clear) return { x, y, z };
    }
    return undefined;
  }

  private impulseTowards(ent: Entity, dest: Vector3, strength: number): void {
    const dir = normalizeVector3({
      x: dest.x - ent.location.x,
      y: dest.y - ent.location.y,
      z: dest.z - ent.location.z,
    });
    try {
      ent.applyImpulse({ x: dir.x * strength, y: dir.y * strength * 0.75, z: dir.z * strength });
    } catch {
      // Ignorar
    }
  }

  private applySubnauticaDamage(player: Player, subnauticaDmg: number, cause: EntityDamageCause): void {
    const health = player.getComponent(EntityComponentTypes.Health);
    if (!health || health.currentValue <= 0) return;
    const mcDmg = Math.max(1, Math.round(subnauticaHpToEntityHp(subnauticaDmg, health.effectiveMax)));
    try {
      player.applyDamage(mcDmg, { cause });
    } catch {
      // Ignorar
    }
  }

  private applyLethalDamage(player: Player, cause: EntityDamageCause): void {
    const health = player.getComponent(EntityComponentTypes.Health);
    if (!health || health.currentValue <= 0) return;
    try {
      player.applyDamage(Math.max(100, Math.ceil(health.effectiveMax * 2)), { cause });
    } catch {
      // Ignorar
    }
  }

  private loadRoster(): void {
    const raw = loadShardedWorldString(FIXED_ROSTER_SHARD_PREFIX);
    if (!raw) return;
    try {
      const deadIds = JSON.parse(raw) as string[];
      if (Array.isArray(deadIds)) {
        const deadSet = new Set(deadIds);
        for (const r of this.roster) {
          r.alive = !deadSet.has(r.id);
        }
      }
    } catch {
      // Ignorar
    }
  }

  private saveRoster(): void {
    const deadIds = this.roster.filter((r) => !r.alive).map((r) => r.id);
    saveShardedWorldString(FIXED_ROSTER_SHARD_PREFIX, JSON.stringify(deadIds));
  }
}
