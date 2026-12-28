import {
  type Block,
  type Dimension,
  EntityComponentTypes,
  GameMode,
  ItemStack,
  type Player,
  type StartupEvent,
  system,
  type Vector3,
} from "@minecraft/server";
import {
  ION_CUBE_FABRICATOR_BLOCK_ID,
  LARGE_DEPOSIT_KYANITE_BLOCK_ID,
  OUTCROPS,
  type OutcropConfig,
} from "../config/outcrop_config.js";
import { ION_CUBE_ITEM_ID, KYANITE_ITEM_ID } from "../config/resources.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { drawWeightedShuffleBag, rollLargeDepositKyanite } from "../core/shuffle_bag.js";

const ION_FABRICATOR_COOLDOWN_TICKS = 60 * 20; // Regenera 1 Cubo de Iones infinito cada 60 s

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
        // Chunk descargado
      }
    }
  }

  try {
    const rare = config.rareItems.includes(itemId);
    player.playSound(rare ? "random.orb" : "random.pop", {
      volume: 0.6,
      pitch: rare ? 1.35 : 1,
    });
  } catch {
    // Jugador desconectado
  }

  try {
    const type = block.typeId;
    const underwater = type === "minecraft:water" || type === "minecraft:flowing_water";
    const particle = underwater ? "minecraft:basic_bubble_particle" : "minecraft:basic_crit_particle";
    dimension.spawnParticle(particle, center);
  } catch {
    // Opcional
  }
}

function harvestOutcrop(player: Player, block: Block, blockId: string): void {
  const config = OUTCROPS.get(blockId);
  if (!config) return;

  const center = block.center();
  const key = `pelagos:bag_${config.bagKey}_v2`;
  const { itemId, remaining } = drawWeightedShuffleBag(
    player.getDynamicProperty(key),
    config.weightedBag,
    Math.random,
    config.nestedSubBag === true
  );
  const stack = new ItemStack(itemId, 1);
  const container = player.getComponent(EntityComponentTypes.Inventory)?.container;
  player.setDynamicProperty(key, remaining);
  const leftover = container ? container.addItem(stack) : stack;
  if (leftover) {
    block.dimension.spawnItem(leftover, center);
  }

  playFeedback(player, block, center, config, itemId);
}

/**
 * Hook expuesto en `PelagosBridge` para que el Sea Treader (Parte 1) genere
 * afloramientos de Esquisto infinitos al caminar.
 */
export function spawnSeaTreaderShale(dimension: Dimension, location: Vector3): boolean {
  try {
    const block = dimension.getBlock({
      x: Math.floor(location.x),
      y: Math.floor(location.y),
      z: Math.floor(location.z),
    });
    if (!block) return false;
    const isWater = block.typeId === "minecraft:water" || block.typeId === "minecraft:flowing_water";
    if (!isWater && block.typeId !== "minecraft:air") return false;
    block.setType("pelagos:shale_outcrop");
    if (isWater) block.setWaterlogged(true);
    return true;
  } catch {
    return false;
  }
}

export function registerOutcropComponent(startup: StartupEvent): void {
  const claimed = new Set<string>();
  let lastTick = -1;
  const ionFabricatorNextTick = new Map<string, number>();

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
      const blockId = brokenBlockPermutation.type.id;
      if (!OUTCROPS.has(blockId) || !claim(block)) return;
      harvestOutcrop(player, block, blockId);
    },
  });

  // Gran Depósito de Cianita (11 chunks, 25% doble gota; exclusivo de Brazo Taladro P.R.A.W.N. en Survival)
  startup.blockComponentRegistry.registerCustomComponent("pelagos:large_deposit", {
    onPlayerBreak({ player, block, brokenBlockPermutation }) {
      if (!player || brokenBlockPermutation.type.id !== LARGE_DEPOSIT_KYANITE_BLOCK_ID) return;
      const isCreative = player.getGameMode() === GameMode.Creative;
      const vehicle = PelagosBridge.getPlayerVehicle(player);
      if (!isCreative && vehicle?.kind !== "prawn") {
        // Restaurar el depósito en Survival si se intentó picar a mano sin Traje P.R.A.W.N.
        try {
          block.setType(LARGE_DEPOSIT_KYANITE_BLOCK_ID);
        } catch {
          // Ignorar
        }
        player.sendMessage(
          "§e[Depósito Grande de Cianita]§r Demasiado duro para picar a mano. Usa un §bTraje P.R.A.W.N. con Brazo Taladro§r (`pelagos:prawn_drill_arm`)."
        );
        return;
      }
      const amount = rollLargeDepositKyanite(Math.random);
      const center = block.center();
      try {
        block.dimension.spawnItem(new ItemStack(KYANITE_ITEM_ID, amount), center);
        player.playSound("random.orb", { volume: 0.7, pitch: 1.25 });
        player.sendMessage(`§b[Depósito de Cianita]§r Extraídos §a${amount}× Cianita§r (11 chunks con 25% doble gota).`);
      } catch {
        // Ignorar
      }
    },
  });

  // Fuente infinita: Impresora de Cubos de Iones (§3.1)
  startup.blockComponentRegistry.registerCustomComponent("pelagos:ion_cube_fabricator_behavior", {
    onPlayerInteract({ player, block }) {
      if (!player || block.typeId !== ION_CUBE_FABRICATOR_BLOCK_ID) return;
      const key = `${block.dimension.id}:${block.x},${block.y},${block.z}`;
      const now = system.currentTick;
      const readyAt = ionFabricatorNextTick.get(key) ?? 0;

      if (now < readyAt) {
        const secs = Math.ceil((readyAt - now) / 20);
        player.sendMessage(`§a[Impresora de Cubos de Iones]§r Regenerando matriz energética (${secs} s)...`);
        return;
      }

      ionFabricatorNextTick.set(key, now + ION_FABRICATOR_COOLDOWN_TICKS);
      const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
      const stack = new ItemStack(ION_CUBE_ITEM_ID, 1);
      const leftover = inv ? inv.addItem(stack) : stack;
      if (leftover) block.dimension.spawnItem(leftover, block.center());

      try {
        player.playSound("beacon.power", { volume: 0.65, pitch: 1.35 });
        block.dimension.spawnParticle("minecraft:endrod", block.center());
      } catch {
        // Ignorar
      }
      player.sendMessage("§a[Impresora de Cubos de Iones]§r Obtenido §21× Cubo de Iones§r (fuente infinita).");
    },
  });
}
