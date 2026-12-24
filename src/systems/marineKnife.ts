import {
  EntityComponentTypes,
  EquipmentSlot,
  ItemComponentTypes,
  type ItemCustomComponent,
  ItemStack,
  Player,
  type StartupEvent,
} from "@minecraft/server";
import { MARINE_KNIFE_ITEM_ID } from "../config/resources.js";
import { isSurvivalLikeGameMode } from "../core/playerContext.js";

export const MARINE_KNIFE_COMPONENT_ID = "pelagos:marine_knife_behavior";

const KELP_BONUS_CHANCE = 0.4;
const CORAL_BONUS_CHANCE = 0.35;

function damageKnifeInMainhand(player: Player, amount = 1): void {
  if (!isSurvivalLikeGameMode(player)) {
    return;
  }

  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  if (!equippable) {
    return;
  }

  const stack = equippable.getEquipment(EquipmentSlot.Mainhand);
  if (!stack || stack.typeId !== MARINE_KNIFE_ITEM_ID) {
    return;
  }

  const durability = stack.getComponent(ItemComponentTypes.Durability);
  if (!durability) {
    return;
  }

  const nextDamage = durability.damage + amount;
  if (nextDamage >= durability.maxDurability) {
    equippable.setEquipment(EquipmentSlot.Mainhand, undefined);
    try {
      player.playSound("random.break", { volume: 0.7, pitch: 1.0 });
    } catch {
      // Ignorar si falla audio
    }
    return;
  }

  durability.damage = nextDamage;
  equippable.setEquipment(EquipmentSlot.Mainhand, stack);
}

const marineKnifeComponent: ItemCustomComponent = {
  onMineBlock(event) {
    const { source, block, minedBlockPermutation } = event;
    if (!(source instanceof Player)) {
      return;
    }

    damageKnifeInMainhand(source, 1);

    if (!isSurvivalLikeGameMode(source)) {
      return;
    }

    const minedId = minedBlockPermutation.type.id;
    const center = block.center();

    // Bonus de recolección al cortar algas o corales con el Cuchillo Marino
    if (minedId === "minecraft:kelp" && Math.random() < KELP_BONUS_CHANCE) {
      try {
        block.dimension.spawnItem(new ItemStack("minecraft:kelp", 1), center);
        block.dimension.spawnParticle("minecraft:bubble_column_up_particle", center);
        source.playSound("bubble.pop", { volume: 0.4, pitch: 1.3 });
      } catch {
        // Ignorar
      }
      return;
    }

    if (
      minedId.includes("coral") &&
      !minedId.includes("dead_") &&
      Math.random() < CORAL_BONUS_CHANCE
    ) {
      try {
        block.dimension.spawnItem(new ItemStack(minedId, 1), center);
        block.dimension.spawnParticle("minecraft:endrod", center);
        source.playSound("bubble.pop", { volume: 0.4, pitch: 1.2 });
      } catch {
        // Ignorar si el bloque coralino no tiene ítem directo
      }
    }
  },

  onHitEntity(event) {
    const { attackingEntity, hitEntity, hadEffect } = event;
    if (!(attackingEntity instanceof Player) || !hadEffect) {
      return;
    }

    damageKnifeInMainhand(attackingEntity, 1);

    // Defensa ágil bajo el agua: pequeño impulso separador y burbujas
    if (attackingEntity.isInWater) {
      try {
        const view = attackingEntity.getViewDirection();
        hitEntity.applyKnockback({ x: view.x * 0.45, z: view.z * 0.45 }, 0.15);
        const targetLoc = hitEntity.location;
        hitEntity.dimension.spawnParticle("minecraft:bubble_column_up_particle", {
          x: targetLoc.x,
          y: targetLoc.y + 0.9,
          z: targetLoc.z,
        });
        attackingEntity.playSound("bubble.pop", { volume: 0.5, pitch: 0.9 });
      } catch {
        // Ignorar si la entidad murió en el golpe
      }
    }
  },
};

/**
 * Registra el componente custom del Cuchillo Marino (`pelagos:marine_knife`).
 */
export function registerMarineKnifeComponent(startupEvent: StartupEvent): void {
  startupEvent.itemComponentRegistry.registerCustomComponent(
    MARINE_KNIFE_COMPONENT_ID,
    marineKnifeComponent
  );
}
