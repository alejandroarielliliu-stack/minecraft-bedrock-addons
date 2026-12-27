import {
  type BlockCustomComponent,
  type Dimension,
  EntityComponentTypes,
  EquipmentSlot,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import {
  BASE_PIECE_BY_BLOCK_ID,
  DEPENDENT_INTERIOR_BLOCK_IDS,
} from "../config/basePieces.js";
import { HABITAT_BUILDER_ITEM_ID, REPAIR_TOOL_ITEM_ID } from "../config/gear.js";
import { SEA_LEVEL_Y, getEffectiveDepthMeters } from "../config/zones.js";
import {
  PelagosBridge,
  type HabitatSafeContext,
  type IPart1HabitatProvider,
  type MoonpoolDockAnchor,
} from "../contracts/part1Bridge.js";
import { distance3D } from "../core/mathUtils.js";
import { isSurvivalLikeGameMode, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { GameModeManager } from "./gameModes.js";

export const BASE_PIECE_COMPONENT_ID = "pelagos:base_piece_behavior";
export const BULKHEAD_COMPONENT_ID = "pelagos:bulkhead_behavior";
export const HULL_BREACH_BLOCK_ID = "pelagos:hull_breach";
export const HULL_BREACH_COMPONENT_ID = "pelagos:hull_breach_behavior";

const BASE_GRAPH_SHARD_PREFIX = "pelagos:base_graph_v1";

/** Integridad inicial exacta de cada grafo de base conectado (Parte 1A §1.2). */
export const BASE_INITIAL_INTEGRITY = 10.0;
/** Distancia máxima de conexión estructural entre piezas adyacentes del grafo (en bloques). */
export const BASE_NODE_LINK_DISTANCE = 6.5;

export interface BasePieceNode {
  readonly id: string;
  readonly blockTypeId: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  /** Solo relevante para `pelagos:bulkhead`: `false` = cerrado (estanco), `true` = abierto. */
  isOpen?: boolean;
  /** Sobrescritura opcional de profundidad para pruebas unitarias deterministas. */
  depthMetersOverride?: number;
  isAboveWaterOverride?: boolean;
}

export interface HullBreachRecord {
  readonly id: string;
  readonly pieceId: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  readonly cause: "low_integrity" | "tiger_plant";
}

export interface BaseCompartmentEvaluation {
  readonly compartmentId: string;
  readonly pieceIds: readonly string[];
  readonly breachIds: readonly string[];
  readonly isFlooded: boolean;
  readonly isAboveWater: boolean;
}

export interface BaseGraphEvaluation {
  readonly baseId: string;
  readonly dimensionId: string;
  readonly pieceIds: readonly string[];
  readonly integrity: number;
  readonly maxDepthFactor: number;
  readonly hasLargeRoom: boolean;
  readonly isEntirelyAboveWater: boolean;
  readonly compartments: readonly BaseCompartmentEvaluation[];
  readonly pieceToCompartmentId: ReadonlyMap<string, string>;
  readonly floodedCompartmentCount: number;
  readonly totalBreaches: number;
}

export interface DeconstructValidation {
  readonly ok: boolean;
  readonly reason?: string;
}

/**
 * Fórmula exacta Parte 1A §1.2 — Factor de penalización por profundidad:
 *  - Sobre el agua (`isAboveWater || depthMeters <= 0`): 0 (sin penalización).
 *  - 0..100 m bajo el agua: 1.0
 *  - > 100 m bajo el agua: `1 + 0.001 * (Profundidad - 100)`
 */
export function computeDepthIntegrityFactor(
  depthMeters: number,
  isAboveWater = false
): number {
  if (isAboveWater || depthMeters <= 0) {
    return 0;
  }
  if (depthMeters <= 100) {
    return 1.0;
  }
  return Math.round((1 + 0.001 * (depthMeters - 100)) * 100000) / 100000;
}

/**
 * Calcula la contribución exacta de una pieza estructural a la integridad del grafo:
 *  - Positivas (+7, +3, +2): siempre suman su valor completo.
 *  - Negativas (-0.5..-8): sobre el agua cuestan 0; bajo el agua se multiplican por `computeDepthIntegrityFactor`.
 */
export function computePieceIntegrityDelta(
  integrityWeight: number,
  depthMeters: number,
  isAboveWater = false
): number {
  if (integrityWeight >= 0) {
    return integrityWeight;
  }
  if (isAboveWater || depthMeters <= 0) {
    return 0;
  }
  const factor = computeDepthIntegrityFactor(depthMeters, false);
  return Math.round(integrityWeight * factor * 10000) / 10000;
}

/**
 * Evaluador puro del Grafo de Bases, Integridad del Casco y Partición de Inundación por Mamparos
 * (Parte 1A §1.2 y §1.3).
 *
 * - Agrupa piezas conectadas (<= `linkDistance`) en grafos de base independientes (base +10.0).
 * - Dentro de cada grafo, un Mamparo CERRADO (`isOpen === false`) bloquea el flujo de inundación
 *   entre compartimentos vecinos; abrirlo une los compartimentos y propaga cualquier fuga activa.
 * - Un compartimento está inundado (`isFlooded = true`) si y solo si contiene al menos 1 brecha activa
 *   y NO está sobre el nivel del agua.
 */
export function evaluateAllBaseGraphs(
  pieces: readonly BasePieceNode[],
  breaches: readonly HullBreachRecord[],
  linkDistance = BASE_NODE_LINK_DISTANCE,
  depthResolver: (y: number) => number = getEffectiveDepthMeters
): BaseGraphEvaluation[] {
  const pieceById = new Map<string, BasePieceNode>(pieces.map((p) => [p.id, p]));
  const adj = new Map<string, string[]>();
  for (const p of pieces) adj.set(p.id, []);

  for (let i = 0; i < pieces.length; i++) {
    const a = pieces[i]!;
    for (let j = i + 1; j < pieces.length; j++) {
      const b = pieces[j]!;
      if (a.dimensionId !== b.dimensionId) continue;
      if (distance3D(a.location, b.location) <= linkDistance) {
        adj.get(a.id)!.push(b.id);
        adj.get(b.id)!.push(a.id);
      }
    }
  }

  // 1. Componentes conexas -> cada componente es una Base independiente
  const visited = new Set<string>();
  const graphs: BaseGraphEvaluation[] = [];

  for (const seed of pieces) {
    if (visited.has(seed.id)) continue;
    const compIds: string[] = [];
    const queue = [seed.id];
    visited.add(seed.id);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      compIds.push(curr);
      for (const nxt of adj.get(curr) ?? []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }

    compIds.sort();
    const baseId = `graph_${compIds[0]}`;

    // 2. Integridad acumulada (+10.0 base + suma de deltas)
    let integrity = BASE_INITIAL_INTEGRITY;
    let maxDepthFactor = 0;
    let hasLargeRoom = false;
    let allAboveWater = true;

    for (const id of compIds) {
      const node = pieceById.get(id)!;
      const spec = BASE_PIECE_BY_BLOCK_ID.get(node.blockTypeId);
      const weight = spec?.integrityWeight ?? 0;
      if (spec?.roomClass === "large_room") hasLargeRoom = true;

      const isAbove = node.isAboveWaterOverride ?? node.location.y > SEA_LEVEL_Y;
      if (!isAbove) allAboveWater = false;

      const depthM = node.depthMetersOverride ?? (isAbove ? 0 : depthResolver(node.location.y));
      const factor = computeDepthIntegrityFactor(depthM, isAbove);
      if (factor > maxDepthFactor) maxDepthFactor = factor;

      integrity += computePieceIntegrityDelta(weight, depthM, isAbove);
    }
    integrity = Math.round(integrity * 1000) / 1000;

    // 3. Partición en compartimentos estancos respetando Mamparos cerrados
    // Los mamparos cerrados actúan como barrera impermeable: no transmiten inundación a vecinos.
    const compVisited = new Set<string>();
    const compartments: BaseCompartmentEvaluation[] = [];
    const pieceToCompartmentId = new Map<string, string>();
    const breachesByPiece = new Map<string, HullBreachRecord[]>();

    for (const br of breaches) {
      if (!compIds.includes(br.pieceId)) continue;
      const arr = breachesByPiece.get(br.pieceId) ?? [];
      arr.push(br);
      breachesByPiece.set(br.pieceId, arr);
    }

    const isClosedBulkhead = (node: BasePieceNode): boolean => {
      const spec = BASE_PIECE_BY_BLOCK_ID.get(node.blockTypeId);
      return spec?.isBulkhead === true && node.isOpen !== true;
    };

    let compartmentIdx = 0;
    for (const startId of compIds) {
      if (compVisited.has(startId)) continue;
      const startNode = pieceById.get(startId)!;
      const compartmentId = `${baseId}:c${compartmentIdx++}`;

      if (isClosedBulkhead(startNode)) {
        // Un mamparo cerrado forma su propia barrera sellada
        compVisited.add(startId);
        pieceToCompartmentId.set(startId, compartmentId);
        const brs = breachesByPiece.get(startId) ?? [];
        const isAbove = startNode.isAboveWaterOverride ?? startNode.location.y > SEA_LEVEL_Y;
        compartments.push({
          compartmentId,
          pieceIds: [startId],
          breachIds: brs.map((b) => b.id),
          isFlooded: !isAbove && brs.length > 0,
          isAboveWater: isAbove,
        });
        continue;
      }

      const subIds: string[] = [];
      const q = [startId];
      compVisited.add(startId);

      while (q.length > 0) {
        const curId = q.shift()!;
        subIds.push(curId);
        pieceToCompartmentId.set(curId, compartmentId);

        for (const nbId of adj.get(curId) ?? []) {
          if (compVisited.has(nbId)) continue;
          const nbNode = pieceById.get(nbId)!;
          if (isClosedBulkhead(nbNode)) {
            // Barrera estanca cerrada: no cruzar al otro compartimento
            continue;
          }
          compVisited.add(nbId);
          q.push(nbId);
        }
      }

      const brIds: string[] = [];
      let subAbove = true;
      for (const pid of subIds) {
        const n = pieceById.get(pid)!;
        if (!(n.isAboveWaterOverride ?? n.location.y > SEA_LEVEL_Y)) subAbove = false;
        for (const b of breachesByPiece.get(pid) ?? []) brIds.push(b.id);
      }

      compartments.push({
        compartmentId,
        pieceIds: subIds,
        breachIds: brIds,
        isFlooded: !subAbove && brIds.length > 0,
        isAboveWater: subAbove,
      });
    }

    const floodedCompartmentCount = compartments.filter((c) => c.isFlooded).length;
    const totalBreaches = compartments.reduce((acc, c) => acc + c.breachIds.length, 0);

    graphs.push({
      baseId,
      dimensionId: seed.dimensionId,
      pieceIds: compIds,
      integrity,
      maxDepthFactor,
      hasLargeRoom,
      isEntirelyAboveWater: allAboveWater,
      compartments,
      pieceToCompartmentId,
      floodedCompartmentCount,
      totalBreaches,
    });
  }

  return graphs;
}

/**
 * Validación pura de Desconstrucción 100% (Parte 1A §1.4):
 * Bloquea si hay hijos dependientes o contenedores/taquillas con objetos dentro.
 */
export function evaluateDeconstructGuard(
  hasDependentChildren: boolean,
  hasOccupiedContainers: boolean
): DeconstructValidation {
  if (hasOccupiedContainers) {
    return {
      ok: false,
      reason: "Desconstrucción bloqueada: vacía primero las taquillas o contenedores de este módulo.",
    };
  }
  if (hasDependentChildren) {
    return {
      ok: false,
      reason: "Desconstrucción bloqueada: retira primero los módulos, estaciones o muebles dependientes.",
    };
  }
  return { ok: true };
}

/**
 * Sistema de Bases Modulares con Grafo de Integridad, Inundación por Mamparos,
 * Brechas Reparables y Desconstrucción 100% (Parte 1A §1).
 *
 * Se registra con `PelagosBridge.registerHabitatProvider(provider, true)` (`priorityFront = true`).
 */
export class BaseGraphSystem {
  private readonly pieces = new Map<string, BasePieceNode>();
  private readonly breaches = new Map<string, HullBreachRecord>();
  private cachedGraphs: BaseGraphEvaluation[] = [];
  private readonly pieceToGraph = new Map<string, BaseGraphEvaluation>();
  private readonly lowIntegrityAlerted = new Set<string>();
  private runHandle: number | undefined;
  private loaded = false;

  constructor(private readonly gameModes: GameModeManager) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const pieceComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.addPiece(event.block.typeId, event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        const id = this.key(event.block.dimension.id, event.block.location);
        this.removePieceAndBreaches(id);
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const held = event.player
          .getComponent(EntityComponentTypes.Equippable)
          ?.getEquipment(EquipmentSlot.Mainhand);
        if (held?.typeId === HABITAT_BUILDER_ITEM_ID && event.player.isSneaking) {
          this.tryDeconstructPiece(event.player, event.block.dimension, event.block.location);
          return;
        }
        // Si es Moonpool o módulo habitable sin UI propia, mostrar estado rápido de integridad
        if (event.player.isSneaking) {
          const id = this.key(event.block.dimension.id, event.block.location);
          const graph = this.pieceToGraph.get(id);
          if (graph) {
            const compId = graph.pieceToCompartmentId.get(id);
            const comp = graph.compartments.find((c) => c.compartmentId === compId);
            event.player.sendMessage(
              `§3[BASE]§r Integridad: §f${graph.integrity.toFixed(2)} §7| Factor prof: §f${graph.maxDepthFactor.toFixed(3)}x §7| Compartimento: ${comp?.isFlooded ? "§cINUNDADO" : "§aSECO"} §7(Brechas: ${graph.totalBreaches})`
            );
          }
        }
      },
    };

    const bulkheadComp: BlockCustomComponent = {
      onPlace: (event) => {
        // Por defecto un Mamparo se instala CERRADO (estanco) para proteger el compartimento
        this.addPiece(event.block.typeId, event.block.dimension.id, event.block.location, false);
      },
      onPlayerBreak: (event) => {
        const id = this.key(event.block.dimension.id, event.block.location);
        this.removePieceAndBreaches(id);
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const held = event.player
          .getComponent(EntityComponentTypes.Equippable)
          ?.getEquipment(EquipmentSlot.Mainhand);
        if (held?.typeId === HABITAT_BUILDER_ITEM_ID && event.player.isSneaking) {
          this.tryDeconstructPiece(event.player, event.block.dimension, event.block.location);
          return;
        }
        this.toggleBulkhead(event.player, event.block.dimension.id, event.block.location);
      },
    };

    const breachComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.tryRepairBreach(event.player, event.block.dimension, event.block.location);
      },
      onPlayerBreak: (event) => {
        const key = this.key(event.block.dimension.id, event.block.location);
        for (const [bid, br] of this.breaches) {
          if (this.key(br.dimensionId, br.location) === key) {
            this.breaches.delete(bid);
          }
        }
        this.recomputeGraphs();
        this.saveAll();
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(BASE_PIECE_COMPONENT_ID, pieceComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(BULKHEAD_COMPONENT_ID, bulkheadComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(HULL_BREACH_COMPONENT_ID, breachComp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();
    this.recomputeGraphs();

    // 1. Registrar proveedor prioritario (`priorityFront = true`) en PelagosBridge (§1.1)
    const provider: IPart1HabitatProvider = {
      getPlayerHabitat: (player) => this.findHabitatContextAt(player.dimension.id, player.location),
      findHabitatAtLocation: (dimId, loc) => this.findHabitatContextAt(dimId, loc),
      getHabitatById: (habitatId) => this.getHabitatContextById(habitatId),
    };
    PelagosBridge.registerHabitatProvider(provider, true);

    // 2. Exponer Moonpools para futuro acoplamiento de vehículos en Parte 1C
    PelagosBridge.setMoonpoolProvider(() => this.getMoonpoolAnchors());

    // 3. Suscribirse a impactos de Planta Tigre (§1.3) para abrir brechas reales en la base
    PelagosBridge.registerTigerPlantBaseHitListener((dimensionId, blockLoc) => {
      const piece = this.findNearestPiece(dimensionId, blockLoc, 8);
      if (piece) {
        this.openBreachOnPiece(piece, "tiger_plant");
      }
    });

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, 20);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveAll();
  }

  public getAllGraphs(): readonly BaseGraphEvaluation[] {
    return this.cachedGraphs;
  }

  public getBaseAnchors(): { baseId: string; dimensionId: string; location: Vector3 }[] {
    const out: { baseId: string; dimensionId: string; location: Vector3 }[] = [];
    for (const g of this.cachedGraphs) {
      for (const pid of g.pieceIds) {
        const p = this.pieces.get(pid);
        if (p) {
          out.push({ baseId: g.baseId, dimensionId: p.dimensionId, location: p.location });
        }
      }
    }
    return out;
  }

  public getGraphForLocation(
    dimensionId: string,
    location: Vector3,
    maxDistance = 10
  ): { graph: BaseGraphEvaluation; piece: BasePieceNode; compartment: BaseCompartmentEvaluation } | undefined {
    const piece = this.findNearestPiece(dimensionId, location, maxDistance);
    if (!piece) return undefined;
    const graph = this.pieceToGraph.get(piece.id);
    if (!graph) return undefined;
    const compId = graph.pieceToCompartmentId.get(piece.id);
    const compartment = graph.compartments.find((c) => c.compartmentId === compId) ?? graph.compartments[0];
    if (!compartment) return undefined;
    return { graph, piece, compartment };
  }

  public addPiece(
    blockTypeId: string,
    dimensionId: string,
    location: Vector3,
    isOpen?: boolean
  ): BasePieceNode {
    const pos = { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) };
    const id = this.key(dimensionId, pos);
    const node: BasePieceNode = {
      id,
      blockTypeId,
      dimensionId,
      location: pos,
      isOpen,
    };
    this.pieces.set(id, node);
    this.recomputeGraphs();
    this.checkIntegrityBreaches(id);
    this.saveAll();
    return node;
  }

  private removePieceAndBreaches(pieceId: string): void {
    this.pieces.delete(pieceId);
    for (const [bid, br] of this.breaches) {
      if (br.pieceId === pieceId) this.breaches.delete(bid);
    }
    this.recomputeGraphs();
    this.saveAll();
  }

  private toggleBulkhead(player: Player, dimensionId: string, loc: Vector3): void {
    const id = this.key(dimensionId, loc);
    let node = this.pieces.get(id);
    if (!node) {
      node = this.addPiece("pelagos:bulkhead", dimensionId, loc, false);
    }
    node.isOpen = !node.isOpen;
    this.recomputeGraphs();
    this.saveAll();

    const graph = this.pieceToGraph.get(id);
    try {
      player.playSound(node.isOpen ? "block.iron_trapdoor.open" : "block.iron_trapdoor.close", {
        volume: 0.75,
        pitch: 0.85,
      });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      node.isOpen
        ? `§e[MAMPARO]§r Abierto — compartimentos conectados (${graph?.floodedCompartmentCount ?? 0} inundados).`
        : `§a[MAMPARO]§r Cerrado (sello estanco activo — aísla inundaciones en compartimentos vecinos).`
    );
  }

  private tryRepairBreach(player: Player, dimension: Dimension, loc: Vector3): void {
    const held = player
      .getComponent(EntityComponentTypes.Equippable)
      ?.getEquipment(EquipmentSlot.Mainhand);
    if (held?.typeId !== REPAIR_TOOL_ITEM_ID && !this.gameModes.isCreative(player)) {
      player.sendMessage("§e[BRECHA]§r Usa la §bHerramienta Reparadora§r (`pelagos:repair_tool`) para sellar esta brecha.");
      return;
    }

    const bKey = this.key(dimension.id, loc);
    let repairedPieceId: string | undefined;
    for (const [bid, br] of this.breaches) {
      if (this.key(br.dimensionId, br.location) === bKey) {
        repairedPieceId = br.pieceId;
        this.breaches.delete(bid);
      }
    }

    const blk = tryGetBlock(dimension, loc);
    if (blk?.typeId === HULL_BREACH_BLOCK_ID) {
      try {
        blk.setType("minecraft:air");
      } catch {
        // Ignorar
      }
    }

    this.recomputeGraphs();
    this.saveAll();

    try {
      player.playSound("random.anvil_use", { volume: 0.55, pitch: 1.35 });
    } catch {
      // Ignorar
    }

    const graph = repairedPieceId ? this.pieceToGraph.get(repairedPieceId) : undefined;
    if (graph && graph.integrity >= 0 && graph.floodedCompartmentCount === 0) {
      this.lowIntegrityAlerted.delete(graph.baseId);
      player.sendMessage(
        `§a§l[BASE]§r ¡Brecha sellada! Integridad ${graph.integrity.toFixed(2)} ≥ 0 — el compartimento se ha drenado y restaurado el oxígeno.`
      );
    } else if (graph && graph.integrity < 0) {
      player.sendMessage(
        `§e[BASE]§r Brecha sellada, pero la integridad sigue en §c${graph.integrity.toFixed(2)}§e (< 0). Añade Refuerzos (+7), Mamparos (+3) o Cimientos (+2).`
      );
    } else {
      player.sendMessage("§a[BASE]§r Brecha sellada.");
    }
  }

  private tryDeconstructPiece(player: Player, dimension: Dimension, loc: Vector3): void {
    const id = this.key(dimension.id, loc);
    const node = this.pieces.get(id);
    const blk = tryGetBlock(dimension, loc);
    const typeId = node?.blockTypeId ?? blk?.typeId;
    if (!typeId) return;

    const spec = BASE_PIECE_BY_BLOCK_ID.get(typeId);
    if (!spec) return;

    // 1. Verificar contenedores / taquillas con objetos en el radio del módulo (§1.4)
    const r = Math.max(2, spec.interiorRadius);
    const min: Vector3 = { x: Math.floor(loc.x) - r, y: Math.floor(loc.y) - 1, z: Math.floor(loc.z) - r };
    const max: Vector3 = { x: Math.floor(loc.x) + r, y: Math.floor(loc.y) + 3, z: Math.floor(loc.z) + r };
    const hasOccupied = PelagosBridge.hasOccupiedContainerInBox(dimension.id, min, max);

    // 2. Verificar módulos hijos o muebles dependientes encima/dentro si es una sala o compartimento
    let hasChildren = false;
    if (!spec.isChildAttachment) {
      for (const other of this.pieces.values()) {
        if (other.id === id || other.dimensionId !== dimension.id) continue;
        const otherSpec = BASE_PIECE_BY_BLOCK_ID.get(other.blockTypeId);
        if (otherSpec?.isChildAttachment && distance3D(other.location, loc) <= 2.2) {
          hasChildren = true;
          break;
        }
      }
      if (!hasChildren) {
        const cx = Math.floor(loc.x);
        const cy = Math.floor(loc.y);
        const cz = Math.floor(loc.z);
        for (let dx = -1; dx <= 1 && !hasChildren; dx++) {
          for (let dy = 0; dy <= 2 && !hasChildren; dy++) {
            for (let dz = -1; dz <= 1 && !hasChildren; dz++) {
              if (dx === 0 && dy === 0 && dz === 0) continue;
              const nb = tryGetBlock(dimension, { x: cx + dx, y: cy + dy, z: cz + dz });
              if (nb && DEPENDENT_INTERIOR_BLOCK_IDS.has(nb.typeId)) {
                hasChildren = true;
              }
            }
          }
        }
      }
    }

    const guard = evaluateDeconstructGuard(hasChildren, hasOccupied);
    if (!guard.ok) {
      player.sendMessage(`§c[CONSTRUCTOR]§r ${guard.reason}`);
      try {
        player.playSound("note.bass", { volume: 0.6, pitch: 0.7 });
      } catch {
        // Ignorar
      }
      return;
    }

    // Retirar bloque y devolver 100% de materiales
    if (blk) {
      try {
        blk.setType(Math.floor(loc.y) <= SEA_LEVEL_Y ? "minecraft:water" : "minecraft:air");
      } catch {
        // Ignorar
      }
    }
    this.removePieceAndBreaches(id);

    if (isSurvivalLikeGameMode(player)) {
      const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
      for (const ing of spec.ingredients) {
        const stack = new ItemStack(ing.itemId, ing.count);
        const left = inv ? inv.addItem(stack) : stack;
        if (left) dimension.spawnItem(left, player.location);
      }
    }

    try {
      player.playSound("dig.copper", { volume: 0.7, pitch: 0.95 });
    } catch {
      // Ignorar
    }
    player.sendMessage(`§a[CONSTRUCTOR]§r ${spec.displayName} desconstruido (100% de materiales devueltos).`);
  }

  private openBreachOnPiece(piece: BasePieceNode, cause: HullBreachRecord["cause"]): void {
    const isAbove = piece.isAboveWaterOverride ?? piece.location.y > SEA_LEVEL_Y;
    if (isAbove) return;

    const breachLoc: Vector3 = {
      x: piece.location.x,
      y: piece.location.y + 1,
      z: piece.location.z,
    };
    const bid = `breach:${piece.id}:${cause}`;
    if (this.breaches.has(bid)) return;

    this.breaches.set(bid, {
      id: bid,
      pieceId: piece.id,
      dimensionId: piece.dimensionId,
      location: breachLoc,
      cause,
    });

    try {
      const dim = world.getDimension(piece.dimensionId);
      const blk = tryGetBlock(dim, breachLoc);
      if (blk && (blk.typeId === "minecraft:air" || blk.typeId === "minecraft:water")) {
        blk.setType(HULL_BREACH_BLOCK_ID);
      }
    } catch {
      // Ignorar en chunks descargados
    }

    this.recomputeGraphs();
    this.saveAll();

    world.sendMessage(
      `§c§l[PDA — ALERTA DE CASCO]§r ¡Brecha detectada en base (${piece.location.x}, ${piece.location.y}, ${piece.location.z})! Sella con Herramienta Reparadora y cierra Mamparos.`
    );
  }

  private checkIntegrityBreaches(changedPieceId: string): void {
    const graph = this.pieceToGraph.get(changedPieceId);
    if (!graph || graph.isEntirelyAboveWater) return;

    if (graph.integrity < 0) {
      // Abrir brecha si el grafo aún no tiene una brecha por integridad
      const hasIntegrityBreach = Array.from(this.breaches.values()).some(
        (b) => graph.pieceIds.includes(b.pieceId) && b.cause === "low_integrity"
      );
      if (!hasIntegrityBreach) {
        const targetPiece = this.pieces.get(changedPieceId);
        if (targetPiece) {
          this.openBreachOnPiece(targetPiece, "low_integrity");
        }
      }
      if (!this.lowIntegrityAlerted.has(graph.baseId)) {
        this.lowIntegrityAlerted.add(graph.baseId);
        world.sendMessage(
          `§c[PDA]§r Integridad del casco crítica (${graph.integrity.toFixed(2)} < 0.0). Se han abierto brechas — refuerza la base y repara las fugas.`
        );
      }
    } else if (graph.totalBreaches === 0) {
      this.lowIntegrityAlerted.delete(graph.baseId);
    }
  }

  private tick(): void {
    // Partículas de agua/chorros en brechas activas
    for (const br of this.breaches.values()) {
      try {
        const dim = world.getDimension(br.dimensionId);
        dim.spawnParticle("minecraft:water_splash_particle", {
          x: br.location.x + 0.5,
          y: br.location.y + 0.5,
          z: br.location.z + 0.5,
        });
      } catch {
        // Ignorar
      }
    }
  }

  private findHabitatContextAt(dimensionId: string, location: Vector3): HabitatSafeContext | undefined {
    const match = this.getGraphForLocation(dimensionId, location, 6.0);
    if (!match) return undefined;
    const { graph, piece, compartment } = match;
    const spec = BASE_PIECE_BY_BLOCK_ID.get(piece.blockTypeId);
    const radius = Math.max(2.5, spec?.interiorRadius ?? 3);
    if (distance3D(location, piece.location) > radius) return undefined;

    const powerStats = PelagosBridge.getPowerGrid().getBasePowerStats(graph.baseId);
    const isAboveWater = compartment.isAboveWater;
    // Piezas sobre el agua proveen aire aunque la base no tenga energía (§1.2)
    const hasPower = isAboveWater ? true : powerStats.generatorCount === 0 ? true : powerStats.hasPower;

    return {
      kind: "base",
      id: graph.baseId,
      dimensionId,
      respawnLocation: {
        x: piece.location.x + 0.5,
        y: piece.location.y + 1.0,
        z: piece.location.z + 0.5,
      },
      hasPower,
      isFlooded: compartment.isFlooded,
      isAboveWater,
      roomClass: graph.hasLargeRoom ? "large_room" : "multipurpose",
    };
  }

  private getHabitatContextById(habitatId: string): HabitatSafeContext | undefined {
    const g = this.cachedGraphs.find((x) => x.baseId === habitatId);
    if (!g) return undefined;
    const first = this.pieces.get(g.pieceIds[0]!);
    if (!first) return undefined;
    return this.findHabitatContextAt(first.dimensionId, first.location);
  }

  private getMoonpoolAnchors(): MoonpoolDockAnchor[] {
    const anchors: MoonpoolDockAnchor[] = [];
    for (const p of this.pieces.values()) {
      if (p.blockTypeId !== "pelagos:moonpool") continue;
      const g = this.pieceToGraph.get(p.id);
      anchors.push({
        id: p.id,
        baseId: g?.baseId ?? p.id,
        dimensionId: p.dimensionId,
        location: p.location,
      });
    }
    return anchors;
  }

  private findNearestPiece(
    dimensionId: string,
    location: Vector3,
    maxDistance: number
  ): BasePieceNode | undefined {
    let best: BasePieceNode | undefined;
    let bestDist = maxDistance;
    for (const p of this.pieces.values()) {
      if (p.dimensionId !== dimensionId) continue;
      const d = distance3D(location, p.location);
      if (d <= bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  private recomputeGraphs(): void {
    this.cachedGraphs = evaluateAllBaseGraphs(
      Array.from(this.pieces.values()),
      Array.from(this.breaches.values())
    );
    this.pieceToGraph.clear();
    for (const g of this.cachedGraphs) {
      for (const pid of g.pieceIds) {
        this.pieceToGraph.set(pid, g);
      }
    }
  }

  private key(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadAll(): void {
    const raw = loadShardedWorldString(BASE_GRAPH_SHARD_PREFIX);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { pieces?: BasePieceNode[]; breaches?: HullBreachRecord[] };
      for (const p of parsed.pieces ?? []) if (p?.id) this.pieces.set(p.id, p);
      for (const b of parsed.breaches ?? []) if (b?.id) this.breaches.set(b.id, b);
    } catch {
      // Ignorar
    }
  }

  private saveAll(): void {
    saveShardedWorldString(
      BASE_GRAPH_SHARD_PREFIX,
      JSON.stringify({
        pieces: Array.from(this.pieces.values()),
        breaches: Array.from(this.breaches.values()),
      })
    );
  }
}
