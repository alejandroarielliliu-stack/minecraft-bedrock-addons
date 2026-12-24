import {
  type Block,
  EntityComponentTypes,
  GameMode,
  ItemStack,
  type Player,
  type StartupEvent,
  system,
  type Vector3,
} from "@minecraft/server";
import { OUTCROPS, type OutcropConfig } from "../config/outcrop_config.js";
import { drawOutcropItem } from "../core/shuffle_bag.js";

function playFeedback(
  player: Player,
  block: Block,
  center: Vector3,
  config: OutcropConfig,
  itemId: string
): void {
  const dimension = block.dimension;
  try {
    dimension.playSound(config.breakSound, center);
  } catch {
    if (config.breakSound !== "dig.stone") {
      try {
        dimension.playSound("dig.stone", center);
      } catch {
        // El chunk puede haberse descargado.
      }
    }
  }

  try {
    const rare = config.rareItems.includes(itemId);
    player.playSound(rare ? "random.orb" : "random.pop", { volume: 0.6, pitch: rare ? 1.35 : 1 });
  } catch {
    // El jugador puede haberse desconectado.
  }

  try {
    const type = block.typeId;
    const underwater = type === "minecraft:water" || type === "minecraft:flowing_water";
    const particle = underwater ? "minecraft:basic_bubble_particle" : "minecraft:basic_crit_particle";
    dimension.spawnParticle(particle, center);
  } catch {
    // Las partículas son opcionales y no afectan la entrega.
  }
}

function harvestOutcrop(player: Player, block: Block, blockId: string): void {
  const config = OUTCROPS.get(blockId);
  if (!config) return;

  const center = block.center();
  const key = `pelagos:bag_${config.bagKey}`;
  const { itemId, remaining } = drawOutcropItem(player.getDynamicProperty(key), config.pool, Math.random);
  const stack = new ItemStack(itemId, 1);
  const container = player.getComponent(EntityComponentTypes.Inventory)?.container;
  player.setDynamicProperty(key, remaining);
  const leftover = container ? container.addItem(stack) : stack;
  if (leftover) {
    block.dimension.spawnItem(leftover, center);
  }

  playFeedback(player, block, center, config, itemId);
}

export function registerOutcropComponent(startup: StartupEvent): void {
  // Reserva compartida por ambas rutas y todos los jugadores, solo durante este tick.
  const claimed = new Set<string>();
  let lastTick = -1;

  function claim(block: Block): boolean {
    const tick = system.currentTick;
    if (tick !== lastTick) {
      lastTick = tick;
      claimed.clear();
    }
    const key = `${block.dimension.id}:${block.x},${block.y},${block.z}`;
    if (claimed.has(key)) return false;
    claimed.add(key);
    return true;
  }

  startup.blockComponentRegistry.registerCustomComponent("pelagos:outcrop", {
    onPlayerInteract({ player, block }) {
      if (!player || player.isSneaking || player.getGameMode() !== GameMode.Survival) return;
      const blockId = block.typeId;
      if (!OUTCROPS.has(blockId) || !claim(block)) return;

      const wasWaterlogged = block.isWaterlogged;
      block.setType(wasWaterlogged ? "minecraft:water" : "minecraft:air");
      harvestOutcrop(player, block, blockId);
    },

    onPlayerBreak({ player, block, brokenBlockPermutation }) {
      if (!player || player.getGameMode() !== GameMode.Survival) return;
      // Bedrock ya retiró el bloque y restauró el líquido en la ruptura manual.
      const blockId = brokenBlockPermutation.type.id;
      if (!OUTCROPS.has(blockId) || !claim(block)) return;
      harvestOutcrop(player, block, blockId);
    },
  });
}
