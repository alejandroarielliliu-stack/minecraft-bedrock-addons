import {
  CommandPermissionLevel,
  CustomCommandParamType,
  CustomCommandStatus,
  EntityComponentTypes,
  EquipmentSlot,
  ItemStack,
  Player,
  type StartupEvent,
  system,
} from "@minecraft/server";
import {
  FINS_BASIC_ITEM_ID,
  FLARE_ITEM_ID,
  OXYGEN_TANK_MK1_ITEM_ID,
} from "../config/gear.js";
import { getPlayerPelagosGear, getPlayerSubmersionInfo } from "../core/playerContext.js";
import type { OxygenSystem } from "./oxygen.js";
import type { PressureSystem } from "./pressure.js";

const KIT_ACTION_ENUM = "pelagos:kit_action";
const TEST_ITEM_IDS = new Set<string>([
  OXYGEN_TANK_MK1_ITEM_ID,
  FINS_BASIC_ITEM_ID,
  FLARE_ITEM_ID,
]);

function giveOrDropItem(player: Player, stack: ItemStack): void {
  const inventory = player.getComponent(EntityComponentTypes.Inventory);
  const container = inventory?.container;
  if (!container) {
    player.dimension.spawnItem(stack, player.location);
    return;
  }

  const leftover = container.addItem(stack);
  if (leftover) {
    player.dimension.spawnItem(leftover, player.location);
  }
}

function equipSafely(player: Player, slot: EquipmentSlot, itemId: string): void {
  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  if (!equippable) {
    giveOrDropItem(player, new ItemStack(itemId, 1));
    return;
  }

  const current = equippable.getEquipment(slot);
  if (current?.typeId === itemId) {
    return;
  }

  if (current) {
    giveOrDropItem(player, current.clone());
  }

  equippable.setEquipment(slot, new ItemStack(itemId, 1));
}

function clearPelagosKit(player: Player): number {
  let removedCount = 0;

  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  if (equippable) {
    for (const slot of [EquipmentSlot.Chest, EquipmentSlot.Feet]) {
      const equipped = equippable.getEquipment(slot);
      if (equipped && TEST_ITEM_IDS.has(equipped.typeId)) {
        equippable.setEquipment(slot, undefined);
        removedCount++;
      }
    }
  }

  const inventory = player.getComponent(EntityComponentTypes.Inventory);
  const container = inventory?.container;
  if (container) {
    for (let slot = 0; slot < container.size; slot++) {
      const item = container.getItem(slot);
      if (item && TEST_ITEM_IDS.has(item.typeId)) {
        container.setItem(slot, undefined);
        removedCount += item.amount;
      }
    }
  }

  return removedCount;
}

/**
 * Registra los comandos de prueba rápida de PELAGOS en el evento `startup`:
 *  - `/pelagos:kit [equip|give|clear]`
 *  - `/pelagos:status`
 *  - `/pelagos:refill`
 */
