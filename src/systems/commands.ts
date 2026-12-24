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
  HABITAT_BUILDER_ITEM_ID,
  OXYGEN_TANK_MK1_ITEM_ID,
  SEA_PROPULSOR_ITEM_ID,
} from "../config/gear.js";
import { CORALLITE_TITANIUM_ITEM_ID, MARINE_KNIFE_ITEM_ID } from "../config/resources.js";
import { getPlayerPelagosGear, getPlayerSubmersionInfo } from "../core/playerContext.js";
import type { BaseBuilderSystem } from "./baseBuilder.js";
import type { OxygenSystem } from "./oxygen.js";
import type { PressureSystem } from "./pressure.js";

const KIT_ACTION_ENUM = "pelagos:kit_action";
const TEST_ITEM_IDS = new Set<string>([
  OXYGEN_TANK_MK1_ITEM_ID,
  FINS_BASIC_ITEM_ID,
  FLARE_ITEM_ID,
  MARINE_KNIFE_ITEM_ID,
  SEA_PROPULSOR_ITEM_ID,
  HABITAT_BUILDER_ITEM_ID,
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

function giveBaseMaterials(player: Player): void {
  giveOrDropItem(player, new ItemStack("minecraft:copper_ingot", 12));
  giveOrDropItem(player, new ItemStack("minecraft:glass", 12));
  giveOrDropItem(player, new ItemStack(CORALLITE_TITANIUM_ITEM_ID, 4));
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
 *  - `/pelagos:kit [equip|give|base|clear]`
 *  - `/pelagos:status`
 *  - `/pelagos:refill`
 */
export function registerPelagosCommands(
  startupEvent: StartupEvent,
  oxygenSystem: OxygenSystem,
  pressureSystem: PressureSystem,
  baseBuilderSystem: BaseBuilderSystem
): void {
  const { customCommandRegistry } = startupEvent;

  customCommandRegistry.registerEnum(KIT_ACTION_ENUM, ["equip", "give", "base", "clear"]);

  customCommandRegistry.registerCommand(
    {
      name: "pelagos:kit",
      description: "Entrega, equipa o retira el kit de prueba completo de PELAGOS.",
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

        if (action === "base") {
          giveOrDropItem(entity, new ItemStack(HABITAT_BUILDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEA_PROPULSOR_ITEM_ID, 1));
          giveBaseMaterials(entity);
          entity.sendMessage(
            "§3[PELAGOS]§r Pack de Base entregado: §bConstructor de Hábitat§r, §bImpulsor Manual§r y materiales para 2 módulos (12 Cobre, 12 Vidrio, 4 Titanio Coralino)."
          );
          return;
        }

        if (action === "give") {
          giveOrDropItem(entity, new ItemStack(OXYGEN_TANK_MK1_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FINS_BASIC_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(MARINE_KNIFE_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEA_PROPULSOR_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(HABITAT_BUILDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FLARE_ITEM_ID, 16));
          giveBaseMaterials(entity);
          entity.sendMessage(
            "§3[PELAGOS]§r Kit completo añadido al inventario (equipo Mk1, Impulsor, Constructor, Bengalas y materiales para 2 bases)."
          );
          return;
        }

        // Acción por defecto: "equip"
        equipSafely(entity, EquipmentSlot.Chest, OXYGEN_TANK_MK1_ITEM_ID);
        equipSafely(entity, EquipmentSlot.Feet, FINS_BASIC_ITEM_ID);
        giveOrDropItem(entity, new ItemStack(MARINE_KNIFE_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(SEA_PROPULSOR_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(HABITAT_BUILDER_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(FLARE_ITEM_ID, 16));
        giveBaseMaterials(entity);
        oxygenSystem.refillPlayer(entity);

        entity.sendMessage(
          "§3[PELAGOS]§r Kit completo equipado: §bTanque O2 Mk1§r, §bAletas§r, §bCuchillo§r, §bImpulsor Manual§r, §bConstructor de Hábitat§r, §e16× Bengalas§r y materiales para 2 bases. Usa §e/pelagos:kit clear§r para probar sin equipo."
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  customCommandRegistry.registerCommand(
    {
      name: "pelagos:status",
      description: "Muestra telemetría de profundidad, oxígeno, presión, niebla y hábitats.",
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
        const insideBase = baseBuilderSystem.isPlayerInsideBase(entity);
        const zoneLabel = insideBase
          ? "§3⌂ Hábitat Presurizado"
          : submersion.zone
            ? `${submersion.zone.hudColor}${submersion.zone.displayName}`
            : "§aSuperficie / Aire";

        entity.sendMessage(
          [
            "§3══════ PELAGOS — Telemetría ══════",
            `§7Coordenada Y: §f${submersion.currentY} §7| Profundidad: §b${submersion.depthMeters}m`,
            `§7Zona: ${zoneLabel} §7| Sumergido: §f${submersion.isUnderwater ? "Sí" : "No"}${submersion.isInBubbleColumn ? " §b(Burbujas)" : ""}`,
            gear.equippedTank
              ? `§7Oxígeno: §bTanque ${Math.ceil(o2.currentOxygenSeconds)}/${Math.round(o2.maxOxygenSeconds)}s §7+ §f${o2.vanillaReserveSeconds}s burbujas vanilla`
              : `§7Oxígeno: §f${o2.vanillaReserveSeconds}s burbujas vanilla §8(sin tanque)`,
            `§7Equipo: §fTanque=${gear.equippedTank ? "§aMk1 (Equipado)" : gear.hasUnequippedTankInInventory ? "§eEn inventario" : "§cNo"} §7| Aletas=${gear.equippedFins ? "§aSí" : "§cNo"}`,
            `§7Presión: §fProtección Tier ${gear.protectionTier} §7| Sobrepasada: ${pressure.isOverpressured ? "§cSÍ" : "§aNO"}`,
            `§7Hábitat: §f${insideBase ? "§aDentro de base" : "§7Exterior"} §7(Bases activas: §f${baseBuilderSystem.getBaseCount()}§7)`,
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
          state.maxOxygenSeconds > 0
            ? `§3[PELAGOS]§r Tanque Mk1 recargado al máximo (§b${Math.round(state.maxOxygenSeconds)}s§r + ${state.vanillaReserveSeconds}s burbujas vanilla).`
            : "§3[PELAGOS]§r No llevas tanque equipado (usa tus 10 burbujas vanilla o equipa el Tanque Mk1)."
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );
}
