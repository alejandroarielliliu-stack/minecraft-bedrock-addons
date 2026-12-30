import {
  type BlockCustomComponent,
  type Entity,
  EntityComponentTypes,
  ItemStack,
  Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { SEA_LEVEL_Y } from "../config/zones.js";
import { ActionFormData } from "@minecraft/server-ui";
import {
  SCANNER_HUD_CHIP_ITEM_ID,
  SCANNER_RANGE_MODULE_ITEM_ID,
  SCANNER_SPEED_MODULE_ITEM_ID,
} from "../config/gear.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { clamp, distance3D } from "../core/mathUtils.js";
import { isSurvivalLikeGameMode, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { BaseGraphSystem } from "./baseGraph.js";
import { getCompassHeading } from "./beacons.js";
import type { GameModeManager } from "./gameModes.js";

export const SCANNER_ROOM_BLOCK_ID = "pelagos:scanner_room";
export const SCANNER_ROOM_COMPONENT_ID = "pelagos:scanner_room_behavior";
export const CAMERA_DRONE_ENTITY_ID = "pelagos:camera_drone";

const SCANNER_ROOMS_SHARD_PREFIX = "pelagos:scanner_rooms_v1";

/** Constantes exactas Parte 1A §2.2 */
export const SCANNER_ROOM_BASE_RADIUS_M = 300;
export const SCANNER_ROOM_RANGE_BONUS_M = 50;
export const SCANNER_ROOM_MAX_RADIUS_M = 500;
export const SCANNER_ROOM_MAX_UPGRADES = 4;
export const SCANNER_ROOM_DRONE_COUNT = 2;
const SCANNER_ROOM_BASE_INTERVAL_SECONDS = 14;
const SCANNER_ROOM_ENERGY_PER_SWEEP = 2.0;

export interface ScannerTargetOption {
  readonly id: string;
  readonly label: string;
  readonly kind: "block" | "item_entity";
  readonly matchIds: readonly string[];
}

export const SCANNER_TARGET_OPTIONS: readonly ScannerTargetOption[] = [
  { id: "limestone", label: "Caliza", kind: "block", matchIds: ["pelagos:limestone_outcrop"] },
  { id: "sandstone", label: "Arenisca", kind: "block", matchIds: ["pelagos:sandstone_outcrop"] },
  { id: "shale", label: "Esquisto", kind: "block", matchIds: ["pelagos:shale_outcrop"] },
  {
    id: "fragments",
    label: "Fragmentos y Cajas de Datos",
    kind: "block",
    matchIds: [
      "pelagos:blueprint_fragment",
      "pelagos:data_box",
      "pelagos:fragment_sea_propulsor",
      "pelagos:fragment_grav_trap",
      "pelagos:fragment_bioreactor",
      "pelagos:fragment_thermal_plant",
      "pelagos:fragment_nuclear_reactor",
      "pelagos:fragment_water_filtration",
      "pelagos:fragment_acu",
      "pelagos:fragment_seamoth",
      "pelagos:fragment_prawn",
      "pelagos:fragment_cyclops",
    ],
  },
  { id: "thermal_vent", label: "Fumarolas Térmicas", kind: "block", matchIds: ["pelagos:thermal_vent"] },
  {
    id: "kyanite",
    label: "Grandes Depósitos de Cianita",
    kind: "block",
    matchIds: ["pelagos:large_deposit_kyanite"],
  },
  {
    id: "barnacle",
    label: "Percebes de Reefback",
    kind: "block",
    matchIds: ["pelagos:reefback_barnacle"],
  },
  { id: "sealed_door", label: "Puertas Selladas / Naufragios", kind: "block", matchIds: ["pelagos:sealed_door"] },
  { id: "metal_salvage", label: "Chatarra Metálica", kind: "item_entity", matchIds: ["pelagos:metal_salvage"] },
  { id: "stalker_tooth", label: "Dientes de Stalker", kind: "item_entity", matchIds: ["pelagos:stalker_tooth"] },
];

export type ScannerUpgradeKind = "range" | "speed";

export interface ScannerRoomRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  upgrades: ScannerUpgradeKind[]; // hasta 4 ranuras
  activeTargetId?: string;
  detectedLocations: Vector3[];
  droneEntityIds: (string | undefined)[]; // 2 drones
  sweepAccumulatorSeconds: number;
}

interface DronePilotSession {
  readonly roomId: string;
  readonly droneIndex: number;
  readonly droneEntityId: string;
  readonly dimensionId: string;
  readonly roomLocation: Vector3;
  readonly maxRangeMeters: number;
}

/**
 * Fórmula pura de alcance e intervalo de barrido de la Sala de Escáner (Parte 1A §2.2):
 *  - Radio base 300 m + 50 m por cada Módulo de Rango (tope rígido 500 m).
 *  - Intervalo base 14 s reducido 3 s por cada Módulo de Velocidad (mínimo 2 s).
 */
export function computeScannerRoomParams(upgrades: readonly ScannerUpgradeKind[]): {
  radiusMeters: number;
  sweepIntervalSeconds: number;
  rangeModuleCount: number;
  speedModuleCount: number;
} {
  const capped = upgrades.slice(0, SCANNER_ROOM_MAX_UPGRADES);
  const rangeModuleCount = capped.filter((u) => u === "range").length;
  const speedModuleCount = capped.filter((u) => u === "speed").length;
  const radiusMeters = Math.min(
    SCANNER_ROOM_MAX_RADIUS_M,
    SCANNER_ROOM_BASE_RADIUS_M + rangeModuleCount * SCANNER_ROOM_RANGE_BONUS_M
  );
  const sweepIntervalSeconds = Math.max(2, SCANNER_ROOM_BASE_INTERVAL_SECONDS - speedModuleCount * 3);
  return { radiusMeters, sweepIntervalSeconds, rangeModuleCount, speedModuleCount };
}

function directionCardinalFromTo(from: Vector3, to: Vector3): string {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  return getCompassHeading({ x: dx, y: 0, z: dz }).cardinal;
}

/**
 * Sala de Escáner (`pelagos:scanner_room`), Mejoras de Rango/Velocidad,
 * Chip HUD (`pelagos:scanner_hud_chip`) y 2 Drones de Cámara pilotables (`camera.setCamera`)
 * con salida segura garantizada (Parte 1A §2.2).
 */
export class ScannerRoomSystem {
  private readonly rooms = new Map<string, ScannerRoomRecord>();
  private readonly activePilots = new Map<string, DronePilotSession>(); // playerId -> session
  private sweepHandle: number | undefined;
  private pilotHandle: number | undefined;
  private persistCounter = 0;
  private loaded = false;

  constructor(
    private readonly baseGraph: BaseGraphSystem,
    private readonly gameModes: GameModeManager
  ) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const roomComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.baseGraph.addPiece(SCANNER_ROOM_BLOCK_ID, event.block.dimension.id, event.block.location);
        this.getOrCreateRoom(event.block.dimension.id, event.block.location);
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        const id = this.key(event.block.dimension.id, event.block.location);
        this.rooms.delete(id);
        this.saveAll();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const room = this.getOrCreateRoom(event.block.dimension.id, event.block.location);
        void this.openTerminalUi(event.player, room);
      },
    };
    startupEvent.blockComponentRegistry.registerCustomComponent(SCANNER_ROOM_COMPONENT_ID, roomComp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    // Salida limpia garantizada si el jugador recibe daño, muere o el dron se destruye (§2.2)
    world.afterEvents.entityHurt.subscribe((event) => {
      if (event.hurtEntity instanceof Player && this.activePilots.has(event.hurtEntity.id)) {
        this.exitDronePilot(event.hurtEntity, "Daño recibido — conexión de Dron cerrada.");
      }
    });

    world.afterEvents.entityDie.subscribe((event) => {
      const dead = event.deadEntity;
      if (dead instanceof Player && this.activePilots.has(dead.id)) {
        this.exitDronePilot(dead, "Conexión de Dron finalizada.");
        return;
      }
      if (dead.typeId === CAMERA_DRONE_ENTITY_ID) {
        for (const [playerId, session] of this.activePilots) {
          if (session.droneEntityId === dead.id) {
            const p = world.getEntity(playerId);
            if (p instanceof Player && p.isValid) {
              this.exitDronePilot(p, "§c¡Dron de Cámara destruido! Cámara restaurada.");
            } else {
              this.activePilots.delete(playerId);
            }
          }
        }
      }
    });

    this.sweepHandle = system.runInterval(() => {
      this.tickSweeps(2);
    }, 40); // Cada 2 s

    this.pilotHandle = system.runInterval(() => {
      this.tickDronePilots();
    }, 2); // Movimiento suave 10 Hz
  }

  public dispose(): void {
    if (this.sweepHandle !== undefined) system.clearRun(this.sweepHandle);
    if (this.pilotHandle !== undefined) system.clearRun(this.pilotHandle);
    this.sweepHandle = undefined;
    this.pilotHandle = undefined;
    for (const playerId of [...this.activePilots.keys()]) {
      const p = world.getEntity(playerId);
      if (p instanceof Player && p.isValid) this.exitDronePilot(p);
    }
    this.activePilots.clear();
    this.saveAll();
  }

  public removePlayerById(playerId: string): void {
    const p = world.getEntity(playerId);
    if (p instanceof Player && p.isValid && this.activePilots.has(playerId)) {
      this.exitDronePilot(p);
    }
    this.activePilots.delete(playerId);
  }

  public isPilotingDrone(playerId: string): boolean {
    return this.activePilots.has(playerId);
  }

  /**
   * Chip HUD de Sala de Escáner (`pelagos:scanner_hud_chip`):
   * Retorna el ping compacto del objetivo más cercano detectado por cualquier Sala de Escáner activa.
   */
  public getHudScannerPing(player: Player): string {
    if (!this.playerHasHudChip(player)) return "";

    let bestLabel = "";
    let bestLoc: Vector3 | undefined;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const room of this.rooms.values()) {
      if (room.dimensionId !== player.dimension.id || !room.activeTargetId) continue;
      if (room.detectedLocations.length === 0) continue;
      const params = computeScannerRoomParams(room.upgrades);
      if (distance3D(player.location, room.location) > params.radiusMeters) continue;

      const opt = SCANNER_TARGET_OPTIONS.find((o) => o.id === room.activeTargetId);
      if (!opt) continue;
      for (const loc of room.detectedLocations) {
        const d = distance3D(player.location, loc);
        if (d < bestDist) {
          bestDist = d;
          bestLoc = loc;
          bestLabel = opt.label;
        }
      }
    }

    if (!bestLoc) return "";
    const dir = directionCardinalFromTo(player.location, bestLoc);
    const shortLbl = bestLabel.length > 12 ? `${bestLabel.slice(0, 11)}…` : bestLabel;
    return ` §7| §b◎ ${shortLbl} ${Math.round(bestDist)}m ${dir}`;
  }

  private playerHasHudChip(player: Player): boolean {
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv) return false;
    for (let i = 0; i < inv.size; i++) {
      if (inv.getItem(i)?.typeId === SCANNER_HUD_CHIP_ITEM_ID) return true;
    }
    return false;
  }

  private getOrCreateRoom(dimensionId: string, loc: Vector3): ScannerRoomRecord {
    const pos = { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) };
    const id = this.key(dimensionId, pos);
    let room = this.rooms.get(id);
    if (!room) {
      room = {
        id,
        dimensionId,
        location: pos,
        upgrades: [],
        detectedLocations: [],
        droneEntityIds: [undefined, undefined],
        sweepAccumulatorSeconds: 0,
      };
      this.rooms.set(id, room);
    }
    return room;
  }

  private async openTerminalUi(player: Player, room: ScannerRoomRecord): Promise<void> {
    const params = computeScannerRoomParams(room.upgrades);
    const targetOpt = SCANNER_TARGET_OPTIONS.find((o) => o.id === room.activeTargetId);
    const hab = PelagosBridge.findHabitatAtLocation(room.dimensionId, room.location);
    const powerOk = this.gameModes.hasInfinitePowerAndBlueprints(player) || hab?.hasPower !== false;

    const form = new ActionFormData()
      .title("Terminal — Sala de Escáner")
      .body(
        [
          `§7Radio activo: §b${params.radiusMeters} m §7(base 300 m, máx. 500 m)`,
          `§7Velocidad barrido: §e${params.sweepIntervalSeconds} s §7| Mejoras: §f${room.upgrades.length}/${SCANNER_ROOM_MAX_UPGRADES} §8(R:${params.rangeModuleCount} / V:${params.speedModuleCount})`,
          `§7Energía: ${powerOk ? "§aOperativa" : "§cSin energía"}`,
          targetOpt
            ? `§7Objetivo: §b${targetOpt.label} §7(§a${room.detectedLocations.length}§7 detectados)`
            : "§8Sin escaneo activo",
        ].join("\n")
      )
      .button("Seleccionar objetivo de escaneo")
      .button(`Instalar / Retirar mejoras (${room.upgrades.length}/4)`)
      .button("Pilotar Dron de Cámara #1")
      .button("Pilotar Dron de Cámara #2")
      .button("Detener escaneo");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (resp.selection === 0) {
      await this.openTargetSelector(player, room);
    } else if (resp.selection === 1) {
      await this.openUpgradesMenu(player, room);
    } else if (resp.selection === 2) {
      this.startDronePilot(player, room, 0);
    } else if (resp.selection === 3) {
      this.startDronePilot(player, room, 1);
    } else if (resp.selection === 4) {
      room.activeTargetId = undefined;
      room.detectedLocations = [];
      this.saveAll();
      player.sendMessage("§7[SALA ESCÁNER]§r Escaneo detenido.");
    }
  }

  private async openTargetSelector(player: Player, room: ScannerRoomRecord): Promise<void> {
    const form = new ActionFormData()
      .title("Sala de Escáner — Objetivo")
      .body("Elige qué recurso, fragmento o estructura rastrear:");
    for (const opt of SCANNER_TARGET_OPTIONS) {
      form.button(`${room.activeTargetId === opt.id ? "§a✓ " : ""}${opt.label}`);
    }
    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;
    const chosen = SCANNER_TARGET_OPTIONS[resp.selection];
    if (!chosen) return;

    room.activeTargetId = chosen.id;
    room.detectedLocations = [];
    room.sweepAccumulatorSeconds = 999; // Barrido inmediato
    this.saveAll();
    this.runRoomSweep(room);

    player.sendMessage(
      `§b[SALA ESCÁNER]§r Rastreando §f${chosen.label}§b — §a${room.detectedLocations.length}§b señal(es) halladas en radio de ${computeScannerRoomParams(room.upgrades).radiusMeters} m. Equipa el Chip HUD para ver pings.`
    );
  }

  private async openUpgradesMenu(player: Player, room: ScannerRoomRecord): Promise<void> {
    const form = new ActionFormData()
      .title(`Mejoras de Sala (${room.upgrades.length}/4)`)
      .body("Módulo Rango (+50 m hasta 500 m) | Módulo Velocidad (-3 s por barrido):")
      .button("+ Instalar Módulo de Rango (+50 m)")
      .button("+ Instalar Módulo de Velocidad")
      .button("- Retirar última mejora")
      .button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !player.isValid) return;

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const takeItem = (itemId: string): boolean => {
      if (!isSurvivalLikeGameMode(player)) return true;
      if (!inv) return false;
      for (let i = 0; i < inv.size; i++) {
        const s = inv.getItem(i);
        if (s?.typeId !== itemId) continue;
        if (s.amount <= 1) inv.setItem(i, undefined);
        else {
          s.amount -= 1;
          inv.setItem(i, s);
        }
        return true;
      }
      return false;
    };

    if (resp.selection === 0 || resp.selection === 1) {
      if (room.upgrades.length >= SCANNER_ROOM_MAX_UPGRADES) {
        player.sendMessage("§e[SALA ESCÁNER]§r Las 4 ranuras de mejora están llenas.");
        return;
      }
      const isRange = resp.selection === 0;
      const itemId = isRange ? SCANNER_RANGE_MODULE_ITEM_ID : SCANNER_SPEED_MODULE_ITEM_ID;
      if (!takeItem(itemId)) {
        player.sendMessage(
          `§e[SALA ESCÁNER]§r Necesitas 1× ${isRange ? "Módulo de Rango" : "Módulo de Velocidad"} en tu inventario.`
        );
        return;
      }
      room.upgrades.push(isRange ? "range" : "speed");
      this.saveAll();
      const params = computeScannerRoomParams(room.upgrades);
      player.sendMessage(
        `§a[SALA ESCÁNER]§r Mejora instalada — Radio: §b${params.radiusMeters} m§a | Barrido: §e${params.sweepIntervalSeconds} s§a.`
      );
    } else if (resp.selection === 2) {
      const removed = room.upgrades.pop();
      if (!removed) return;
      this.saveAll();
      const itemId = removed === "range" ? SCANNER_RANGE_MODULE_ITEM_ID : SCANNER_SPEED_MODULE_ITEM_ID;
      const stack = new ItemStack(itemId, 1);
      const left = inv ? inv.addItem(stack) : stack;
      if (left) player.dimension.spawnItem(left, player.location);
      player.sendMessage("§b[SALA ESCÁNER]§r Mejora retirada al inventario.");
    }
  }

  private tickSweeps(dtSeconds: number): void {
    const grid = PelagosBridge.getPowerGrid();
    const infinite = this.gameModes.hasInfinitePowerAndBlueprints();

    for (const room of this.rooms.values()) {
      if (!room.activeTargetId) continue;
      const params = computeScannerRoomParams(room.upgrades);
      room.sweepAccumulatorSeconds += dtSeconds;
      if (room.sweepAccumulatorSeconds < params.sweepIntervalSeconds) continue;
      room.sweepAccumulatorSeconds = 0;

      if (!infinite) {
        const hab = PelagosBridge.findHabitatAtLocation(room.dimensionId, room.location);
        if (hab) {
          const stats = grid.getBasePowerStats(hab.id);
          if (stats.generatorCount > 0 && !grid.consumeEnergy(hab.id, SCANNER_ROOM_ENERGY_PER_SWEEP, 30)) {
            continue;
          }
        }
      }

      this.runRoomSweep(room);
    }

    this.persistCounter++;
    if (this.persistCounter >= 10) {
      this.persistCounter = 0;
      this.saveAll();
    }
  }

  /**
   * Muestreo ligero por anillo alrededor de la Sala de Escáner (seguro en móvil/Realms).
   */
  private runRoomSweep(room: ScannerRoomRecord): void {
    const opt = SCANNER_TARGET_OPTIONS.find((o) => o.id === room.activeTargetId);
    if (!opt) return;

    let dim;
    try {
      dim = world.getDimension(room.dimensionId);
    } catch {
      return;
    }

    const params = computeScannerRoomParams(room.upgrades);
    const matchSet = new Set(opt.matchIds);
    const found: Vector3[] = [];

    if (opt.kind === "item_entity") {
      try {
        const items = dim.getEntities({
          type: "minecraft:item",
          location: room.location,
          maxDistance: Math.min(128, params.radiusMeters),
        });
        for (const ent of items) {
          const itemComp = ent.getComponent(EntityComponentTypes.Item);
          if (itemComp && matchSet.has(itemComp.itemStack.typeId)) {
            found.push({
              x: Math.floor(ent.location.x),
              y: Math.floor(ent.location.y),
              z: Math.floor(ent.location.z),
            });
            if (found.length >= 12) break;
          }
        }
      } catch {
        // Ignorar
      }
    } else {
      // Muestreo en radio cargado (hasta 36 bloques en pasos de 3 para mantener 0 lag)
      const scanR = Math.min(36, Math.floor(params.radiusMeters / 8));
      const cx = room.location.x;
      const cy = room.location.y;
      const cz = room.location.z;
      for (let dx = -scanR; dx <= scanR && found.length < 12; dx += 3) {
        for (let dy = -12; dy <= 12 && found.length < 12; dy += 3) {
          for (let dz = -scanR; dz <= scanR && found.length < 12; dz += 3) {
            const blk = tryGetBlock(dim, { x: cx + dx, y: cy + dy, z: cz + dz });
            if (blk && matchSet.has(blk.typeId)) {
              found.push({ x: cx + dx, y: cy + dy, z: cz + dz });
            }
          }
        }
      }
    }

    room.detectedLocations = found;
  }

  // ── 2 Drones de Cámara pilotables (`camera.setCamera`, 0 experimentos) ─────
  private startDronePilot(player: Player, room: ScannerRoomRecord, droneIndex: number): void {
    const dim = player.dimension;
    let drone: Entity | undefined;
    const existingId = room.droneEntityIds[droneIndex];
    if (existingId) {
      const e = world.getEntity(existingId);
      if (e && e.isValid) drone = e;
    }

    if (!drone) {
      try {
        drone = dim.spawnEntity(CAMERA_DRONE_ENTITY_ID, {
          x: room.location.x + (droneIndex === 0 ? 2.5 : -2.5),
          y: room.location.y + 1.5,
          z: room.location.z + 2.5,
        });
        room.droneEntityIds[droneIndex] = drone.id;
        this.saveAll();
      } catch {
        player.sendMessage("§c[DRON]§r No se pudo desplegar el Dron de Cámara aquí.");
        return;
      }
    }

    const params = computeScannerRoomParams(room.upgrades);
    this.activePilots.set(player.id, {
      roomId: room.id,
      droneIndex,
      droneEntityId: drone.id,
      dimensionId: room.dimensionId,
      roomLocation: room.location,
      maxRangeMeters: params.radiusMeters,
    });

    player.sendMessage(
      `§b[DRON #${droneIndex + 1}]§r Control remoto activo (alcance ${params.radiusMeters} m). Mira hacia donde deseas volar · §eAgáchate para salir§b.`
    );
  }

  private exitDronePilot(player: Player, message?: string): void {
    this.activePilots.delete(player.id);
    try {
      player.camera.clear();
    } catch {
      // Ignorar si ya desconectado
    }
    if (message) {
      player.sendMessage(`§b[SALA ESCÁNER]§r ${message}`);
    }
  }

  private tickDronePilots(): void {
    if (this.activePilots.size === 0) return;

    for (const [playerId, session] of [...this.activePilots]) {
      const ent = world.getEntity(playerId);
      if (!(ent instanceof Player) || !ent.isValid) {
        this.activePilots.delete(playerId);
        continue;
      }
      const player = ent;

      if (player.isSneaking) {
        this.exitDronePilot(player, "Control de Dron finalizado (cámara restaurada).");
        continue;
      }

      const drone = world.getEntity(session.droneEntityId);
      if (!drone || !drone.isValid || drone.dimension.id !== session.dimensionId) {
        this.exitDronePilot(player, "§eSeñal del Dron perdida — cámara restaurada.");
        continue;
      }

      const view = player.getViewDirection();
      const rot = player.getRotation();
      const step = 0.55;
      const nextPos: Vector3 = {
        x: drone.location.x + view.x * step,
        y: clamp(drone.location.y + view.y * step, -58, Math.min(318, SEA_LEVEL_Y + 58)),
        z: drone.location.z + view.z * step,
      };

      const distFromRoom = distance3D(nextPos, session.roomLocation);
      if (distFromRoom <= session.maxRangeMeters) {
        const destBlk = tryGetBlock(drone.dimension, nextPos);
        if (
          !destBlk ||
          destBlk.typeId === "minecraft:water" ||
          destBlk.typeId === "minecraft:flowing_water" ||
          destBlk.typeId === "minecraft:air"
        ) {
          try {
            drone.teleport(nextPos, { dimension: drone.dimension, rotation: rot });
          } catch {
            // Ignorar
          }
        }
      } else {
        player.onScreenDisplay.setActionBar(
          `§e⚠ Límite de alcance del Dron (${session.maxRangeMeters} m) — agáchate para salir`
        );
      }

      try {
        player.camera.setCamera("minecraft:free", {
          location: { x: drone.location.x, y: drone.location.y + 0.35, z: drone.location.z },
          rotation: { x: rot.x, y: rot.y },
        });
      } catch {
        this.exitDronePilot(player, "Cámara restaurada.");
      }
    }
  }

  private key(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadAll(): void {
    const raw = loadShardedWorldString(SCANNER_ROOMS_SHARD_PREFIX);
    if (!raw) return;
    try {
      const list = JSON.parse(raw) as ScannerRoomRecord[];
      if (Array.isArray(list)) {
        for (const r of list) if (r?.id) this.rooms.set(r.id, r);
      }
    } catch {
      // Ignorar
    }
  }

  private saveAll(): void {
    saveShardedWorldString(
      SCANNER_ROOMS_SHARD_PREFIX,
      JSON.stringify(Array.from(this.rooms.values()))
    );
  }
}