export function registerPelagosCommands(
  startupEvent: StartupEvent,
  oxygenSystem: OxygenSystem,
  pressureSystem: PressureSystem
): void {
  const { customCommandRegistry } = startupEvent;

  customCommandRegistry.registerEnum(KIT_ACTION_ENUM, ["equip", "give", "clear"]);

  customCommandRegistry.registerCommand(
    {
      name: "pelagos:kit",
      description: "Entrega, equipa o retira el kit de prueba Mk1 de PELAGOS.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
      optionalParameters: [
        {
          name: KIT_ACTION_ENUM,
          type: CustomCommandParamType.Enum,
        },
      ],
    },
    (origin, actionArg?: unknown) => {
      const entity = origin.sourceEntity;
      if (!(entity instanceof Player)) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Este comando solo puede ejecutarlo un jugador.",
        };
      }

      const action = typeof actionArg === "string" ? actionArg : "equip";

      system.run(() => {
        if (!entity.isValid) {
          return;
        }

        if (action === "clear") {
          const removed = clearPelagosKit(entity);
          oxygenSystem.refillPlayer(entity);
          entity.sendMessage(
            `§3[PELAGOS]§r Kit retirado (${removed} ítems). Ahora puedes probar Zona 1, Zona 2 y Y≤24 sin protección.`
          );
          return;
        }

        if (action === "give") {
          giveOrDropItem(entity, new ItemStack(OXYGEN_TANK_MK1_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FINS_BASIC_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FLARE_ITEM_ID, 16));
          entity.sendMessage(
            "§3[PELAGOS]§r Kit Mk1 añadido al inventario: §bTanque O2 Mk1§r, §bAletas Básicas§r y §e16x Bengalas§r. Equipa tanque y aletas tocándolos."
          );
          return;
        }

        // Acción por defecto: "equip"
        equipSafely(entity, EquipmentSlot.Chest, OXYGEN_TANK_MK1_ITEM_ID);
        equipSafely(entity, EquipmentSlot.Feet, FINS_BASIC_ITEM_ID);
        giveOrDropItem(entity, new ItemStack(FLARE_ITEM_ID, 16));
        oxygenSystem.refillPlayer(entity);

        entity.sendMessage(
          "§3[PELAGOS]§r Kit Mk1 equipado: §bTanque O2 Mk1§r (90s O2 + protección Zona 2), §bAletas Básicas§r y §e16x Bengalas§r. Usa §e/pelagos:kit clear§r para probar sin equipo."
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  customCommandRegistry.registerCommand(
    {
      name: "pelagos:status",
      description: "Muestra telemetría de profundidad, oxígeno, presión y niebla activa.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    (origin) => {
      const entity = origin.sourceEntity;
      if (!(entity instanceof Player)) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Este comando solo puede ejecutarlo un jugador.",
        };
      }

      system.run(() => {
        if (!entity.isValid) {
          return;
        }

        const submersion = getPlayerSubmersionInfo(entity);
        const gear = getPlayerPelagosGear(entity);
        const o2 = oxygenSystem.getPlayerState(entity);
        const pressure = pressureSystem.getPlayerStatus(entity);
        const zoneLabel = submersion.zone
          ? `${submersion.zone.hudColor}${submersion.zone.displayName}`
          : "§aSuperficie / Aire";

        entity.sendMessage(
          [
            "§3══════ PELAGOS — Telemetría ══════",
            `§7Coordenada Y: §f${submersion.currentY} §7| Profundidad: §b${submersion.depthMeters}m`,
            `§7Zona: ${zoneLabel} §7| Sumergido: §f${submersion.isUnderwater ? "Sí" : "No"}${submersion.isInBubbleColumn ? " §b(Burbujas)" : ""}`,
            `§7Oxígeno: §b${Math.ceil(o2.currentOxygenSeconds)}/${Math.round(o2.maxOxygenSeconds)}s`,
            `§7Equipo: §fTanque=${gear.equippedTank ? "§aMk1 (Equipado)" : gear.hasUnequippedTankInInventory ? "§eEn inventario" : "§cNo"} §7| Aletas=${gear.equippedFins ? "§aSí" : "§cNo"}`,
            `§7Presión: §fProtección Tier ${gear.protectionTier} §7| Sobrepasada: ${pressure.isOverpressured ? "§cSÍ" : "§aNO"}`,
            `§7Niebla activa: §f${pressure.activeFogId ?? "vanilla"}`,
          ].join("\n")
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  customCommandRegistry.registerCommand(
    {
      name: "pelagos:refill",
      description: "Recarga tu reserva de oxígeno al 100% al instante.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
    },
    (origin) => {
      const entity = origin.sourceEntity;
      if (!(entity instanceof Player)) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Este comando solo puede ejecutarlo un jugador.",
        };
      }

      system.run(() => {
        if (!entity.isValid) {
          return;
        }

        const state = oxygenSystem.refillPlayer(entity);
        entity.sendMessage(
          `§3[PELAGOS]§r Oxígeno recargado al máximo (§b${Math.round(state.maxOxygenSeconds)}s§r).`
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );
}
