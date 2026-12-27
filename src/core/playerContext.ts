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
  COMPASS_ITEM_ID,
  type FinsConfig,
  OXYGEN_TANK_BY_ITEM_ID,
  OXYGEN_TANK_UHC_ITEM_ID,
  type OxygenTankConfig,
  RADIATION_GLOVES_ITEM_ID,
  RADIATION_HELMET_ITEM_ID,
  RADIATION_SUIT_ITEM_ID,
  REBREATHER_ITEM_ID,
  REINFORCED_DIVE_SUIT_ITEM_ID,
  SEA_PROPULSOR_ITEM_ID,
  STILLSUIT_ITEM_ID,
  SWIM_FINS_BY_ITEM_ID,
  HELD_PENALTY_TOOL_IDS,
} from "../config/gear.js";
import {
  type DepthZoneConfig,
  getDepthMeters,
  getDepthZoneForY,
  getEffectiveDepthMeters,
} from "../config/zones.js";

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
  /** Verdadero cuando el cuerpo está en agua pero la cabeza ya sale a la superficie. */
  readonly isAtWaterSurface: boolean;
  readonly headBlockId: string;
  readonly currentY: number;
  /** Profundidad literal en bloques bajo Y=62. */
  readonly depthMeters: number;
  /** Profundidad efectiva en metros Subnautica (0..100..200+ m). */
  readonly effectiveDepthMeters: number;
  readonly zone: DepthZoneConfig | undefined;
}

export interface PlayerPelagosGear {
  readonly equippedTank: OxygenTankConfig | undefined;
  readonly hasUnequippedTankInInventory: boolean;
  readonly equippedFins: FinsConfig | undefined;
  readonly hasUnequippedFinsInInventory: boolean;
  readonly hasRebreather: boolean;
  readonly hasReinforcedDiveSuit: boolean;
  readonly hasStillsuit: boolean;
  readonly hasCompass: boolean;
  readonly hasFullRadiationSuit: boolean;
  readonly radiationPiecesEquipped: number;
  readonly holdingSeaglide: boolean;
  readonly holdingPenaltyTool: boolean;
  readonly mainhandItemId: string | undefined;
  /** Cantidad de Tanques UHC adicionales cargados en inventario (cada uno -0.95 m/s). */
  readonly extraUhcTanksInInventory: number;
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
      isAtWaterSurface: false,
      headBlockId: "minecraft:air",
      currentY,
      depthMeters: 0,
      effectiveDepthMeters: 0,
      zone: undefined,
    };
  }

  const headBlock = tryGetBlock(player.dimension, headLoc);
  const feetBlock = tryGetBlock(player.dimension, feetLoc);

  const headIsBubble = isBubbleColumnBlock(headBlock);
  const feetIsBubble = isBubbleColumnBlock(feetBlock);
  const isInBubbleColumn = headIsBubble || feetIsBubble;

  const headIsWater = isWaterLikeBlock(headBlock);
  const feetIsWater = isWaterLikeBlock(feetBlock);
  const isUnderwater = headIsWater || headIsBubble;
  const isHeadInWater = headIsWater && !isInBubbleColumn;
  const isInWater = player.isInWater || isUnderwater || feetIsWater;
  const isAtWaterSurface = isInWater && !isUnderwater;

  const sampleY = Math.floor(feetLoc.y);
  const zone = isUnderwater ? getDepthZoneForY(sampleY) : undefined;

  return {
    isOverworld: true,
    isInWater,
    isUnderwater,
    isHeadInWater,
    isInBubbleColumn,
    isAtWaterSurface,
    headBlockId: headBlock?.typeId ?? "minecraft:air",
    currentY: sampleY,
    depthMeters: isUnderwater ? getDepthMeters(sampleY) : 0,
    effectiveDepthMeters: isUnderwater ? Math.round(getEffectiveDepthMeters(feetLoc.y)) : 0,
    zone,
  };
}

export function getPlayerPelagosGear(player: Player): PlayerPelagosGear {
  let equippedTank: OxygenTankConfig | undefined;
  let equippedFins: FinsConfig | undefined;
  let hasRebreather = false;
  let hasReinforcedDiveSuit = false;
  let hasStillsuit = false;
  let hasCompass = false;
  let hasRadHelmet = false;
  let hasRadSuit = false;
  let hasRadGloves = false;
  let mainhandItemId: string | undefined;
  let holdingSeaglide = false;
  let holdingPenaltyTool = false;

  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  if (equippable) {
    const headItem = equippable.getEquipment(EquipmentSlot.Head);
    if (headItem) {
      if (headItem.typeId === REBREATHER_ITEM_ID) hasRebreather = true;
      if (headItem.typeId === RADIATION_HELMET_ITEM_ID) hasRadHelmet = true;
    }

    const chestItem = equippable.getEquipment(EquipmentSlot.Chest);
    if (chestItem) {
      equippedTank = OXYGEN_TANK_BY_ITEM_ID.get(chestItem.typeId);
      if (chestItem.typeId === RADIATION_SUIT_ITEM_ID) hasRadSuit = true;
      if (chestItem.typeId === REINFORCED_DIVE_SUIT_ITEM_ID) hasReinforcedDiveSuit = true;
    }

    const legsItem = equippable.getEquipment(EquipmentSlot.Legs);
    if (legsItem) {
      if (legsItem.typeId === RADIATION_SUIT_ITEM_ID) hasRadSuit = true;
      if (legsItem.typeId === REINFORCED_DIVE_SUIT_ITEM_ID) hasReinforcedDiveSuit = true;
      if (legsItem.typeId === STILLSUIT_ITEM_ID) hasStillsuit = true;
    }

    const feetItem = equippable.getEquipment(EquipmentSlot.Feet);
    if (feetItem) {
      equippedFins = SWIM_FINS_BY_ITEM_ID.get(feetItem.typeId);
    }

    const offhandItem = equippable.getEquipment(EquipmentSlot.Offhand);
    if (offhandItem?.typeId === RADIATION_GLOVES_ITEM_ID) {
      hasRadGloves = true;
    }
    if (offhandItem?.typeId === COMPASS_ITEM_ID) {
      hasCompass = true;
    }

    const mainItem = equippable.getEquipment(EquipmentSlot.Mainhand);
    if (mainItem) {
      mainhandItemId = mainItem.typeId;
      holdingSeaglide = mainItem.typeId === SEA_PROPULSOR_ITEM_ID;
      holdingPenaltyTool = !holdingSeaglide && HELD_PENALTY_TOOL_IDS.has(mainItem.typeId);
    }
  }

  let hasUnequippedTankInInventory = false;
  let hasUnequippedFinsInInventory = false;
  let extraUhcTanksInInventory = 0;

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
      if (item.typeId === OXYGEN_TANK_UHC_ITEM_ID) {
        extraUhcTanksInInventory += item.amount;
      }
      if (item.typeId === COMPASS_ITEM_ID) {
        hasCompass = true;
      }
    }
  }

  const radiationPiecesEquipped =
    (hasRadHelmet ? 1 : 0) + (hasRadSuit ? 1 : 0) + (hasRadGloves ? 1 : 0);

  return {
    equippedTank,
    hasUnequippedTankInInventory,
    equippedFins,
    hasUnequippedFinsInInventory,
    hasRebreather,
    hasReinforcedDiveSuit,
    hasStillsuit,
    hasCompass,
    hasFullRadiationSuit: radiationPiecesEquipped === 3,
    radiationPiecesEquipped,
    holdingSeaglide,
    holdingPenaltyTool,
    mainhandItemId,
    extraUhcTanksInInventory,
  };
}
