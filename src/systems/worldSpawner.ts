import { type Dimension, ItemStack, type Vector3, system, world } from "@minecraft/server";
import {
  LARGE_DEPOSIT_KYANITE_BLOCK_ID,
  REEFBACK_BARNACLE_BLOCK_ID,
} from "../config/outcrop_config.js";
import { METAL_SALVAGE_ITEM_ID } from "../config/resources.js";
import { SEA_LEVEL_Y, getEffectiveDepthMeters } from "../config/zones.js";
import { tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import { SULFUR_PLANT_BLOCK_ID, type FaunaSystem } from "./fauna.js";
import { ACID_BRINE_BLOCK_ID, THERMAL_VENT_BLOCK_ID } from "./hazards.js";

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
]);

const FRAGMENT_BLOCKS = [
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
] as const;

/**
 * Spawner por zona al cargar cada chunk oceánico por primera vez (Parte 2 §3.1):
 *  - Usa puntos candidatos con pesos según profundidad/bioma.
 *  - Finitos: Plantas de Azufre, Percebes Reefback, Chatarra Metálica, Fragmentos escaneables,
 *    Fumarolas Térmicas, Salmuera Ácida profunda y Grandes Depósitos de Cianita.
 *  - Blindado con almacenamiento particionado (`shardedStorage`).
 */
export class WorldSpawnerSystem {
  private readonly visited = new Set<string>();
  private readonly visitOrder: string[] = [];
  private runHandle: number | undefined;
  private dirty = false;
  private persistCounter = 0;

  constructor(private readonly fauna: FaunaSystem) {}

  public init(): void {
    if (this.runHandle !== undefined) return;
    this.loadVisited();

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, 80); // Cada 4 s (muy ligero en móvil y Realms)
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
      return true; // Tierra firme: marcar como evaluado
    }

    // Evaluar 3 puntos candidatos ponderados por profundidad
    for (let i = 0; i < 3; i++) {
      const x = baseX + 2 + Math.floor(Math.random() * 12);
      const z = baseZ + 2 + Math.floor(Math.random() * 12);
      const floorY = this.findFloorY(dim, x, z);
      if (floorY === undefined) continue;

      const targetLoc: Vector3 = { x, y: floorY + 1, z };
      const target = tryGetBlock(dim, targetLoc);
      if (!target || target.typeId !== "minecraft:water") continue;

      const depthM = getEffectiveDepthMeters(targetLoc.y);
      const roll = Math.random();

      if (depthM < 100) {
        // Zona superficial / Kelp / Arrecifes
        if (roll < 0.08) {
          this.placeWaterlogged(dim, targetLoc, SULFUR_PLANT_BLOCK_ID);
          this.fauna.registerSulfurPlant(dim.id, targetLoc);
        } else if (roll < 0.16) {
          this.placeWaterlogged(dim, targetLoc, REEFBACK_BARNACLE_BLOCK_ID);
        } else if (roll < 0.24) {
          try {
            dim.spawnItem(new ItemStack(METAL_SALVAGE_ITEM_ID, 1), {
              x: x + 0.5,
              y: floorY + 1.2,
              z: z + 0.5,
            });
          } catch {
            // Ignorar
          }
        } else if (roll < 0.31) {
          const frag = FRAGMENT_BLOCKS[Math.floor(Math.random() * 4)]!;
          this.placeWaterlogged(dim, targetLoc, frag);
        }
      } else if (depthM < 200) {
        // Zona media / Talud Crepuscular
        if (roll < 0.14) {
          const frag = FRAGMENT_BLOCKS[3 + Math.floor(Math.random() * 5)]!;
          this.placeWaterlogged(dim, targetLoc, frag);
        } else if (roll < 0.22) {
          this.placeBlock(dim, targetLoc, THERMAL_VENT_BLOCK_ID);
        }
      } else {
        // Profundidad extrema (>= 200 m): Salmuera ácida, fumarolas y Cianita
        if (roll < 0.14) {
          this.placeBlock(dim, targetLoc, LARGE_DEPOSIT_KYANITE_BLOCK_ID);
        } else if (roll < 0.24) {
          this.placeBlock(dim, targetLoc, THERMAL_VENT_BLOCK_ID);
        } else if (roll < 0.34) {
          this.placeBlock(dim, targetLoc, ACID_BRINE_BLOCK_ID);
        } else if (roll < 0.42) {
          const frag = FRAGMENT_BLOCKS[7 + Math.floor(Math.random() * 3)]!;
          this.placeWaterlogged(dim, targetLoc, frag);
        }
      }
    }

    return true;
  }

  private placeWaterlogged(dim: Dimension, loc: Vector3, blockId: string): void {
    const blk = tryGetBlock(dim, loc);
    if (!blk) return;
    try {
      blk.setType(blockId);
      blk.setWaterlogged(true);
    } catch {
      // Ignorar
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
    for (let y = 58; y >= -40; y -= 2) {
      const blk = tryGetBlock(dim, { x, y, z });
      if (!blk) return undefined;
      if (blk.typeId === "minecraft:water" || blk.typeId === "minecraft:kelp" || blk.typeId === "minecraft:seagrass") {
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
