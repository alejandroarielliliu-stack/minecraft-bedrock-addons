import {
  type BlockCustomComponent,
  type Dimension,
  EntityComponentTypes,
  EquipmentSlot,
  ItemStack,
  type StartupEvent,
  system,
  world,
} from "@minecraft/server";
import {
  MARINE_KNIFE_ITEM_ID,
  MARINE_NODULE_BLOCK_ID,
  OCEAN_NODES,
  OCEAN_NODE_BY_BLOCK_ID,
  THERMAL_CRYSTAL_NODE_BLOCK_ID,
} from "../config/resources.js";
import { SEA_LEVEL_Y } from "../config/zones.js";
import { isSurvivalLikeGameMode, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";

export const OCEAN_NODE_COMPONENT_ID = "pelagos:ocean_node_behavior";

const LEGACY_SEEDED_CHUNKS_PROP = "pelagos:seeded_chunks_v1";
const SEEDED_CHUNKS_SHARD_PREFIX = "pelagos:seeded_chunks_v2";
const MAX_TRACKED_CHUNKS = 4000; // ~40 KB máx., repartido en shards <= 20 KB (límite Bedrock ~32 KB)
const OVERWORLD_ID = "minecraft:overworld";
const SEED_TICK_INTERVAL = 60; // Cada 3 segundos (bajo impacto en móvil)
const CANDIDATE_COLUMNS_PER_CHUNK = 7;

const NATURAL_SEAFLOOR_BLOCKS = new Set<string>([
  "minecraft:sand",
  "minecraft:gravel",
  "minecraft:dirt",
  "minecraft:clay",
  "minecraft:stone",
  "minecraft:sandstone",
  "minecraft:deepslate",
  "minecraft:tuff",
  "minecraft:calcite",
  "minecraft:magma",
  "minecraft:prismarine",
  "minecraft:mossy_cobblestone",
]);

const oceanNodeComponent: BlockCustomComponent = {
  onPlayerBreak(event) {
    const { block, brokenBlockPermutation, dimension, player } = event;
    const nodeConfig = OCEAN_NODE_BY_BLOCK_ID.get(brokenBlockPermutation.type.id);
    if (!nodeConfig) {
      return;
    }

    const center = block.center();

    // Sonido y partículas gratificantes al recolectar nodos
    try {
      dimension.playSound(nodeConfig.breakSound, center, {
        volume: 0.7,
        pitch: nodeConfig.breakPitch,
      });
      dimension.playSound("bubble.pop", center, { volume: 0.5, pitch: 1.2 });
    } catch {
      // Ignorar si falla audio
    }

    for (let i = 0; i < 3; i++) {
      try {
        dimension.spawnParticle(nodeConfig.particleId, {
          x: center.x + (Math.random() - 0.5) * 0.45,
          y: center.y + 0.15 + Math.random() * 0.35,
          z: center.z + (Math.random() - 0.5) * 0.45,
        });
      } catch {
        break;
      }
    }

    // Bonus de recolección con Cuchillo Marino (`pelagos:marine_knife`) en Survival/Adventure
    if (!player || !isSurvivalLikeGameMode(player)) {
      return;
    }

    const equippable = player.getComponent(EntityComponentTypes.Equippable);
    const heldItem = equippable?.getEquipment(EquipmentSlot.Mainhand);
    if (heldItem?.typeId !== MARINE_KNIFE_ITEM_ID) {
      return;
    }

    try {
      dimension.spawnItem(new ItemStack(nodeConfig.dropItemId, 1), center);
      player.playSound("note.chime", { volume: 0.45, pitch: 1.35 });
      dimension.spawnParticle("minecraft:endrod", {
        x: center.x,
        y: center.y + 0.3,
        z: center.z,
      });
    } catch {
      // Ignorar
    }
  },
};

export function registerOceanNodeComponents(startupEvent: StartupEvent): void {
  startupEvent.blockComponentRegistry.registerCustomComponent(
    OCEAN_NODE_COMPONENT_ID,
    oceanNodeComponent
  );
}

/**
 * Generador pasivo y 100% estable (0 toggles experimentales) de nodos marinos
 * sobre fondos oceánicos vanilla, compatible con mundos nuevos y existentes.
 *
 * Coloca los bloques waterlogged directamente para evitar burbujas de aire.
 */
export class OceanNodeSystem {
  private readonly seededChunks = new Set<string>();
  private readonly seededOrder: string[] = [];
  private runHandle: number | undefined;
  private dirty = false;
  private persistCounter = 0;

  public init(): void {
    if (this.runHandle !== undefined) {
      return;
    }

    this.loadSeededChunks();

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, SEED_TICK_INTERVAL);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.persistSeededChunks();
  }

  private loadSeededChunks(): void {
    const raw = loadShardedWorldString(SEEDED_CHUNKS_SHARD_PREFIX, LEGACY_SEEDED_CHUNKS_PROP);
    if (raw.length === 0) {
      return;
    }

    for (const key of raw.split(",")) {
      if (key && !this.seededChunks.has(key)) {
        this.seededChunks.add(key);
        this.seededOrder.push(key);
      }
    }

    // Recortar cola FIFO si supera el tope configurado
    while (this.seededOrder.length > MAX_TRACKED_CHUNKS) {
      const oldest = this.seededOrder.shift();
      if (oldest) {
        this.seededChunks.delete(oldest);
        this.dirty = true;
      }
    }
  }

  private markChunkSeeded(key: string): void {
    if (this.seededChunks.has(key)) {
      return;
    }

    this.seededChunks.add(key);
    this.seededOrder.push(key);
    this.dirty = true;

    while (this.seededOrder.length > MAX_TRACKED_CHUNKS) {
      const oldest = this.seededOrder.shift();
      if (oldest) {
        this.seededChunks.delete(oldest);
      }
    }
  }

  private persistSeededChunks(): void {
    if (!this.dirty) {
      return;
    }
    const saved = saveShardedWorldString(
      SEEDED_CHUNKS_SHARD_PREFIX,
      this.seededOrder.join(","),
      LEGACY_SEEDED_CHUNKS_PROP
    );
    if (saved) {
      this.dirty = false;
    }
  }

  private tick(): void {
    for (const player of world.getAllPlayers()) {
      if (!player.isValid || player.dimension.id !== OVERWORLD_ID) {
        continue;
      }

      // Solo explorar chunks si el jugador está en agua o navegando cerca del nivel del mar
      if (!player.isInWater && player.location.y > SEA_LEVEL_Y + 4) {
        continue;
      }

      const centerChunkX = Math.floor(player.location.x / 16);
      const centerChunkZ = Math.floor(player.location.z / 16);

      // Procesar como máximo 1 chunk nuevo por jugador cada 3 segundos (0 picos de lag en móvil)
      this.trySeedNearbyChunk(player.dimension, centerChunkX, centerChunkZ);
    }

    this.persistCounter++;
    if (this.persistCounter >= 4) {
      this.persistCounter = 0;
      this.persistSeededChunks();
    }
  }

  private trySeedNearbyChunk(
    dimension: Dimension,
    centerChunkX: number,
    centerChunkZ: number
  ): void {
    // Priorizar el chunk actual y luego los 8 adyacentes
    const offsets: readonly [number, number][] = [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ];

    for (const [dx, dz] of offsets) {
      const cx = centerChunkX + dx;
      const cz = centerChunkZ + dz;
      const key = `${cx}:${cz}`;
      if (this.seededChunks.has(key)) {
        continue;
      }

      const seeded = this.seedOceanChunk(dimension, cx, cz);
      if (seeded) {
        this.markChunkSeeded(key);
        return;
      }
    }
  }

  /**
   * Intenta sembrar nodos marinos en un chunk 16x16.
   * Devuelve `false` solo si el chunk aún no está cargado; si está cargado (sea tierra u océano),
   * devuelve `true` para marcarlo como evaluado y no volver a escanearlo.
   */
  private seedOceanChunk(dimension: Dimension, chunkX: number, chunkZ: number): boolean {
    const baseX = chunkX * 16;
    const baseZ = chunkZ * 16;

    // Comprobar si el chunk está cargado leyendo un bloque central al nivel del mar
    const probe = tryGetBlock(dimension, { x: baseX + 8, y: SEA_LEVEL_Y, z: baseZ + 8 });
    if (!probe) {
      return false;
    }

    let placedZone1 = 0;
    let placedZone2 = 0;
    const zone1Max = OCEAN_NODES[0]?.maxPerChunk ?? 4;
    const zone2Max = OCEAN_NODES[1]?.maxPerChunk ?? 3;

    for (let i = 0; i < CANDIDATE_COLUMNS_PER_CHUNK; i++) {
      // Distribución dispersa dentro del chunk (evita agruparse en una sola esquina)
      const x = baseX + Math.floor(Math.random() * 14) + 1;
      const z = baseZ + Math.floor(Math.random() * 14) + 1;

      // Garantizar columna oceánica abierta en superficie (Y=62 es agua)
      const surfaceBlock = tryGetBlock(dimension, { x, y: SEA_LEVEL_Y, z });
      if (!surfaceBlock || surfaceBlock.typeId !== "minecraft:water") {
        continue;
      }

      // Buscar el lecho marino descendiendo desde Y=59 hasta Y=24
      const seafloorY = this.findSeafloorY(dimension, x, z);
      if (seafloorY === undefined) {
        continue;
      }

      const targetY = seafloorY + 1;
      const targetBlock = tryGetBlock(dimension, { x, y: targetY, z });
      const aboveBlock = tryGetBlock(dimension, { x, y: targetY + 1, z });

      if (
        !targetBlock ||
        !aboveBlock ||
        targetBlock.typeId !== "minecraft:water" ||
        aboveBlock.typeId !== "minecraft:water"
      ) {
        continue;
      }

      let nodeBlockId: string | undefined;
      if (targetY >= 42 && targetY <= 59 && placedZone1 < zone1Max) {
        nodeBlockId = MARINE_NODULE_BLOCK_ID;
        placedZone1++;
      } else if (targetY >= 25 && targetY <= 41 && placedZone2 < zone2Max) {
        nodeBlockId = THERMAL_CRYSTAL_NODE_BLOCK_ID;
        placedZone2++;
      }

      if (!nodeBlockId) {
        continue;
      }

      try {
        targetBlock.setType(nodeBlockId);
        targetBlock.setWaterlogged(true);
      } catch {
        // Ignorar si el chunk se descargó justo en medio
      }
    }

    return true;
  }

  private findSeafloorY(dimension: Dimension, x: number, z: number): number | undefined {
    // Búsqueda rápida en pasos de 2 bloques + ajuste fino de 1 bloque (~18 lecturas máx.)
    for (let y = 58; y >= 24; y -= 2) {
      const block = tryGetBlock(dimension, { x, y, z });
      if (!block) {
        return undefined;
      }
      if (block.typeId === "minecraft:water" || block.typeId === "minecraft:kelp" || block.typeId === "minecraft:seagrass") {
        continue;
      }

      // Comprobar el bloque inmediatamente superior (y + 1) por si el fondo real está ahí
      const oneAbove = tryGetBlock(dimension, { x, y: y + 1, z });
      if (oneAbove && NATURAL_SEAFLOOR_BLOCKS.has(oneAbove.typeId)) {
        return y + 1;
      }
      if (NATURAL_SEAFLOOR_BLOCKS.has(block.typeId)) {
        return y;
      }
      return undefined;
    }

    return undefined;
  }
}
