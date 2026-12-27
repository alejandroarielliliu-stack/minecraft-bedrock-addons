import {
  type BlockCustomComponent,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { SEA_LEVEL_Y } from "../config/zones.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { distance3D } from "../core/mathUtils.js";
import { tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import { OXYGEN_RECHARGE_PER_SECOND, type OxygenSystem } from "./oxygen.js";

export const FLOATING_AIR_PUMP_BLOCK_ID = "pelagos:floating_air_pump";
export const BASE_AIR_PUMP_BLOCK_ID = "pelagos:base_air_pump";
export const PIPE_BLOCK_ID = "pelagos:pipe";

export const AIR_PUMP_COMPONENT_ID = "pelagos:air_pump_behavior";
export const PIPE_COMPONENT_ID = "pelagos:pipe_behavior";

const AIR_NETWORK_SHARD_PREFIX = "pelagos:air_pipes_v1";
export const PIPE_OXYGEN_RADIUS_BLOCKS = 4.0;
export const PIPE_LINK_MAX_DISTANCE = 2.6; // Permite conexiones ortogonales, diagonales o separadas 1 bloque

export interface AirPumpNode {
  readonly id: string;
  readonly kind: "floating" | "base";
  readonly dimensionId: string;
  readonly location: Vector3;
}

export interface PipeSegmentNode {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
}

export interface PipeNetworkEvaluation {
  readonly pressurizedPipeIds: ReadonlySet<string>;
  readonly terminalPipeIds: readonly string[];
}

/**
 * Algoritmo BFS puro para propagar aire desde bombas activas a través de cadenas de `pelagos:pipe`
 * e identificar los nodos terminales (extremos que emiten burbujas y recargan a 30 O2/s).
 */
export function evaluateAirPipeNetwork(
  activePumps: readonly AirPumpNode[],
  pipes: readonly PipeSegmentNode[],
  maxHopDistance = PIPE_LINK_MAX_DISTANCE
): PipeNetworkEvaluation {
  const pressurized = new Set<string>();
  const depthByPipe = new Map<string, number>();
  const queue: PipeSegmentNode[] = [];

  for (const pump of activePumps) {
    for (const pipe of pipes) {
      if (pipe.dimensionId !== pump.dimensionId) continue;
      if (pressurized.has(pipe.id)) continue;
      if (distance3D(pump.location, pipe.location) <= maxHopDistance) {
        pressurized.add(pipe.id);
        depthByPipe.set(pipe.id, 1);
        queue.push(pipe);
      }
    }
  }

  let head = 0;
  const hasDownstreamChild = new Set<string>();

  while (head < queue.length) {
    const curr = queue[head++]!;
    const currDepth = depthByPipe.get(curr.id) ?? 1;
    for (const next of pipes) {
      if (next.dimensionId !== curr.dimensionId || pressurized.has(next.id)) continue;
      if (distance3D(curr.location, next.location) <= maxHopDistance) {
        pressurized.add(next.id);
        depthByPipe.set(next.id, currDepth + 1);
        hasDownstreamChild.add(curr.id);
        queue.push(next);
      }
    }
  }

  const terminalPipeIds: string[] = [];
  for (const pipeId of pressurized) {
    if (!hasDownstreamChild.has(pipeId)) {
      terminalPipeIds.push(pipeId);
    }
  }

  return { pressurizedPipeIds: pressurized, terminalPipeIds };
}

/**
 * Sistema de Tuberías y Bombas de Aire (Bloque 4 §2):
 *  - Bomba Flotante (`pelagos:floating_air_pump`): requiere aire abierto encima en superficie.
 *  - Bomba de Base (`pelagos:base_air_pump`): requiere hábitat cercano con energía (`PelagosBridge`).
 *  - Tuberías (`pelagos:pipe`): el nodo terminal emite burbujas y recarga a `30 O2/s` en ~4 bloques.
 */
export class AirPipesSystem {
  private readonly pumps = new Map<string, AirPumpNode>();
  private readonly pipes = new Map<string, PipeSegmentNode>();
  private runHandle: number | undefined;
  private loaded = false;

  constructor(private readonly oxygen: OxygenSystem) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const pumpComp: BlockCustomComponent = {
      onPlace: (event) => {
        const kind = event.block.typeId === FLOATING_AIR_PUMP_BLOCK_ID ? "floating" : "base";
        const id = this.key(event.block.dimension.id, event.block.location);
        this.pumps.set(id, {
          id,
          kind,
          dimensionId: event.block.dimension.id,
          location: { x: event.block.x, y: event.block.y, z: event.block.z },
        });
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        this.pumps.delete(this.key(event.block.dimension.id, event.block.location));
        this.saveAll();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const id = this.key(event.block.dimension.id, event.block.location);
        const pump = this.pumps.get(id);
        if (!pump) return;
        const active = this.isPumpActive(pump);
        event.player.sendMessage(
          active
            ? `§b[BOMBA DE AIRE]§r ${pump.kind === "floating" ? "Flotante" : "de Base"} §aACTIVA§r — bombeando aire a la cadena de tuberías.`
            : pump.kind === "floating"
              ? "§e[BOMBA DE AIRE]§r Inactiva: la Bomba Flotante debe colocarse en superficie con aire abierto arriba."
              : "§e[BOMBA DE AIRE]§r Inactiva: requiere acoplarse a una Base con energía activa."
        );
      },
    };

    const pipeComp: BlockCustomComponent = {
      onPlace: (event) => {
        const id = this.key(event.block.dimension.id, event.block.location);
        this.pipes.set(id, {
          id,
          dimensionId: event.block.dimension.id,
          location: { x: event.block.x, y: event.block.y, z: event.block.z },
        });
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        this.pipes.delete(this.key(event.block.dimension.id, event.block.location));
        this.saveAll();
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(AIR_PUMP_COMPONENT_ID, pumpComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(PIPE_COMPONENT_ID, pipeComp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    this.runHandle = system.runInterval(() => {
      this.tick(1.0);
    }, 20); // Cada 1 s
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveAll();
  }

  private isPumpActive(pump: AirPumpNode): boolean {
    if (pump.kind === "floating") {
      if (pump.location.y < SEA_LEVEL_Y - 1) return false;
      try {
        const dim = world.getDimension(pump.dimensionId);
        const above = tryGetBlock(dim, {
          x: pump.location.x,
          y: pump.location.y + 1,
          z: pump.location.z,
        });
        return above?.typeId === "minecraft:air";
      } catch {
        return false;
      }
    }

    // Bomba de Base: requiere base con energía activa vía PelagosBridge
    const hab = PelagosBridge.findHabitatAtLocation(pump.dimensionId, pump.location);
    return hab !== undefined && hab.hasPower && !hab.isFlooded;
  }

  private tick(dtSeconds: number): void {
    if (this.pumps.size === 0 || this.pipes.size === 0) return;

    const activePumps = Array.from(this.pumps.values()).filter((p) => this.isPumpActive(p));
    if (activePumps.length === 0) return;

    const evalRes = evaluateAirPipeNetwork(activePumps, Array.from(this.pipes.values()));
    if (evalRes.terminalPipeIds.length === 0) return;

    const players = world.getAllPlayers().filter((p) => p.isValid);

    for (const termId of evalRes.terminalPipeIds) {
      const pipe = this.pipes.get(termId);
      if (!pipe) continue;

      const outletPos: Vector3 = {
        x: pipe.location.x + 0.5,
        y: pipe.location.y + 0.85,
        z: pipe.location.z + 0.5,
      };

      try {
        const dim = world.getDimension(pipe.dimensionId);
        dim.spawnParticle("minecraft:bubble_column_up_particle", outletPos);
      } catch {
        // Ignorar en chunks descargados
      }

      for (const player of players) {
        if (player.dimension.id !== pipe.dimensionId) continue;
        if (distance3D(player.location, outletPos) <= PIPE_OXYGEN_RADIUS_BLOCKS) {
          this.oxygen.addOxygenSeconds(player, OXYGEN_RECHARGE_PER_SECOND * dtSeconds);
          try {
            player.playSound("bubble.pop", { volume: 0.35, pitch: 1.4 });
          } catch {
            // Ignorar
          }
        }
      }
    }
  }

  private key(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadAll(): void {
    const raw = loadShardedWorldString(AIR_NETWORK_SHARD_PREFIX);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { pumps?: AirPumpNode[]; pipes?: PipeSegmentNode[] };
      for (const p of parsed.pumps ?? []) if (p?.id) this.pumps.set(p.id, p);
      for (const s of parsed.pipes ?? []) if (s?.id) this.pipes.set(s.id, s);
    } catch {
      // Ignorar
    }
  }

  private saveAll(): void {
    saveShardedWorldString(
      AIR_NETWORK_SHARD_PREFIX,
      JSON.stringify({
        pumps: Array.from(this.pumps.values()),
        pipes: Array.from(this.pipes.values()),
      })
    );
  }
}
