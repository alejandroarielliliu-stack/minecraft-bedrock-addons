import {
  type Block,
  type Dimension,
  EntityComponentTypes,
  EquipmentSlot,
  GameMode,
  type Player,
  type Vector3,
} from "@minecraft/server";
import {
  type FinsConfig,
  OXYGEN_TANK_BY_ITEM_ID,
  type OxygenTankConfig,
  SWIM_FINS_BY_ITEM_ID,
} from "../config/gear.js";
import { type DepthZoneConfig, getDepthMeters, getDepthZoneForY } from "../config/zones.js";

const WATER_BLOCK_IDS = new Set<string>(["minecraft:water", "minecraft:flowing_water"]);
const BUBBLE_COLUMN_BLOCK_ID = "minecraft:bubble_column";
const OVERWORLD_ID = "minecraft:overworld";

export interface PlayerSubmersionInfo {
  readonly isOverworld: boolean;
  readonly isInWater: boolean;
  /** Verdadero cuando la cabeza está dentro de agua o columna de burbujas. */
  readonly isUnderwater: boolean;
  /** Verdadero cuando la cabeza está sumergida en agua respirable (sin burbujas). */
  readonly isHeadInWater: boolean;
  /** Verdadero cuando el jugador toca una columna de burbujas (soul sand / magma). */
  readonly isInBubbleColumn: boolean;
  readonly headBlockId: string;
  readonly currentY: number;
  readonly depthMeters: number;
  readonly zone: DepthZoneConfig | undefined;
}

export interface PlayerPelagosGear {
  readonly equippedTank: OxygenTankConfig | undefined;
  readonly hasUnequippedTankInInventory: boolean;
  readonly equippedFins: FinsConfig | undefined;
  readonly hasUnequippedFinsInInventory: boolean;
  readonly protectionTier: number;
}

export function tryGetBlock(dimension: Dimension, location: Vector3): Block | undefined {
  try {
    return dimension.getBlock({
      x: Math.floor(location.x),
      y: Math.floor(location.y),
      z: Math.floor(location.z),
    });
  } catch {
    return undefined;
  }
}

export function isWaterLikeBlock(block: Block | undefined): boolean {
  if (!block) {
    return false;
  }
  if (WATER_BLOCK_IDS.has(block.typeId)) {
    return true;
  }
  try {
    return block.isWaterlogged;
  } catch {
    return false;
  }
}

export function isBubbleColumnBlock(block: Block | undefined): boolean {
  return block?.typeId === BUBBLE_COLUMN_BLOCK_ID;
}

export function isSurvivalLikeGameMode(player: Player): boolean {
  try {
    const mode = player.getGameMode();
    return mode === GameMode.Survival || mode === GameMode.Adventure;
  } catch {
    return true;
  }
}

export function getPlayerSubmersionInfo(player: Player): PlayerSubmersionInfo {
  const isOverworld = player.dimension.id === OVERWORLD_ID;
  const headLoc = player.getHeadLocation();
  const feetLoc = player.location;
  const currentY = Math.floor(feetLoc.y);

  if (!isOverworld) {
    return {
      isOverworld: false,
      isInWater: false,
      isUnderwater: false,
      isHeadInWater: false,
      isInBubbleColumn: false,
      headBlockId: "minecraft:air",
      currentY,
      depthMeters: 0,
      zone: undefined,
    };
  }

  const headBlock = tryGetBlock(player.dimension, headLoc);
  const feetBlock = tryGetBlock(player.dimension, feetLoc);

  const headIsBubble = isBubbleColumnBlock(headBlock);
  const feetIsBubble = isBubbleColumnBlock(feetBlock);
  const isInBubbleColumn = headIsBubble || feetIsBubble;

  const headIsWater = isWaterLikeBlock(headBlock);
  const isUnderwater = headIsWater || headIsBubble;
  const isHeadInWater = headIsWater && !isInBubbleColumn;

  const sampleY = Math.floor(feetLoc.y);
  const zone = isUnderwater ? getDepthZoneForY(sampleY) : undefined;

  return {
    isOverworld: true,
    isInWater: player.isInWater || isUnderwater,
    isUnderwater,
    isHeadInWater,
    isInBubbleColumn,
    headBlockId: headBlock?.typeId ?? "minecraft:air",
    currentY: sampleY,
    depthMeters: isUnderwater ? getDepthMeters(sampleY) : 0,
    zone,
  };
}

export function getPlayerPelagosGear(player: Player): PlayerPelagosGear {
  let equippedTank: OxygenTankConfig | undefined;
  let equippedFins: FinsConfig | undefined;
  let hasUnequippedTankInInventory = false;
  let hasUnequippedFinsInInventory = false;

  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  if (equippable) {
    const chestItem = equippable.getEquipment(EquipmentSlot.Chest);
    if (chestItem) {
      equippedTank = OXYGEN_TANK_BY_ITEM_ID.get(chestItem.typeId);
    }

    const feetItem = equippable.getEquipment(EquipmentSlot.Feet);
    if (feetItem) {
      equippedFins = SWIM_FINS_BY_ITEM_ID.get(feetItem.typeId);
    }
  }

  // Escaneo ligero del inventario solo si falta equipar tanque o aletas:
  // permite dar avisos útiles y soporta detección de tanque en inventario.
  if (!equippedTank || !equippedFins) {
    const inventory = player.getComponent(EntityComponentTypes.Inventory);
    const container = inventory?.container;
    if (container) {
      for (let slot = 0; slot < container.size; slot++) {
        const item = container.getItem(slot);
        if (!item) continue;

        if (!equippedTank && OXYGEN_TANK_BY_ITEM_ID.has(item.typeId)) {
          hasUnequippedTankInInventory = true;
        }
        if (!equippedFins && SWIM_FINS_BY_ITEM_ID.has(item.typeId)) {
          hasUnequippedFinsInInventory = true;
        }

        if (
          (equippedTank || hasUnequippedTankInInventory) &&
          (equippedFins || hasUnequippedFinsInInventory)
        ) {
          break;
        }
      }
    }
  }

  return {
    equippedTank,
    hasUnequippedTankInInventory,
    equippedFins,
    hasUnequippedFinsInInventory,
    protectionTier: equippedTank?.pressureProtectionTier ?? 0,
  };
}
