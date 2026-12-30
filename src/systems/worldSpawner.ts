import { type Dimension, ItemStack, type Vector3, system, world } from "@minecraft/server";
import { pickWeightedEntry, resolveBiomeAt } from "../config/biomes.js";
import {
  LARGE_DEPOSIT_KYANITE_BLOCK_ID,
  REEFBACK_BARNACLE_BLOCK_ID,
} from "../config/outcrop_config.js";
import { METAL_SALVAGE_ITEM_ID } from "../config/resources.js";
import { SEA_LEVEL_Y, getEffectiveDepthMeters } from "../config/zones.js";
import { tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import { SULFUR_PLANT_BLOCK_ID, type FaunaSystem } from "./fauna.js";
import { TIGER_PLANT_BLOCK_ID, type FaunaExtendedSystem } from "./faunaExtended.js";
import {
  CRABSQUID_ENTITY_ID,
  LAVA_LARVA_ENTITY_ID,
  MESMER_ENTITY_ID,
  WARPER_ENTITY_ID,
} from "./faunaPart1B.js";
import {
  BRAIN_CORAL_NODE_BLOCK_ID,
  PHYSICAL_FLORA_NODE_IDS,
  type FloraNodesSystem,
} from "./floraNodes.js";
import { ACID_BRINE_BLOCK_ID, THERMAL_VENT_BLOCK_ID } from "./hazards.js";
import { SEA_TREADER_ENTITY_ID } from "./leviathans.js";
import {
  BLUEPRINT_FRAGMENT_BLOCK_ID,
  DATA_BOX_BLOCK_ID,
  type ProgressionSystem,
} from "./progression.js";
import { SUPPLY_CRATE_BLOCK_ID, TIME_CAPSULE_BLOCK_ID } from "./worldProps.js";

const SEEDED_ZONES_SHARD_PREFIX = "pelagos:world_spawner_chunks_v1";
const MAX_TRACKED_CHUNKS = 3500;
const OVERWORLD_ID = "minecraft:overworld";

const NATURAL_FLOOR_BLOCKS = new Set<string>([
  "minecraft:sand",
  "minecraft:gravel",
  "minecraft:dirt",
  "minecraft:clay",
  "minecraft:stone",
  "minecraft:sandstone",
  "minecraft:deepslate",
  "minecraft:tuff",
  "minecraft:magma",
  // Materiales sólidos del terreno R06. Las plantas no son soporte.
  "pelagos:bajio_nacar",
  "pelagos:bajio_conchilla",
  "pelagos:bajio_caliza",
  "pelagos:bajio_arrecife",
  "pelagos:bajio_jade",
  "pelagos:bajio_gruta",
  "pelagos:bajio_azufre",
  "pelagos:bosque_limo",
  "pelagos:bosque_hojarasca",
  "pelagos:bosque_arenisca",
  "pelagos:bosque_pizarra",
  "pelagos:bosque_rizoma",
  "pelagos:bosque_musgo",
  "pelagos:bosque_dolomia",
  "pelagos:meseta_duna",
  "pelagos:meseta_grava",
  "pelagos:meseta_bermellon",
  "pelagos:meseta_granate",
  "pelagos:meseta_estratos",
  "pelagos:meseta_pilar",
  "pelagos:meseta_oxido",
]);

const PLACEABLE_RESOURCE_BLOCKS = new Set<string>([
  "pelagos:limestone_outcrop",
  "pelagos:sandstone_outcrop",
  "pelagos:shale_outcrop",
  SULFUR_PLANT_BLOCK_ID,
  REEFBACK_BARNACLE_BLOCK_ID,
  THERMAL_VENT_BLOCK_ID,
  ACID_BRINE_BLOCK_ID,
  LARGE_DEPOSIT_KYANITE_BLOCK_ID,
  TIGER_PLANT_BLOCK_ID,
  SUPPLY_CRATE_BLOCK_ID,
  TIME_CAPSULE_BLOCK_ID,
  ...PHYSICAL_FLORA_NODE_IDS,
]);

export interface Part1BFaunaSpawnRule {
  readonly minDepthMeters: number;
  readonly maxDepthMeters: number;
  readonly maxNearby: number;
  readonly herdMin: number;
  readonly herdMax: number;
}

/**
 * Reglas de profundidad y caps por jugador para la fauna Parte 1B en el spawner natural
 * (mantiene FPS fluidos en móvil y respeta capas canónicas).
 */
export const PART1B_FAUNA_SPAWN_RULES: ReadonlyMap<string, Part1BFaunaSpawnRule> = new Map([
  [CRABSQUID_ENTITY_ID, { minDepthMeters: 200, maxDepthMeters: 630, maxNearby: 2, herdMin: 1, herdMax: 1 }],
  [WARPER_ENTITY_ID, { minDepthMeters: 120, maxDepthMeters: 1380, maxNearby: 2, herdMin: 1, herdMax: 1 }],
  [LAVA_LARVA_ENTITY_ID, { minDepthMeters: 900, maxDepthMeters: 1620, maxNearby: 4, herdMin: 1, herdMax: 2 }],
  [MESMER_ENTITY_ID, { minDepthMeters: 40, maxDepthMeters: 996, maxNearby: 2, herdMin: 1, herdMax: 1 }],
  [SEA_TREADER_ENTITY_ID, { minDepthMeters: 170, maxDepthMeters: 480, maxNearby: 4, herdMin: 2, herdMax: 3 }],
]);

/**
 * Spawner ponderado por los 22 Biomas al cargar cada chunk oceánico por primera vez
 * (Parte 2 §3.1 + Bloque 4 §1.2, §3 y §5.1).
 *  - Genera recursos, Cajas de Datos, Fragmentos escaneables, Plantas Tigre,
 *    peces comestibles nadando y fauna Bloque 4 según los pesos del bioma.
 *  - Nunca spawnea fauna de Parte 1 (reservada para Codex).
 */
export class WorldSpawnerSystem {
  private readonly visited = new Set<string>();
  private readonly visitOrder: string[] = [];
  private runHandle: number | undefined;
  private dirty = false;
  private persistCounter = 0;

  constructor(
    private readonly fauna: FaunaSystem,
    private readonly faunaExtended?: FaunaExtendedSystem,
    private readonly progression?: ProgressionSystem,
    private readonly floraNodes?: FloraNodesSystem
  ) {}

  public init(): void {
    if (this.runHandle !== undefined) return;
    this.loadVisited();

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, 80); // Cada 4 s (ligero en móvil y Realms)
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveVisited();
  }

  private tick(): void {
    for (const player of world.getAllPlayers()) {
      if (!player.isValid || player.dimension.id !== OVERWORLD_ID) continue;
      if (!player.isInWater && player.location.y > SEA_LEVEL_Y + 6) continue;

      const cx = Math.floor(player.location.x / 16);
      const cz = Math.floor(player.location.z / 16);
      this.tryPopulateNearbyChunk(player.dimension, cx, cz);
    }

    this.persistCounter++;
    if (this.persistCounter >= 5) {
      this.persistCounter = 0;
      this.saveVisited();
    }
  }

  private tryPopulateNearbyChunk(dim: Dimension, centerX: number, centerZ: number): void {
    const offsets: readonly [number, number][] = [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    for (const [dx, dz] of offsets) {
      const cx = centerX + dx;
      const cz = centerZ + dz;
      const key = `${cx}:${cz}`;
      if (this.visited.has(key)) continue;

      if (this.populateChunk(dim, cx, cz)) {
        this.markVisited(key);
        return; // Máx. 1 chunk por ciclo y jugador
      }
    }
  }

  private populateChunk(dim: Dimension, chunkX: number, chunkZ: number): boolean {
    const baseX = chunkX * 16;
    const baseZ = chunkZ * 16;
    const probe = tryGetBlock(dim, { x: baseX + 8, y: SEA_LEVEL_Y, z: baseZ + 8 });
    if (!probe) return false; // Chunk aún no cargado

    if (probe.typeId !== "minecraft:water") {
      return true;
    }

    let spawnedFaunaCount = 0;

    for (let i = 0; i < 3; i++) {
      const x = baseX + 2 + Math.floor(Math.random() * 12);
      const z = baseZ + 2 + Math.floor(Math.random() * 12);
      const floorY = this.findFloorY(dim, x, z);
      if (floorY === undefined) continue;

      const targetLoc: Vector3 = { x, y: floorY + 1, z };
      const target = tryGetBlock(dim, targetLoc);
      if (!target || target.typeId !== "minecraft:water") continue;

      const depthM = getEffectiveDepthMeters(targetLoc.y);
      const biome = resolveBiomeAt(targetLoc, depthM);

      // Crater Edge (Void): sin recursos ni fauna Bloque 4
      if (biome.id === "crater_edge_void") {
        continue;
      }

      const roll = Math.random();

      // 1. Recursos del bioma (~32%)
      if (roll < 0.32 && biome.resourceSpawns.length > 0) {
        const picked = pickWeightedEntry(biome.resourceSpawns);
        if (picked) {
          this.spawnBiomeResource(dim, targetLoc, picked);
        }
        continue;
      }

      // 2. Fragmento escaneable o Caja de Datos (~10%)
      if (roll < 0.42 && biome.fragmentBlueprints.length > 0) {
        const bpId =
          biome.fragmentBlueprints[Math.floor(Math.random() * biome.fragmentBlueprints.length)]!;
        if (Math.random() < 0.25) {
          if (!this.placeWaterlogged(dim, targetLoc, DATA_BOX_BLOCK_ID)) continue;
          this.progression?.assignDataBoxBlueprint(dim.id, targetLoc, bpId);
        } else {
          if (!this.placeWaterlogged(dim, targetLoc, BLUEPRINT_FRAGMENT_BLOCK_ID)) continue;
          this.progression?.assignFragmentBlueprint(dim.id, targetLoc, bpId);
        }
        continue;
      }

      // 3. Fauna del bioma (Bloque 4 + Parte 1B + Peces Comestibles; respeta caps por chunk/jugador)
      if (spawnedFaunaCount === 0 && roll < 0.62 && biome.faunaSpawns.length > 0) {
        const faunaId = pickWeightedEntry(biome.faunaSpawns);
        if (!faunaId) continue;

        if (faunaId === TIGER_PLANT_BLOCK_ID) {
          if (!this.placeWaterlogged(dim, targetLoc, TIGER_PLANT_BLOCK_ID)) continue;
          this.faunaExtended?.registerTigerPlant(dim.id, targetLoc);
        } else {
          const spawned = this.trySpawnFaunaWithCaps(dim, faunaId, x, floorY, z, depthM);
          if (spawned > 0) {
            spawnedFaunaCount += spawned;
          }
        }
      }
    }

    return true;
  }

  private trySpawnFaunaWithCaps(
    dim: Dimension,
    faunaId: string,
    x: number,
    floorY: number,
    z: number,
    depthM: number
  ): number {
    const rule = PART1B_FAUNA_SPAWN_RULES.get(faunaId);
    if (rule) {
      if (depthM < rule.minDepthMeters || depthM > rule.maxDepthMeters) {
        return 0;
      }
      try {
        const existing = dim.getEntities({
          type: faunaId,
          location: { x: x + 0.5, y: floorY + 1.5, z: z + 0.5 },
          maxDistance: 56,
        });
        if (existing.length >= rule.maxNearby) {
          return 0;
        }
        const remaining = rule.maxNearby - existing.length;
        const desired =
          rule.herdMin + Math.floor(Math.random() * (rule.herdMax - rule.herdMin + 1));
        const count = Math.min(desired, remaining);
        let spawned = 0;
        for (let h = 0; h < count; h++) {
          const ox = h === 0 ? 0 : (h % 2 === 0 ? 3 : -3);
          const oz = h === 0 ? 0 : (h >= 2 ? 3 : -2);
          const spawnY = faunaId === SEA_TREADER_ENTITY_ID ? floorY + 1.2 : floorY + 2.2;
          try {
            const spawn = { x: x + 0.5 + ox, y: spawnY, z: z + 0.5 + oz };
            if (tryGetBlock(dim, spawn)?.typeId !== "minecraft:water") continue;
            dim.spawnEntity(faunaId, spawn);
            spawned++;
          } catch {
            // Ignorar si no cabe
          }
        }
        return spawned;
      } catch {
        return 0;
      }
    }

    try {
      const spawn = { x: x + 0.5, y: floorY + 2.2, z: z + 0.5 };
      if (tryGetBlock(dim, spawn)?.typeId !== "minecraft:water") return 0;
      dim.spawnEntity(faunaId, spawn);
      return 1;
    } catch {
      return 0;
    }
  }

  private spawnBiomeResource(dim: Dimension, loc: Vector3, resourceId: string): void {
    if (PLACEABLE_RESOURCE_BLOCKS.has(resourceId)) {
      if (resourceId === LARGE_DEPOSIT_KYANITE_BLOCK_ID || resourceId === THERMAL_VENT_BLOCK_ID) {
        this.placeBlock(dim, loc, resourceId);
      } else {
        if (!this.placeWaterlogged(dim, loc, resourceId)) return;
      }
      if (resourceId === SULFUR_PLANT_BLOCK_ID) {
        this.fauna.registerSulfurPlant(dim.id, loc);
      } else if (resourceId === TIGER_PLANT_BLOCK_ID) {
        this.faunaExtended?.registerTigerPlant(dim.id, loc);
      } else if (resourceId === BRAIN_CORAL_NODE_BLOCK_ID) {
        this.floraNodes?.registerBrainCoral(dim.id, loc);
      }
      return;
    }

    // Ítem suelto (Chatarra, Sal, Rubí, Uraninita, Níquel, Saco de Gel, etc.)
    try {
      const itemId = resourceId === "pelagos:metal_salvage" ? METAL_SALVAGE_ITEM_ID : resourceId;
      dim.spawnItem(new ItemStack(itemId, 1), {
        x: loc.x + 0.5,
        y: loc.y + 0.25,
        z: loc.z + 0.5,
      });
    } catch {
      // Ignorar
    }
  }

  private placeWaterlogged(dim: Dimension, loc: Vector3, blockId: string): boolean {
    const blk = tryGetBlock(dim, loc);
    if (!blk || blk.typeId !== "minecraft:water") return false;
    try {
      blk.setType(blockId);
      blk.setWaterlogged(true);
      return true;
    } catch {
      // Al fallar el anegado no dejar un bloque seco ni registrar un nodo fantasma.
      try {
        if (tryGetBlock(dim, loc)?.typeId === blockId) blk.setType("minecraft:water");
      } catch {
        // El chunk se descargó.
      }
      return false;
    }
  }

  private placeBlock(dim: Dimension, loc: Vector3, blockId: string): void {
    const blk = tryGetBlock(dim, loc);
    if (!blk) return;
    try {
      blk.setType(blockId);
    } catch {
      // Ignorar
    }
  }

  private findFloorY(dim: Dimension, x: number, z: number): number | undefined {
    for (let y = SEA_LEVEL_Y - 1; y >= -63; y -= 2) {
      const blk = tryGetBlock(dim, { x, y, z });
      if (!blk) return undefined;
      if (
        blk.typeId === "minecraft:water" ||
        blk.typeId === "minecraft:kelp" ||
        blk.typeId === "minecraft:seagrass"
      ) {
        continue;
      }
      const oneAbove = tryGetBlock(dim, { x, y: y + 1, z });
      if (oneAbove && NATURAL_FLOOR_BLOCKS.has(oneAbove.typeId)) return y + 1;
      if (NATURAL_FLOOR_BLOCKS.has(blk.typeId)) return y;
      return undefined;
    }
    return undefined;
  }

  private markVisited(key: string): void {
    if (this.visited.has(key)) return;
    this.visited.add(key);
    this.visitOrder.push(key);
    this.dirty = true;
    while (this.visitOrder.length > MAX_TRACKED_CHUNKS) {
      const oldest = this.visitOrder.shift();
      if (oldest) this.visited.delete(oldest);
    }
  }

  private loadVisited(): void {
    const raw = loadShardedWorldString(SEEDED_ZONES_SHARD_PREFIX);
    if (raw.length === 0) return;
    for (const k of raw.split(",")) {
      if (k && !this.visited.has(k)) {
        this.visited.add(k);
        this.visitOrder.push(k);
      }
    }
  }

  private saveVisited(): void {
    if (!this.dirty) return;
    if (saveShardedWorldString(SEEDED_ZONES_SHARD_PREFIX, this.visitOrder.join(","))) {
      this.dirty = false;
    }
  }
}
