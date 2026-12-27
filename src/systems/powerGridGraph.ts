import {
  type BlockCustomComponent,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import {
  PelagosBridge,
  type BasePowerStats,
  type IPowerGeneratorNode,
  type IPowerGridAdapter,
} from "../contracts/part1Bridge.js";
import { distance3D } from "../core/mathUtils.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { BaseGraphSystem } from "./baseGraph.js";

export const POWER_TRANSMITTER_BLOCK_ID = "pelagos:power_transmitter";
export const POWER_TRANSMITTER_COMPONENT_ID = "pelagos:power_transmitter_behavior";

const TRANSMITTERS_SHARD_PREFIX = "pelagos:power_transmitters_v1";

/** Constantes exactas Parte 1A §2.1 */
export const TRANSMITTER_MAX_HOP_METERS = 100; // Transmisor <-> Transmisor <= 100 m
export const TRANSMITTER_ENDPOINT_MAX_METERS = 25; // Transmisor <-> Generador o Base <= 25 m

export interface PowerTransmitterNode {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
}

export interface BasePowerAnchor {
  readonly baseId: string;
  readonly dimensionId: string;
  readonly location: Vector3;
}

export interface PowerLinkEdge {
  readonly dimensionId: string;
  readonly from: Vector3;
  readonly to: Vector3;
}

export interface TransmitterRoutingResult {
  /** Mapa `generatorId -> baseId` resuelto (0% pérdida de energía). */
  readonly generatorToBaseId: ReadonlyMap<string, string>;
  /** Enlaces activos para renderizar partículas de haz eléctrico. */
  readonly activeEdges: readonly PowerLinkEdge[];
}

/**
 * Grafo BFS puro de Transmisores de Energía sin pérdida (Parte 1A §2.1):
 *  - Transmisor <-> Transmisor: <= 100 m
 *  - Generador <-> Transmisor o Base <-> Transmisor: <= 25 m
 *  - Generador conectado directamente a una base (<= 25 m) mantiene su `baseId`.
 */
export function evaluateTransmitterNetwork(
  transmitters: readonly PowerTransmitterNode[],
  generators: readonly Pick<IPowerGeneratorNode, "id" | "baseId" | "dimensionId" | "location">[],
  baseAnchors: readonly BasePowerAnchor[],
  maxHopMeters = TRANSMITTER_MAX_HOP_METERS,
  maxEndpointMeters = TRANSMITTER_ENDPOINT_MAX_METERS
): TransmitterRoutingResult {
  const txById = new Map(transmitters.map((t) => [t.id, t]));
  const txAdj = new Map<string, string[]>();
  for (const t of transmitters) txAdj.set(t.id, []);

  for (let i = 0; i < transmitters.length; i++) {
    const a = transmitters[i]!;
    for (let j = i + 1; j < transmitters.length; j++) {
      const b = transmitters[j]!;
      if (a.dimensionId !== b.dimensionId) continue;
      if (distance3D(a.location, b.location) <= maxHopMeters) {
        txAdj.get(a.id)!.push(b.id);
        txAdj.get(b.id)!.push(a.id);
      }
    }
  }

  // BFS desde cada base hacia todos los transmisores alcanzables
  const txToBase = new Map<string, { baseId: string; parentLoc: Vector3 }>();
  const activeEdges: PowerLinkEdge[] = [];
  const queue: { txId: string; baseId: string }[] = [];

  for (const anchor of baseAnchors) {
    for (const tx of transmitters) {
      if (tx.dimensionId !== anchor.dimensionId || txToBase.has(tx.id)) continue;
      if (distance3D(anchor.location, tx.location) <= maxEndpointMeters) {
        txToBase.set(tx.id, { baseId: anchor.baseId, parentLoc: anchor.location });
        activeEdges.push({ dimensionId: tx.dimensionId, from: anchor.location, to: tx.location });
        queue.push({ txId: tx.id, baseId: anchor.baseId });
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++]!;
    const currNode = txById.get(curr.txId)!;
    for (const nbId of txAdj.get(curr.txId) ?? []) {
      if (txToBase.has(nbId)) continue;
      const nbNode = txById.get(nbId)!;
      txToBase.set(nbId, { baseId: curr.baseId, parentLoc: currNode.location });
      activeEdges.push({
        dimensionId: currNode.dimensionId,
        from: currNode.location,
        to: nbNode.location,
      });
      queue.push({ txId: nbId, baseId: curr.baseId });
    }
  }

  // Enlazar cada generador a su transmisor más cercano (<= 25 m) si existe ruta hacia una base
  const generatorToBaseId = new Map<string, string>();
  for (const gen of generators) {
    let bestTx: PowerTransmitterNode | undefined;
    let bestDist = maxEndpointMeters;
    for (const tx of transmitters) {
      if (tx.dimensionId !== gen.dimensionId || !txToBase.has(tx.id)) continue;
      const d = distance3D(gen.location, tx.location);
      if (d <= bestDist) {
        bestDist = d;
        bestTx = tx;
      }
    }

    if (bestTx) {
      const targetBaseId = txToBase.get(bestTx.id)!.baseId;
      generatorToBaseId.set(gen.id, targetBaseId);
      activeEdges.push({
        dimensionId: gen.dimensionId,
        from: gen.location,
        to: bestTx.location,
      });
    } else {
      generatorToBaseId.set(gen.id, gen.baseId);
    }
  }

  return { generatorToBaseId, activeEdges };
}

/**
 * Red Eléctrica FIFO avanzada en Grafo + Transmisores de Energía sin pérdida (Parte 1A §2.1).
 *
 * Se inyecta mediante `PelagosBridge.setPowerGridAdapter(...)`, manteniendo 100% compatibilidad
 * con `GeneratorsSystem`, Filtradora, Cargadores 1:1 y pulsos EMP (`applyEmpPulse`).
 */
export class GraphFifoPowerGrid implements IPowerGridAdapter {
  private readonly generators = new Map<string, IPowerGeneratorNode>();
  private readonly transmitters = new Map<string, PowerTransmitterNode>();
  private readonly consumerLoadByBase = new Map<string, number>();
  private routedGeneratorBase = new Map<string, string>();
  private activeEdges: readonly PowerLinkEdge[] = [];
  private runHandle: number | undefined;
  private loaded = false;

  constructor(private readonly baseGraph?: BaseGraphSystem) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const txComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.addTransmitter(event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        this.removeTransmitter(this.key(event.block.dimension.id, event.block.location));
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.recomputeRouting();
        event.player.sendMessage(
          `§b[TRANSMISOR]§r Red activa: §f${this.transmitters.size}§b transmisor(es), §e${this.activeEdges.length}§b enlace(s) sin pérdida (≤100 m entre transmisores / ≤25 m a generador o base).`
        );
      },
    };
    startupEvent.blockComponentRegistry.registerCustomComponent(
      POWER_TRANSMITTER_COMPONENT_ID,
      txComp
    );
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadTransmitters();

    // Migrar cualquier generador ya registrado en el adaptador previo antes de sustituirlo
    const previous = PelagosBridge.getPowerGrid();
    if (previous !== this) {
      PelagosBridge.setPowerGridAdapter(this);
    }

    this.recomputeRouting();
    this.runHandle = system.runInterval(() => {
      this.recomputeRouting();
      this.emitBeamParticles();
    }, 40); // Cada 2 s
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveTransmitters();
  }

  public addTransmitter(dimensionId: string, location: Vector3): PowerTransmitterNode {
    const pos = { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) };
    const id = this.key(dimensionId, pos);
    const node: PowerTransmitterNode = { id, dimensionId, location: pos };
    this.transmitters.set(id, node);
    this.recomputeRouting();
    this.saveTransmitters();
    return node;
  }

  public removeTransmitter(id: string): void {
    this.transmitters.delete(id);
    this.recomputeRouting();
    this.saveTransmitters();
  }

  public getTransmitterCount(): number {
    return this.transmitters.size;
  }

  public getActiveLinkEdges(): readonly PowerLinkEdge[] {
    return this.activeEdges;
  }

  public recomputeRouting(customAnchors?: readonly BasePowerAnchor[]): void {
    const anchors = customAnchors ?? this.baseGraph?.getBaseAnchors() ?? [];
    const res = evaluateTransmitterNetwork(
      Array.from(this.transmitters.values()),
      Array.from(this.generators.values()),
      anchors
    );
    this.routedGeneratorBase = new Map(res.generatorToBaseId);
    this.activeEdges = res.activeEdges;
  }

  // ── IPowerGridAdapter (100% compatible con Parte 2 + Bloque 3) ─────────────

  public registerGenerator(node: IPowerGeneratorNode): void {
    this.generators.set(node.id, node);
    this.recomputeRouting();
  }

  public unregisterGenerator(generatorId: string): void {
    this.generators.delete(generatorId);
    this.routedGeneratorBase.delete(generatorId);
    this.recomputeRouting();
  }

  public getGenerator(generatorId: string): IPowerGeneratorNode | undefined {
    return this.generators.get(generatorId);
  }

  public getResolvedBaseIdForGenerator(generatorId: string): string | undefined {
    const gen = this.generators.get(generatorId);
    if (!gen) return undefined;
    return this.routedGeneratorBase.get(generatorId) ?? gen.baseId;
  }

  public getGeneratorsForBase(baseId: string): readonly IPowerGeneratorNode[] {
    const list: IPowerGeneratorNode[] = [];
    for (const node of this.generators.values()) {
      const effectiveBase = this.routedGeneratorBase.get(node.id) ?? node.baseId;
      if (effectiveBase === baseId) {
        list.push(node);
      }
    }
    list.sort((a, b) => a.createdAtTick - b.createdAtTick);
    return list;
  }

  public produceEnergy(generatorId: string, amount: number, epm: number): void {
    const gen = this.generators.get(generatorId);
    if (!gen) return;
    gen.currentEpm = epm;
    if (amount <= 0) return;

    const selfSpace = Math.max(0, gen.capacity - gen.currentEnergy);
    const toSelf = Math.min(selfSpace, amount);
    gen.currentEnergy += toSelf;
    let remaining = amount - toSelf;
    if (remaining <= 0) return;

    const effectiveBase = this.routedGeneratorBase.get(gen.id) ?? gen.baseId;
    const reverseOrdered = [...this.getGeneratorsForBase(effectiveBase)].reverse();
    for (const other of reverseOrdered) {
      if (remaining <= 0) break;
      if (other.id === gen.id) continue;
      const space = Math.max(0, other.capacity - other.currentEnergy);
      if (space <= 0) continue;
      const add = Math.min(space, remaining);
      other.currentEnergy += add;
      remaining -= add;
    }
  }

  public consumeEnergy(baseId: string, amount: number, consumerEpm = 0): boolean {
    if (consumerEpm > 0) {
      this.consumerLoadByBase.set(baseId, consumerEpm);
    }
    if (amount <= 0) return true;

    const ordered = this.getGeneratorsForBase(baseId);
    let total = 0;
    for (const g of ordered) total += g.currentEnergy;
    if (total < amount) return false;

    // Drenaje estricto FIFO: primero construido se vacía primero
    let rem = amount;
    for (const g of ordered) {
      if (rem <= 0) break;
      if (g.currentEnergy <= 0) continue;
      const take = Math.min(g.currentEnergy, rem);
      g.currentEnergy -= take;
      rem -= take;
    }
    return true;
  }

  public applyEmpPulse(
    dimensionId: string,
    center: Vector3,
    radius: number,
    durationTicks: number,
    nowTick: number
  ): number {
    const rSq = radius * radius;
    let affected = 0;
    for (const node of this.generators.values()) {
      if (node.dimensionId !== dimensionId) continue;
      const dx = node.location.x - center.x;
      const dy = node.location.y - center.y;
      const dz = node.location.z - center.z;
      if (dx * dx + dy * dy + dz * dz <= rSq) {
        node.empDisabledUntilTick = Math.max(node.empDisabledUntilTick ?? 0, nowTick + durationTicks);
        node.currentEpm = 0;
        affected++;
      }
    }
    return affected;
  }

  public getBasePowerStats(baseId: string): BasePowerStats {
    const list = this.getGeneratorsForBase(baseId);
    let stored = 0;
    let capacity = 0;
    let grossEpm = 0;
    for (const node of list) {
      stored += node.currentEnergy;
      capacity += node.capacity;
      grossEpm += node.currentEpm;
    }
    const load = this.consumerLoadByBase.get(baseId) ?? 0;
    return {
      baseId,
      stored,
      capacity,
      netEpm: grossEpm - load,
      hasPower: stored > 0.01,
      generatorCount: list.length,
    };
  }

  private emitBeamParticles(): void {
    for (const edge of this.activeEdges) {
      let dim;
      try {
        dim = world.getDimension(edge.dimensionId);
      } catch {
        continue;
      }
      // 3 partículas sutiles distribuidas a lo largo del haz eléctrico (25%, 50%, 75%)
      for (const t of [0.25, 0.5, 0.75]) {
        try {
          dim.spawnParticle("minecraft:blue_flame_particle", {
            x: edge.from.x + 0.5 + (edge.to.x - edge.from.x) * t,
            y: edge.from.y + 0.65 + (edge.to.y - edge.from.y) * t,
            z: edge.from.z + 0.5 + (edge.to.z - edge.from.z) * t,
          });
        } catch {
          // Chunk descargado
        }
      }
    }
  }

  private key(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadTransmitters(): void {
    const raw = loadShardedWorldString(TRANSMITTERS_SHARD_PREFIX);
    if (!raw) return;
    try {
      const list = JSON.parse(raw) as PowerTransmitterNode[];
      if (Array.isArray(list)) {
        for (const t of list) if (t?.id) this.transmitters.set(t.id, t);
      }
    } catch {
      // Ignorar
    }
  }

  private saveTransmitters(): void {
    saveShardedWorldString(
      TRANSMITTERS_SHARD_PREFIX,
      JSON.stringify(Array.from(this.transmitters.values()))
    );
  }
}
