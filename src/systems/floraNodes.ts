import {
  type Block,
  type BlockCustomComponent,
  EntityComponentTypes,
  EquipmentSlot,
  GameMode,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { THERMOBLADE_ITEM_ID } from "../config/gear.js";
import { MARINE_KNIFE_ITEM_ID } from "../config/resources.js";
import { distance3D } from "../core/mathUtils.js";
import { tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { OxygenSystem } from "./oxygen.js";

export const FLORA_NODE_COMPONENT_ID = "pelagos:flora_node_behavior";
export const BRAIN_CORAL_NODE_BLOCK_ID = "pelagos:brain_coral_node";

const BRAIN_CORALS_SHARD_PREFIX = "pelagos:brain_corals_v1";
const BRAIN_CORAL_OXYGEN_SECONDS = 15;
const BRAIN_CORAL_PULSE_TICKS = 200; // Cada 10 s bajo el agua

export interface FloraNodeDropSpec {
  readonly blockId: string;
  readonly displayName: string;
  readonly handItemId: string;
  readonly handAmount: number;
  readonly knifeItemId: string;
  readonly knifeAmount: number;
  readonly knifeExtraItemId?: string;
  readonly knifeExtraAmount?: number;
  /** True para Coral Cerebro: interactuar sin cuchillo libera burbujas de O2 sin destruirlo. */
  readonly emitsOxygenBubbles?: boolean;
}

export const FLORA_NODE_SPECS: readonly FloraNodeDropSpec[] = [
  {
    blockId: "pelagos:acid_mushroom_node",
    displayName: "Hongo Ácido",
    handItemId: "pelagos:acid_mushroom",
    handAmount: 1,
    knifeItemId: "pelagos:acid_mushroom",
    knifeAmount: 2,
  },
  {
    blockId: "pelagos:deep_shroom_node",
    displayName: "Hongo Profundo",
    handItemId: "pelagos:deep_shroom",
    handAmount: 1,
    knifeItemId: "pelagos:deep_shroom",
    knifeAmount: 2,
  },
  {
    blockId: "pelagos:gel_sack_node",
    displayName: "Saco de Gel",
    handItemId: "pelagos:gel_sack",
    handAmount: 1,
    knifeItemId: "pelagos:gel_sack",
    knifeAmount: 2,
  },
  {
    blockId: "pelagos:creepvine_node",
    displayName: "Alga Creepvine",
    handItemId: "pelagos:creepvine_seed_cluster",
    handAmount: 1,
    knifeItemId: "pelagos:creepvine_sample",
    knifeAmount: 2,
    knifeExtraItemId: "pelagos:creepvine_seed_cluster",
    knifeExtraAmount: 1,
  },
  {
    blockId: "pelagos:table_coral_node",
    displayName: "Coral de Mesa",
    handItemId: "pelagos:table_coral_sample",
    handAmount: 1,
    knifeItemId: "pelagos:table_coral_sample",
    knifeAmount: 2,
  },
  {
    blockId: BRAIN_CORAL_NODE_BLOCK_ID,
    displayName: "Coral Cerebro",
    handItemId: "pelagos:brain_coral_sample",
    handAmount: 1,
    knifeItemId: "pelagos:brain_coral_sample",
    knifeAmount: 2,
    emitsOxygenBubbles: true,
  },
  {
    blockId: "pelagos:bulb_bush_node",
    displayName: "Arbusto de Bulbo",
    handItemId: "pelagos:bulbo_sample",
    handAmount: 1,
    knifeItemId: "pelagos:bulbo_sample",
    knifeAmount: 2,
  },
  {
    blockId: "pelagos:sea_crown_node",
    displayName: "Corona Marina",
    handItemId: "pelagos:sea_crown_seed",
    handAmount: 1,
    knifeItemId: "pelagos:sea_crown_seed",
    knifeAmount: 2,
  },
  {
    blockId: "pelagos:ghost_weed_node",
    displayName: "Hierba Fantasma",
    handItemId: "pelagos:ghost_weed_seed",
    handAmount: 1,
    knifeItemId: "pelagos:ghost_weed_seed",
    knifeAmount: 2,
  },
  {
    blockId: "pelagos:eye_stalk_node",
    displayName: "Tallo Ocular",
    handItemId: "pelagos:eye_stalk_seed",
    handAmount: 1,
    knifeItemId: "pelagos:eye_stalk_seed",
    knifeAmount: 2,
  },
  {
    blockId: "pelagos:fungal_sample_node",
    displayName: "Racimo Fúngico",
    handItemId: "pelagos:fungal_sample",
    handAmount: 1,
    knifeItemId: "pelagos:fungal_sample",
    knifeAmount: 2,
  },
  {
    blockId: "pelagos:blood_oil_node",
    displayName: "Raíz de Aceite de Sangre",
    handItemId: "pelagos:blood_oil",
    handAmount: 1,
    knifeItemId: "pelagos:blood_oil",
    knifeAmount: 2,
  },
  {
    blockId: "pelagos:marblemelon_node",
    displayName: "Melón Marmoleado Silvestre",
    handItemId: "pelagos:marblemelon",
    handAmount: 1,
    knifeItemId: "pelagos:marblemelon",
    knifeAmount: 4,
  },
  {
    blockId: "pelagos:chinese_potato_node",
    displayName: "Patata China Silvestre",
    handItemId: "pelagos:chinese_potato",
    handAmount: 2,
    knifeItemId: "pelagos:chinese_potato",
    knifeAmount: 2,
  },
];

export const FLORA_NODE_BY_BLOCK_ID: ReadonlyMap<string, FloraNodeDropSpec> = new Map(
  FLORA_NODE_SPECS.map((s) => [s.blockId, s])
);

export const PHYSICAL_FLORA_NODE_IDS: readonly string[] = FLORA_NODE_SPECS.map((s) => s.blockId);

export function isKnifeTool(itemId: string | undefined): boolean {
  return itemId === MARINE_KNIFE_ITEM_ID || itemId === THERMOBLADE_ITEM_ID;
}

/**
 * Función pura unit-testeable de cosecha de nodos físicos 3D de flora marina.
 */
export function resolveFloraNodeHarvest(
  blockId: string,
  heldItemId?: string
):
  | {
      readonly itemId: string;
      readonly amount: number;
      readonly extraItemId?: string;
      readonly extraAmount?: number;
      readonly usedKnife: boolean;
    }
  | undefined {
  const spec = FLORA_NODE_BY_BLOCK_ID.get(blockId);
  if (!spec) return undefined;
  const usedKnife = isKnifeTool(heldItemId);
  if (usedKnife) {
    return {
      itemId: spec.knifeItemId,
      amount: spec.knifeAmount,
      extraItemId: spec.knifeExtraItemId,
      extraAmount: spec.knifeExtraAmount,
      usedKnife: true,
    };
  }
  return {
    itemId: spec.handItemId,
    amount: spec.handAmount,
    usedKnife: false,
  };
}

interface BrainCoralRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
}

/**
 * Flora Física 3D en el fondo marino y cadena completa de Enzimas de Eclosión:
 *  - 14 bloques 3D colocables y generados naturalmente por `WorldSpawnerSystem`.
 *  - Recolección con mano o bonus con Cuchillo Marino / Termocuchillo.
 *  - `pelagos:brain_coral_node` emite burbujas periódicas de O2 (+15 s cada 10 s)
 *    que recargan a buzos sumergidos cercanos.
 */
export class FloraNodesSystem {
  private readonly brainCorals = new Map<string, BrainCoralRecord>();
  private readonly claimedThisTick = new Set<string>();
  private lastClaimTick = -1;
  private runHandle: number | undefined;
  private loaded = false;

  constructor(private readonly oxygen: OxygenSystem) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const comp: BlockCustomComponent = {
      onPlace: (event) => {
        if (event.block.typeId === BRAIN_CORAL_NODE_BLOCK_ID) {
          this.registerBrainCoral(event.block.dimension.id, event.block.location);
        }
      },
      onPlayerInteract: (event) => {
        const player = event.player;
        if (!player || player.isSneaking) return;
        const block = event.block;
        const blockId = block.typeId;
        const spec = FLORA_NODE_BY_BLOCK_ID.get(blockId);
        if (!spec) return;

        const heldId = player
          .getComponent(EntityComponentTypes.Equippable)
          ?.getEquipment(EquipmentSlot.Mainhand)?.typeId;

        // Coral Cerebro sin cuchillo: libera una ráfaga de burbujas de O2 sin destruirlo
        if (spec.emitsOxygenBubbles && !isKnifeTool(heldId)) {
          this.emitBrainCoralBubbleBurst(block.dimension.id, block.location, [player]);
          return;
        }

        if (!this.claim(block)) return;
        const wasWaterlogged = block.isWaterlogged;
        if (blockId === BRAIN_CORAL_NODE_BLOCK_ID) {
          this.unregisterBrainCoral(block.dimension.id, block.location);
        }
        try {
          block.setType(wasWaterlogged ? "minecraft:water" : "minecraft:air");
        } catch {
          // Ignorar
        }
        this.deliverHarvest(player, block, blockId, heldId);
      },
      onPlayerBreak: (event) => {
        const player = event.player;
        const block = event.block;
        const blockId = event.brokenBlockPermutation.type.id;
        if (blockId === BRAIN_CORAL_NODE_BLOCK_ID) {
          this.unregisterBrainCoral(block.dimension.id, block.location);
        }
        if (!player || player.getGameMode() === GameMode.Creative) return;
        if (!FLORA_NODE_BY_BLOCK_ID.has(blockId) || !this.claim(block)) return;

        const heldId = player
          .getComponent(EntityComponentTypes.Equippable)
          ?.getEquipment(EquipmentSlot.Mainhand)?.typeId;
        this.deliverHarvest(player, block, blockId, heldId);
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(FLORA_NODE_COMPONENT_ID, comp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadBrainCorals();

    this.runHandle = system.runInterval(() => {
      this.tickBrainCorals();
    }, BRAIN_CORAL_PULSE_TICKS);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveBrainCorals();
  }

  public registerBrainCoral(dimensionId: string, location: Vector3): void {
    const pos = {
      x: Math.floor(location.x),
      y: Math.floor(location.y),
      z: Math.floor(location.z),
    };
    const id = `${dimensionId}:${pos.x},${pos.y},${pos.z}`;
    if (this.brainCorals.has(id)) return;
    this.brainCorals.set(id, { id, dimensionId, location: pos });
    if (this.brainCorals.size > 400) {
      const oldest = this.brainCorals.keys().next().value;
      if (oldest) this.brainCorals.delete(oldest);
    }
    this.saveBrainCorals();
  }

  private unregisterBrainCoral(dimensionId: string, location: Vector3): void {
    const id = `${dimensionId}:${Math.floor(location.x)},${Math.floor(location.y)},${Math.floor(location.z)}`;
    if (this.brainCorals.delete(id)) {
      this.saveBrainCorals();
    }
  }

  private tickBrainCorals(): void {
    if (this.brainCorals.size === 0) return;
    const players = world.getAllPlayers().filter((p) => p.isValid);
    if (players.length === 0) return;

    let pruned = false;
    for (const [id, coral] of this.brainCorals.entries()) {
      const nearbyPlayers = players.filter(
        (p) =>
          p.dimension.id === coral.dimensionId &&
          distance3D(p.location, coral.location) <= 14
      );
      if (nearbyPlayers.length === 0) continue;

      try {
        const dim = world.getDimension(coral.dimensionId);
        const blk = tryGetBlock(dim, coral.location);
        if (blk && blk.typeId !== BRAIN_CORAL_NODE_BLOCK_ID) {
          this.brainCorals.delete(id);
          pruned = true;
          continue;
        }
      } catch {
        continue;
      }

      this.emitBrainCoralBubbleBurst(coral.dimensionId, coral.location, nearbyPlayers);
    }

    if (pruned) {
      this.saveBrainCorals();
    }
  }

  private emitBrainCoralBubbleBurst(
    dimensionId: string,
    loc: Vector3,
    nearbyPlayers: readonly Player[]
  ): void {
    try {
      const dim = world.getDimension(dimensionId);
      for (let i = 1; i <= 5; i++) {
        dim.spawnParticle("minecraft:basic_bubble_particle", {
          x: loc.x + 0.5 + (Math.random() - 0.5) * 0.4,
          y: loc.y + 0.8 + i * 0.85,
          z: loc.z + 0.5 + (Math.random() - 0.5) * 0.4,
        });
      }
      dim.playSound("bubble.pop", { x: loc.x + 0.5, y: loc.y + 1, z: loc.z + 0.5 }, { volume: 0.6, pitch: 1.15 });
    } catch {
      // Ignorar
    }

    for (const player of nearbyPlayers) {
      if (!player.isInWater) continue;
      const dx = player.location.x - (loc.x + 0.5);
      const dz = player.location.z - (loc.z + 0.5);
      const horiz = Math.sqrt(dx * dx + dz * dz);
      const dy = player.location.y - loc.y;
      if (horiz <= 3.8 && dy >= -1.0 && dy <= 8.0) {
        this.oxygen.addOxygenSeconds(player, BRAIN_CORAL_OXYGEN_SECONDS);
        try {
          player.playSound("bubble.pop", { volume: 0.55, pitch: 1.35 });
          player.onScreenDisplay.setActionBar("§b🫧 Coral Cerebro: +15 s O2");
        } catch {
          // Ignorar
        }
      }
    }
  }

  private deliverHarvest(
    player: Player,
    block: Block,
    blockId: string,
    heldItemId: string | undefined
  ): void {
    const res = resolveFloraNodeHarvest(blockId, heldItemId);
    if (!res) return;

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const center = block.center();

    const give = (itemId: string, amount: number) => {
      const stack = new ItemStack(itemId, amount);
      const leftover = inv ? inv.addItem(stack) : stack;
      if (leftover) {
        try {
          block.dimension.spawnItem(leftover, center);
        } catch {
          // Ignorar
        }
      }
    };

    give(res.itemId, res.amount);
    if (res.extraItemId && res.extraAmount) {
      give(res.extraItemId, res.extraAmount);
    }

    try {
      player.playSound("random.pop", { volume: 0.6, pitch: res.usedKnife ? 1.3 : 1.05 });
      block.dimension.spawnParticle("minecraft:basic_bubble_particle", center);
    } catch {
      // Ignorar
    }
  }

  private claim(block: Block): boolean {
    const tick = system.currentTick;
    if (tick !== this.lastClaimTick) {
      this.lastClaimTick = tick;
      this.claimedThisTick.clear();
    }
    const key = `${block.dimension.id}:${block.x},${block.y},${block.z}`;
    if (this.claimedThisTick.has(key)) return false;
    this.claimedThisTick.add(key);
    return true;
  }

  private loadBrainCorals(): void {
    const raw = loadShardedWorldString(BRAIN_CORALS_SHARD_PREFIX);
    if (!raw) return;
    try {
      const list = JSON.parse(raw) as BrainCoralRecord[];
      if (Array.isArray(list)) {
        for (const c of list) if (c?.id) this.brainCorals.set(c.id, c);
      }
    } catch {
      // Ignorar
    }
  }

  private saveBrainCorals(): void {
    saveShardedWorldString(
      BRAIN_CORALS_SHARD_PREFIX,
      JSON.stringify(Array.from(this.brainCorals.values()))
    );
  }
}
