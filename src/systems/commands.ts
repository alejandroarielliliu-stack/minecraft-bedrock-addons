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
  PELAGOS_BIOMES,
  PELAGOS_BIOME_BY_ID,
  getBiomeAmbientTemperatureC,
  resolveBiomeAt,
  setPlayerBiomeOverride,
  type PelagosBiomeId,
} from "../config/biomes.js";
import {
  AIR_BLADDER_ITEM_ID,
  BEACON_ITEM_ID,
  COMPASS_ITEM_ID,
  CREATURE_DECOY_ITEM_ID,
  FINS_BASIC_ITEM_ID,
  FINS_SWIM_CHARGE_ITEM_ID,
  FINS_ULTRAGLIDE_ITEM_ID,
  FIRE_EXTINGUISHER_ITEM_ID,
  FIRST_AID_KIT_ITEM_ID,
  FLARE_ITEM_ID,
  FLASHLIGHT_ITEM_ID,
  GRAV_TRAP_ITEM_ID,
  HABITAT_BUILDER_ITEM_ID,
  LASER_CUTTER_ITEM_ID,
  OXYGEN_TANK_HC_ITEM_ID,
  OXYGEN_TANK_LIGHT_ITEM_ID,
  OXYGEN_TANK_MK1_ITEM_ID,
  OXYGEN_TANK_UHC_ITEM_ID,
  PATHFINDER_ITEM_ID,
  PDA_ITEM_ID,
  PROPULSION_CANNON_ITEM_ID,
  RADIATION_GLOVES_ITEM_ID,
  RADIATION_HELMET_ITEM_ID,
  RADIATION_SUIT_ITEM_ID,
  REBREATHER_ITEM_ID,
  REINFORCED_DIVE_SUIT_ITEM_ID,
  REPAIR_TOOL_ITEM_ID,
  REPULSION_CANNON_ITEM_ID,
  SCANNER_HUD_CHIP_ITEM_ID,
  SCANNER_ITEM_ID,
  SCANNER_RANGE_MODULE_ITEM_ID,
  SCANNER_SPEED_MODULE_ITEM_ID,
  SEA_PROPULSOR_ITEM_ID,
  STASIS_RIFLE_ITEM_ID,
  STILLSUIT_ITEM_ID,
  THERMOBLADE_ITEM_ID,
} from "../config/gear.js";
import {
  BATTERY_ITEM_ID,
  BLUE_TABLET_ITEM_ID,
  CREATURE_EGG_ITEM_ID,
  ENZYME_42_ITEM_ID,
  GAS_POD_ITEM_ID,
  HATCHING_ENZYMES_ITEM_ID,
  ION_CUBE_ITEM_ID,
  ION_POWER_CELL_ITEM_ID,
  KYANITE_ITEM_ID,
  MARINE_KNIFE_ITEM_ID,
  METAL_SALVAGE_ITEM_ID,
  ORANGE_TABLET_ITEM_ID,
  POWER_CELL_ITEM_ID,
  PURPLE_TABLET_ITEM_ID,
  REACTOR_ROD_ITEM_ID,
  SALT_DEPOSIT_ITEM_ID,
  TITANIUM_ITEM_ID,
} from "../config/resources.js";
import {
  CYCLOPS_DEPTH_MK3_ID,
  CYCLOPS_DOCKING_REPAIR_ID,
  CYCLOPS_ENGINE_EFFICIENCY_ID,
  CYCLOPS_FIRE_SUPPRESSION_ID,
  CYCLOPS_SHIELD_GENERATOR_ID,
  CYCLOPS_SONAR_ID,
  GAS_TORPEDO_ITEM_ID,
  MVB_ITEM_ID,
  PRAWN_DEPTH_MK2_ID,
  PRAWN_DRILL_ARM_ITEM_ID,
  PRAWN_GRAPPLE_ARM_ITEM_ID,
  PRAWN_JUMP_JET_UPGRADE_ID,
  PRAWN_PROPULSION_ARM_ITEM_ID,
  PRAWN_THERMAL_REACTOR_ID,
  PRAWN_TORPEDO_ARM_ITEM_ID,
  SEAMOTH_DEPTH_MK3_ID,
  SEAMOTH_PERIMETER_DEFENSE_ID,
  SEAMOTH_SOLAR_CHARGER_ID,
  SEAMOTH_SONAR_ID,
  SEAMOTH_TORPEDO_SYSTEM_ID,
  VEHICLE_CONTROL_ITEM_ID,
  VEHICLE_HULL_REINFORCEMENT_ID,
  VEHICLE_STORAGE_MODULE_ID,
  VEHICLE_UPGRADE_CONSOLE_BLOCK_ID,
  VORTEX_TORPEDO_ITEM_ID,
} from "../config/vehicles.js";
import { getDepthScale, setDepthScale } from "../config/zones.js";
import { PelagosBridge, type PelagosGameMode } from "../contracts/part1Bridge.js";
import { getPlayerPelagosGear, getPlayerSubmersionInfo } from "../core/playerContext.js";
import { ACU_CORE_BLOCK_ID } from "./acu.js";
import {
  EXTERIOR_GROWBED_BLOCK_ID,
  INTERIOR_GROWBED_BLOCK_ID,
  PLANT_POT_BLOCK_ID,
} from "./agriculture.js";
import {
  BASE_AIR_PUMP_BLOCK_ID,
  FLOATING_AIR_PUMP_BLOCK_ID,
  PIPE_BLOCK_ID,
} from "./airPipes.js";
import { TIGER_PLANT_BLOCK_ID } from "./faunaExtended.js";
import {
  BLUEPRINT_FRAGMENT_BLOCK_ID,
  DATA_BOX_BLOCK_ID,
  FORCE_FIELD_BLOCK_ID,
  PCF_INCUBATOR_BLOCK_ID,
  TABLET_PEDESTAL_BLUE_BLOCK_ID,
  TABLET_PEDESTAL_ORANGE_BLOCK_ID,
  TABLET_PEDESTAL_PURPLE_BLOCK_ID,
} from "./progression.js";
import type { BaseBuilderSystem } from "./baseBuilder.js";
import type { BaseGraphSystem } from "./baseGraph.js";
import type { BeaconSystem } from "./beacons.js";
import { POWER_TRANSMITTER_BLOCK_ID, type GraphFifoPowerGrid } from "./powerGridGraph.js";
import { SCANNER_ROOM_BLOCK_ID } from "./scannerRoom.js";
import type { DepthFogSystem } from "./depthFog.js";
import { ALIEN_ARCH_BLOCK_ID, NEPTUNE_PLATFORM_BLOCK_ID } from "./endgame.js";
import {
  BATTERY_CHARGER_BLOCK_ID,
  BED_BLOCK_ID,
  BENCH_BLOCK_ID,
  CHAIR_BLOCK_ID,
  COFFEE_MACHINE_BLOCK_ID,
  FLOODLIGHT_BLOCK_ID,
  POWER_CELL_CHARGER_BLOCK_ID,
  SMALL_AQUARIUM_BLOCK_ID,
  STANDING_LOCKER_BLOCK_ID,
  VENDING_MACHINE_BLOCK_ID,
  WALL_LOCKER_BLOCK_ID,
  WALL_SIGN_BLOCK_ID,
  WATERPROOF_LOCKER_BLOCK_ID,
} from "./furniture.js";
import type { GameModeManager } from "./gameModes.js";
import {
  BIOREACTOR_BLOCK_ID,
  NUCLEAR_REACTOR_BLOCK_ID,
  NUCLEAR_WASTE_DISPOSAL_BLOCK_ID,
  SOLAR_PANEL_BLOCK_ID,
  THERMAL_PLANT_BLOCK_ID,
  WATER_FILTRATION_BLOCK_ID,
} from "./generators.js";
import type { EnvironmentalHazardsSystem } from "./hazards.js";
import type { HydrodynamicsSystem } from "./hydrodynamics.js";
import type { KharaaSystem } from "./kharaa.js";
import type { LeviathansSystem } from "./leviathans.js";
import {
  FABRICATOR_BLOCK_ID,
  MEDKIT_FABRICATOR_BLOCK_ID,
  type LifepodSystem,
} from "./lifepod.js";
import type { OxygenSystem } from "./oxygen.js";
import type { PdaSystem } from "./pda.js";
import { RADIO_CONSOLE_BLOCK_ID, type RadioSystem } from "./radio.js";
import type { ScannerSystem } from "./scanner.js";
import type { SolarCycleSystem } from "./solarCycle.js";
import { MOD_STATION_BLOCK_ID } from "./stations.js";
import { SEALED_DOOR_BLOCK_ID } from "./supportTools.js";
import type { VitalsSystem } from "./vitals.js";
import {
  AURORA_LEAK_BLOCK_ID,
  KEYPAD_DOOR_BLOCK_ID,
  QEP_TERMINAL_BLOCK_ID,
  type WorldEventsSystem,
} from "./worldEvents.js";

const KIT_ACTION_ENUM = "pelagos:kit_action";
const MODE_NAME_ENUM = "pelagos:mode_name";
const EVENT_ACTION_ENUM = "pelagos:event_action";
const RADIO_ACTION_ENUM = "pelagos:radio_action";
const BIOME_ACTION_ENUM = "pelagos:biome_action";
const LEVIATHAN_ACTION_ENUM = "pelagos:leviathan_action";

const CLEARABLE_GEAR_IDS = new Set<string>([
  OXYGEN_TANK_MK1_ITEM_ID,
  OXYGEN_TANK_HC_ITEM_ID,
  OXYGEN_TANK_LIGHT_ITEM_ID,
  OXYGEN_TANK_UHC_ITEM_ID,
  FINS_BASIC_ITEM_ID,
  FINS_ULTRAGLIDE_ITEM_ID,
  FINS_SWIM_CHARGE_ITEM_ID,
  REBREATHER_ITEM_ID,
  RADIATION_HELMET_ITEM_ID,
  RADIATION_SUIT_ITEM_ID,
  RADIATION_GLOVES_ITEM_ID,
  REINFORCED_DIVE_SUIT_ITEM_ID,
  STILLSUIT_ITEM_ID,
  FLARE_ITEM_ID,
  MARINE_KNIFE_ITEM_ID,
  THERMOBLADE_ITEM_ID,
  SEA_PROPULSOR_ITEM_ID,
  HABITAT_BUILDER_ITEM_ID,
  AIR_BLADDER_ITEM_ID,
  SCANNER_ITEM_ID,
  GRAV_TRAP_ITEM_ID,
  PATHFINDER_ITEM_ID,
  REPAIR_TOOL_ITEM_ID,
  FLASHLIGHT_ITEM_ID,
  FIRE_EXTINGUISHER_ITEM_ID,
  LASER_CUTTER_ITEM_ID,
  CREATURE_DECOY_ITEM_ID,
  COMPASS_ITEM_ID,
  PDA_ITEM_ID,
  BEACON_ITEM_ID,
]);

export interface PelagosCommandContext {
  readonly oxygen: OxygenSystem;
  readonly depthFog: DepthFogSystem;
  readonly baseBuilder: BaseBuilderSystem;
  readonly baseGraph: BaseGraphSystem;
  readonly powerGrid: GraphFifoPowerGrid;
  readonly gameModes: GameModeManager;
  readonly vitals: VitalsSystem;
  readonly hydro: HydrodynamicsSystem;
  readonly hazards: EnvironmentalHazardsSystem;
  readonly solarCycle: SolarCycleSystem;
  readonly kharaa: KharaaSystem;
  readonly worldEvents: WorldEventsSystem;
  readonly scanner: ScannerSystem;
  readonly beacons: BeaconSystem;
  readonly radio: RadioSystem;
  readonly lifepod: LifepodSystem;
  readonly pda: PdaSystem;
  readonly leviathans: LeviathansSystem;
}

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

// ItemStack limita las cantidades al tamaño de pila, que para estos objetos es 1.
function givePair(player: Player, itemId: string): void {
  giveOrDropItem(player, new ItemStack(itemId, 1));
  giveOrDropItem(player, new ItemStack(itemId, 1));
}

function equipSafely(player: Player, slot: EquipmentSlot, itemId: string): void {
  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  if (!equippable) {
    giveOrDropItem(player, new ItemStack(itemId, 1));
    return;
  }

  const current = equippable.getEquipment(slot);
  if (current?.typeId === itemId) return;

  if (current) {
    giveOrDropItem(player, current.clone());
  }

  equippable.setEquipment(slot, new ItemStack(itemId, 1));
}

function giveBaseMaterials(player: Player): void {
  giveOrDropItem(player, new ItemStack("minecraft:copper_ingot", 12));
  giveOrDropItem(player, new ItemStack("minecraft:glass", 12));
  giveOrDropItem(player, new ItemStack(TITANIUM_ITEM_ID, 4));
}

function clearPelagosKit(player: Player): number {
  let removedCount = 0;

  const equippable = player.getComponent(EntityComponentTypes.Equippable);
  if (equippable) {
    for (const slot of [
      EquipmentSlot.Head,
      EquipmentSlot.Chest,
      EquipmentSlot.Legs,
      EquipmentSlot.Feet,
      EquipmentSlot.Offhand,
    ]) {
      const equipped = equippable.getEquipment(slot);
      if (equipped && CLEARABLE_GEAR_IDS.has(equipped.typeId)) {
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
      if (item && CLEARABLE_GEAR_IDS.has(item.typeId)) {
        container.setItem(slot, undefined);
        removedCount += item.amount;
      }
    }
  }

  return removedCount;
}

/**
 * Registra los comandos de prueba y administración de PELAGOS (Parte 2 + Bloque 3):
 *  - `/pelagos:kit [equip|give|base|parte2|parte3|clear]`
 *  - `/pelagos:radio [next|list]`
 *  - `/pelagos:lifepod`
 *  - `/pelagos:mode [survival|freedom|hardcore|creative]`
 *  - `/pelagos:event [...]`
 *  - `/pelagos:blueprints`
 *  - `/pelagos:status`
 *  - `/pelagos:refill`
 */
export function registerPelagosCommands(
  startupEvent: StartupEvent,
  ctx: PelagosCommandContext
): void {
  const { customCommandRegistry } = startupEvent;

  customCommandRegistry.registerEnum(KIT_ACTION_ENUM, [
    "equip",
    "give",
    "base",
    "parte1a",
    "parte1b",
    "parte1c",
    "parte2",
    "parte3",
    "parte4",
    "clear",
  ]);
  customCommandRegistry.registerEnum(MODE_NAME_ENUM, [
    "survival",
    "freedom",
    "hardcore",
    "creative",
  ]);
  customCommandRegistry.registerEnum(EVENT_ACTION_ENUM, [
    "aurora_explode",
    "aurora_seal",
    "sunbeam_start",
    "sunbeam_finish",
    "eclipse",
    "kharaa_next",
    "kharaa_cure",
    "qep_disable",
    "set_aurora_here",
    "set_sunbeam_here",
    "set_treecove_here",
    "depth_1",
    "depth_5",
  ]);
  customCommandRegistry.registerEnum(RADIO_ACTION_ENUM, ["next", "list"]);
  customCommandRegistry.registerEnum(BIOME_ACTION_ENUM, [
    "info",
    "clear",
    ...PELAGOS_BIOMES.map((b) => b.id),
  ]);
  customCommandRegistry.registerEnum(LEVIATHAN_ACTION_ENUM, [
    "status",
    "void_test",
    "reset_fixed",
  ]);

  // ── 1. /pelagos:kit ────────────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:kit",
      description: "Entrega, equipa o retira kits de prueba de PELAGOS (incluye parte2 y parte3).",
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
        if (!entity.isValid) return;

        if (action === "clear") {
          const removed = clearPelagosKit(entity);
          ctx.oxygen.refillPlayer(entity);
          entity.sendMessage(
            `§3[PELAGOS]§r Equipo retirado (${removed} ítems). Oxígeno reiniciado a 45 s base.`
          );
          return;
        }

        if (action === "base") {
          giveOrDropItem(entity, new ItemStack(HABITAT_BUILDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEA_PROPULSOR_ITEM_ID, 1));
          giveBaseMaterials(entity);
          giveOrDropItem(entity, new ItemStack(SOLAR_PANEL_BLOCK_ID, 2));
          giveOrDropItem(entity, new ItemStack(THERMAL_PLANT_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(BIOREACTOR_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(NUCLEAR_REACTOR_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(NUCLEAR_WASTE_DISPOSAL_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(WATER_FILTRATION_BLOCK_ID, 1));
          givePair(entity, REACTOR_ROD_ITEM_ID);
          entity.sendMessage(
            "§3[PELAGOS]§r Pack de Base + Energía entregado (Constructor, Impulsor, generadores, Filtradora y Papelera)."
          );
          return;
        }

        if (action === "parte2") {
          equipSafely(entity, EquipmentSlot.Head, REBREATHER_ITEM_ID);
          equipSafely(entity, EquipmentSlot.Chest, OXYGEN_TANK_UHC_ITEM_ID);
          equipSafely(entity, EquipmentSlot.Legs, REINFORCED_DIVE_SUIT_ITEM_ID);
          equipSafely(entity, EquipmentSlot.Feet, FINS_ULTRAGLIDE_ITEM_ID);

          giveOrDropItem(entity, new ItemStack(AIR_BLADDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(SCANNER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(GRAV_TRAP_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(PATHFINDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(REPAIR_TOOL_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FINS_SWIM_CHARGE_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(RADIATION_HELMET_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(RADIATION_SUIT_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(RADIATION_GLOVES_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack("pelagos:cured_peeper", 4));
          givePair(entity, "pelagos:cooked_peeper");
          giveOrDropItem(entity, new ItemStack("pelagos:large_filtered_water", 4));
          giveOrDropItem(entity, new ItemStack(ENZYME_42_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(ION_CUBE_ITEM_ID, 4));
          giveOrDropItem(entity, new ItemStack(KYANITE_ITEM_ID, 4));
          giveOrDropItem(entity, new ItemStack(METAL_SALVAGE_ITEM_ID, 4));
          giveOrDropItem(entity, new ItemStack(CREATURE_EGG_ITEM_ID, 2));
          giveOrDropItem(entity, new ItemStack(PURPLE_TABLET_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(ACU_CORE_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(ALIEN_ARCH_BLOCK_ID, 2));
          giveOrDropItem(entity, new ItemStack(NEPTUNE_PLATFORM_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(KEYPAD_DOOR_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(AURORA_LEAK_BLOCK_ID, 2));
          giveOrDropItem(entity, new ItemStack(QEP_TERMINAL_BLOCK_ID, 1));

          ctx.oxygen.refillPlayer(entity);
          ctx.vitals.refillPlayer(entity);
          entity.sendMessage("§3[PELAGOS Parte 2]§r Kit completo de Parte 2 equipado y entregado.");
          return;
        }

        if (action === "parte3") {
          equipSafely(entity, EquipmentSlot.Legs, STILLSUIT_ITEM_ID);
          giveOrDropItem(entity, new ItemStack(PDA_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(BEACON_ITEM_ID, 3));
          giveOrDropItem(entity, new ItemStack(COMPASS_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(THERMOBLADE_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FLASHLIGHT_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FLARE_ITEM_ID, 6));
          giveOrDropItem(entity, new ItemStack(FIRE_EXTINGUISHER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(LASER_CUTTER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(REPAIR_TOOL_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(CREATURE_DECOY_ITEM_ID, 3));
          giveOrDropItem(entity, new ItemStack(FIRST_AID_KIT_ITEM_ID, 2));
          // Semillas y cultivos clave
          givePair(entity, "pelagos:marblemelon");
          giveOrDropItem(entity, new ItemStack("pelagos:chinese_potato", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:gel_sack", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:brain_coral_sample", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:acid_mushroom", 4));
          // Peces + Sal + Huevos ACU
          giveOrDropItem(entity, new ItemStack("pelagos:live_reginald", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:live_bladderfish", 2));
          giveOrDropItem(entity, new ItemStack(SALT_DEPOSIT_ITEM_ID, 4));
          giveOrDropItem(entity, new ItemStack("pelagos:egg_cuddlefish", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:egg_crabsnake", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:egg_reefback", 1));
          // Estaciones y muebles clave
          giveOrDropItem(entity, new ItemStack(FABRICATOR_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(MOD_STATION_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(RADIO_CONSOLE_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(MEDKIT_FABRICATOR_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(EXTERIOR_GROWBED_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(INTERIOR_GROWBED_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(PLANT_POT_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(CHAIR_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(BENCH_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(BED_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(BATTERY_CHARGER_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(POWER_CELL_CHARGER_BLOCK_ID, 1));
          givePair(entity, BATTERY_ITEM_ID);
          giveOrDropItem(entity, new ItemStack(POWER_CELL_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(COFFEE_MACHINE_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(VENDING_MACHINE_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(STANDING_LOCKER_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(WALL_LOCKER_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(WATERPROOF_LOCKER_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(SMALL_AQUARIUM_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(FLOODLIGHT_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(WALL_SIGN_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEALED_DOOR_BLOCK_ID, 1));

          entity.sendMessage(
            "§3[PELAGOS Bloque 3]§r Kit completo entregado: PDA, Balizas, Brújula, Termocuchillo, Linterna, Bengala, Extintor, Cortador Láser, Stillsuit, Señuelos, Botiquines, semillas, peces, huevos ACU, estaciones y muebles."
          );
          return;
        }

        if (action === "parte4") {
          // Tuberías y Bombas de Aire
          giveOrDropItem(entity, new ItemStack(FLOATING_AIR_PUMP_BLOCK_ID, 2));
          giveOrDropItem(entity, new ItemStack(BASE_AIR_PUMP_BLOCK_ID, 2));
          giveOrDropItem(entity, new ItemStack(PIPE_BLOCK_ID, 15));
          // Cajas de Datos y Fragmentos
          giveOrDropItem(entity, new ItemStack(DATA_BOX_BLOCK_ID, 2));
          giveOrDropItem(entity, new ItemStack(BLUEPRINT_FRAGMENT_BLOCK_ID, 3));
          giveOrDropItem(entity, new ItemStack(SCANNER_ITEM_ID, 1));
          // Pedestales + 3 Tablillas + Barrera de Fuerza
          giveOrDropItem(entity, new ItemStack(TABLET_PEDESTAL_PURPLE_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(TABLET_PEDESTAL_ORANGE_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(TABLET_PEDESTAL_BLUE_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(FORCE_FIELD_BLOCK_ID, 4));
          giveOrDropItem(entity, new ItemStack(PURPLE_TABLET_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(ORANGE_TABLET_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(BLUE_TABLET_ITEM_ID, 1));
          // 5 plantas de Enzimas de Eclosión + Enzimas + Incubadora PCF
          giveOrDropItem(entity, new ItemStack("pelagos:sea_crown_seed", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:ghost_weed_seed", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:eye_stalk_seed", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:fungal_sample", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:bulbo_sample", 1));
          giveOrDropItem(entity, new ItemStack(HATCHING_ENZYMES_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(PCF_INCUBATOR_BLOCK_ID, 1));
          // Planta Tigre, Cápsula de Gas y huevos de fauna Bloque 4
          giveOrDropItem(entity, new ItemStack(TIGER_PLANT_BLOCK_ID, 2));
          giveOrDropItem(entity, new ItemStack(GAS_POD_ITEM_ID, 2));
          for (const eggId of [
            "pelagos:gasopod_spawn_egg",
            "pelagos:ampeel_spawn_egg",
            "pelagos:bleeder_spawn_egg",
            "pelagos:crabsnake_spawn_egg",
            "pelagos:boneshark_spawn_egg",
            "pelagos:sand_shark_spawn_egg",
            "pelagos:lava_lizard_spawn_egg",
            "pelagos:reefback_spawn_egg",
            "pelagos:cuddlefish_spawn_egg",
            "pelagos:fish_peeper_spawn_egg",
            "pelagos:fish_reginald_spawn_egg",
          ]) {
            try {
              giveOrDropItem(entity, new ItemStack(eggId, 1));
            } catch {
              // Ignorar si la versión de Bedrock nombra spawn egg distinto
            }
          }

          entity.sendMessage(
            "§3[PELAGOS Bloque 4]§r Kit completo entregado: Bombas de Aire + Tuberías, Caja de Datos, Fragmentos, 3 Pedestales + Tablillas + Barrera, 5 plantas + Enzimas de Eclosión + Incubadora PCF, Planta Tigre y fauna Bloque 4."
          );
          return;
        }

        if (action === "parte1a") {
          giveOrDropItem(entity, new ItemStack(HABITAT_BUILDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(REPAIR_TOOL_ITEM_ID, 1));
          // Piezas estructurales
          giveOrDropItem(entity, new ItemStack("pelagos:foundation", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:compartment_i", 4));
          giveOrDropItem(entity, new ItemStack("pelagos:compartment_t", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:glass_compartment_i", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:multipurpose_room", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:large_room", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:bulkhead", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:reinforcement", 4));
          giveOrDropItem(entity, new ItemStack("pelagos:moonpool", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:observatory", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:base_hatch", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:base_window", 2));
          giveOrDropItem(entity, new ItemStack("pelagos:large_room_glass_dome", 1));
          // Red eléctrica + Transmisores
          giveOrDropItem(entity, new ItemStack(POWER_TRANSMITTER_BLOCK_ID, 4));
          giveOrDropItem(entity, new ItemStack(SOLAR_PANEL_BLOCK_ID, 2));
          giveOrDropItem(entity, new ItemStack(THERMAL_PLANT_BLOCK_ID, 1));
          // Sala de Escáner + Mejoras + Chip HUD
          giveOrDropItem(entity, new ItemStack(SCANNER_ROOM_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(SCANNER_RANGE_MODULE_ITEM_ID, 4));
          giveOrDropItem(entity, new ItemStack(SCANNER_SPEED_MODULE_ITEM_ID, 2));
          giveOrDropItem(entity, new ItemStack(SCANNER_HUD_CHIP_ITEM_ID, 1));
          // Herramientas con física especial
          giveOrDropItem(entity, new ItemStack(STASIS_RIFLE_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(PROPULSION_CANNON_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(REPULSION_CANNON_ITEM_ID, 1));

          entity.sendMessage(
            "§3[PELAGOS Parte 1A]§r Kit entregado: Constructor, Reparador, piezas estructurales (Mamparo, Refuerzo, Moonpool, Sala Grande, Cúpula), Transmisores, Sala de Escáner + Mejoras + Chip HUD, Rifle de Estasis, Propulsión y Repulsión."
          );
          return;
        }

        if (action === "parte1b") {
          for (const eggId of [
            "pelagos:crabsquid_spawn_egg",
            "pelagos:warper_spawn_egg",
            "pelagos:lava_larva_spawn_egg",
            "pelagos:mesmer_spawn_egg",
            "pelagos:reaper_leviathan_spawn_egg",
            "pelagos:ghost_leviathan_adult_spawn_egg",
            "pelagos:ghost_leviathan_juvenile_spawn_egg",
            "pelagos:sea_dragon_leviathan_spawn_egg",
            "pelagos:sea_treader_spawn_egg",
          ]) {
            try {
              giveOrDropItem(entity, new ItemStack(eggId, 1));
            } catch {
              // Ignorar si el cliente usa otra convención de spawn egg
            }
          }
          giveOrDropItem(entity, new ItemStack(FLASHLIGHT_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(CREATURE_DECOY_ITEM_ID, 3));
          giveOrDropItem(entity, new ItemStack(STASIS_RIFLE_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(THERMOBLADE_ITEM_ID, 1));

          entity.sendMessage(
            "§3[PELAGOS Parte 1B]§r Kit entregado: huevos de Crabsquid, Warper, Lava Larva, Mesmer, Reaper, Ghost Adulto/Juvenil, Sea Dragon y Sea Treader (+ Linterna, Señuelos, Rifle de Estasis y Termocuchillo)."
          );
          return;
        }

        if (action === "parte1c") {
          // Desplegable MVB, Consola de Mejoras, Control de Cabina y Moonpool
          giveOrDropItem(entity, new ItemStack(MVB_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(VEHICLE_UPGRADE_CONSOLE_BLOCK_ID, 1));
          giveOrDropItem(entity, new ItemStack(VEHICLE_CONTROL_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack("pelagos:moonpool", 1));
          giveOrDropItem(entity, new ItemStack("pelagos:large_deposit_kyanite", 1));
          // Huevos de spawn directo de los 3 vehículos para pruebas rápidas
          for (const eggId of [
            "pelagos:seamoth_spawn_egg",
            "pelagos:prawn_suit_spawn_egg",
            "pelagos:cyclops_spawn_egg",
          ]) {
            try {
              giveOrDropItem(entity, new ItemStack(eggId, 1));
            } catch {
              // Ignorar
            }
          }
          // 4 Brazos P.R.A.W.N. + Torpedos + Mejoras clave Seamoth/PRAWN/Cyclops
          giveOrDropItem(entity, new ItemStack(PRAWN_DRILL_ARM_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(PRAWN_GRAPPLE_ARM_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(PRAWN_PROPULSION_ARM_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(PRAWN_TORPEDO_ARM_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(VORTEX_TORPEDO_ITEM_ID, 4));
          giveOrDropItem(entity, new ItemStack(GAS_TORPEDO_ITEM_ID, 4));
          giveOrDropItem(entity, new ItemStack(SEAMOTH_DEPTH_MK3_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEAMOTH_PERIMETER_DEFENSE_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEAMOTH_SOLAR_CHARGER_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEAMOTH_SONAR_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEAMOTH_TORPEDO_SYSTEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(VEHICLE_STORAGE_MODULE_ID, 1));
          giveOrDropItem(entity, new ItemStack(VEHICLE_HULL_REINFORCEMENT_ID, 1));
          giveOrDropItem(entity, new ItemStack(PRAWN_DEPTH_MK2_ID, 1));
          giveOrDropItem(entity, new ItemStack(PRAWN_JUMP_JET_UPGRADE_ID, 1));
          giveOrDropItem(entity, new ItemStack(PRAWN_THERMAL_REACTOR_ID, 1));
          giveOrDropItem(entity, new ItemStack(CYCLOPS_DEPTH_MK3_ID, 1));
          giveOrDropItem(entity, new ItemStack(CYCLOPS_SHIELD_GENERATOR_ID, 1));
          giveOrDropItem(entity, new ItemStack(CYCLOPS_SONAR_ID, 1));
          giveOrDropItem(entity, new ItemStack(CYCLOPS_FIRE_SUPPRESSION_ID, 1));
          giveOrDropItem(entity, new ItemStack(CYCLOPS_ENGINE_EFFICIENCY_ID, 1));
          giveOrDropItem(entity, new ItemStack(CYCLOPS_DOCKING_REPAIR_ID, 1));
          // Soporte de cabina y mantenimiento
          givePair(entity, ION_POWER_CELL_ITEM_ID);
          giveOrDropItem(entity, new ItemStack(REPAIR_TOOL_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FIRE_EXTINGUISHER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(CREATURE_DECOY_ITEM_ID, 4));

          entity.sendMessage(
            "§3[PELAGOS Parte 1C]§r Kit de Vehículos entregado: MVB, Consola de Mejoras, Control de Cabina, Seamoth, P.R.A.W.N. (+ 4 Brazos + Depósito Cianita), Cyclops, Mejoras MK3/Escudo/Sonar/Defensa Perimetral, Torpedos, Celdas de Iones, Reparador, Extintor y Señuelos."
          );
          return;
        }

        if (action === "give") {
          giveOrDropItem(entity, new ItemStack(PDA_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(OXYGEN_TANK_MK1_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FINS_BASIC_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(MARINE_KNIFE_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEA_PROPULSOR_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(HABITAT_BUILDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(SCANNER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(AIR_BLADDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FLARE_ITEM_ID, 16));
          giveBaseMaterials(entity);
          entity.sendMessage("§3[PELAGOS]§r Kit estándar añadido al inventario (incluye PDA).");
          return;
        }

        // Acción por defecto: "equip"
        equipSafely(entity, EquipmentSlot.Chest, OXYGEN_TANK_MK1_ITEM_ID);
        equipSafely(entity, EquipmentSlot.Feet, FINS_BASIC_ITEM_ID);
        giveOrDropItem(entity, new ItemStack(PDA_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(MARINE_KNIFE_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(SEA_PROPULSOR_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(HABITAT_BUILDER_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(SCANNER_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(AIR_BLADDER_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(FLARE_ITEM_ID, 16));
        giveBaseMaterials(entity);
        ctx.oxygen.refillPlayer(entity);

        entity.sendMessage(
          "§3[PELAGOS]§r Kit equipado con PDA. Usa §e/pelagos:kit parte3§r, §e/pelagos:kit parte2§r o §e/pelagos:lifepod§r."
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 2. /pelagos:radio [next|list] (Bloque 3 §6) ────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:radio",
      description: "Reproduce el siguiente mensaje de Radio o lista el estado de todos los hitos.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
      optionalParameters: [
        {
          name: RADIO_ACTION_ENUM,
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

      const action = typeof actionArg === "string" ? actionArg : "next";
      system.run(() => {
        if (!entity.isValid) return;
        if (action === "list") {
          const lines = ctx.radio.getSummaryLines();
          entity.sendMessage(
            [
              `§3══════ PELAGOS — Radio (${ctx.radio.isRepaired() ? "§aOperativa" : "§cAveriada"}§3) ══════`,
              ...lines,
            ].join("\n")
          );
          return;
        }
        ctx.radio.playNextMessage(entity, true);
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 2b. /pelagos:biome [info|clear|<biome_id>] (Bloque 4 §6) ───────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:biome",
      description: "Consulta el bioma actual (22 biomas), temperatura y tabla de spawn, o fuerza uno para probar.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false,
      optionalParameters: [
        {
          name: BIOME_ACTION_ENUM,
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

      const action = typeof actionArg === "string" ? actionArg : "info";
      system.run(() => {
        if (!entity.isValid) return;

        if (action === "clear") {
          setPlayerBiomeOverride(entity.id, undefined);
          entity.sendMessage("§3[BIOMA]§r Detección automática de bioma restaurada.");
          return;
        }

        if (action !== "info") {
          const target = PELAGOS_BIOME_BY_ID.get(action as PelagosBiomeId);
          if (target) {
            setPlayerBiomeOverride(entity.id, target.id);
            entity.sendMessage(
              `§3[BIOMA]§r Simulación de bioma activada: ${target.waterTintColor}#${target.index} ${target.displayName}§r (${target.minDepthMeters}–${target.maxDepthMeters} m, ${target.ambientTempMinC}–${target.ambientTempMaxC} °C). Usa §e/pelagos:biome clear§r para restaurar.`
            );
            return;
          }
        }

        const sub = getPlayerSubmersionInfo(entity);
        const biome = resolveBiomeAt(entity.location, sub.effectiveDepthMeters, entity.id);
        const tempC = getBiomeAmbientTemperatureC(biome, sub.effectiveDepthMeters);
        const resList =
          biome.resourceSpawns.length > 0
            ? biome.resourceSpawns.map((r) => r.id.replace("pelagos:", "").replace("minecraft:", "")).join(", ")
            : "Ninguno";
        const faunaList =
          biome.faunaSpawns.length > 0
            ? biome.faunaSpawns.map((f) => f.id.replace("pelagos:", "")).join(", ")
            : "Ninguna";
        const fragList =
          biome.fragmentBlueprints.length > 0 ? biome.fragmentBlueprints.join(", ") : "Ninguno";

        const lines = [
          `§3══════ Bioma #${biome.index}/22: ${biome.waterTintColor}${biome.displayName} §3══════`,
          `§7Profundidad rango: §f${biome.minDepthMeters}–${biome.maxDepthMeters} m §7(actual: §b${Math.round(sub.effectiveDepthMeters)} m§7)`,
          `§7Temperatura base: §e${tempC} °C §7(rango ${biome.ambientTempMinC}–${biome.ambientTempMaxC} °C) §7| Niebla: §f${biome.fogId}`,
          `§7Recursos: §f${resList}`,
          `§7Fragmentos: §b${fragList}`,
          `§7Fauna Bloque 4: §a${faunaList}`,
        ];
        if (biome.part1ReservedNote) {
          lines.push(`§8Nota Parte 1: ${biome.part1ReservedNote}`);
        }
        entity.sendMessage(lines.join("\n"));
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 2c. /pelagos:baseinfo (Parte 1A §4 — Telemetría de Grafo + FIFO) ───────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:baseinfo",
      description: "Inspecciona en tiempo real el grafo de integridad, mamparos, brechas y red FIFO de la base actual.",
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
        if (!entity.isValid) return;
        const match = ctx.baseGraph.getGraphForLocation(entity.dimension.id, entity.location, 24);
        if (!match) {
          entity.sendMessage(
            `§e[BASEINFO]§r No hay ningún módulo de base del grafo a menos de 24 bloques (Grafos totales: ${ctx.baseGraph.getAllGraphs().length} | Transmisores: ${ctx.powerGrid.getTransmitterCount()}).`
          );
          return;
        }

        const { graph, compartment } = match;
        const power = ctx.powerGrid.getBasePowerStats(graph.baseId);
        const gens = ctx.powerGrid.getGeneratorsForBase(graph.baseId);
        const fifoSummary =
          gens.length > 0
            ? gens
                .map(
                  (g, i) =>
                    `  ${i + 1}. ${g.kind} (t=${g.createdAtTick}): §e${Math.round(g.currentEnergy)}/${g.capacity} E§7 (${g.currentEpm.toFixed(1)} EPM)`
                )
                .join("\n")
            : "  §8Sin generadores conectados";

        const compSummary = graph.compartments
          .map(
            (c, i) =>
              `  Subgrafo #${i + 1}: ${c.pieceIds.length} pza(s) · ${c.isFlooded ? "§cINUNDADO" : "§aSECO"} §7(brechas: ${c.breachIds.length})`
          )
          .join("\n");

        const intColor = graph.integrity < 0 ? "§c" : graph.integrity < 3 ? "§e" : "§a";
        entity.sendMessage(
          [
            `§3══════ PELAGOS — BaseInfo (${graph.baseId}) ══════`,
            `§7Integridad: ${intColor}${graph.integrity.toFixed(2)} §7(base +10.0) | Factor prof.: §f${graph.maxDepthFactor.toFixed(3)}x §7| Piezas: §f${graph.pieceIds.length}`,
            `§7Compartimento actual: ${compartment.isFlooded ? "§cINUNDADO" : "§aSECO"} §7| Brechas totales: §c${graph.totalBreaches}`,
            "§fSubgrafos / Mamparos:",
            compSummary,
            `§7Red FIFO: §e${Math.round(power.stored)}/${Math.round(power.capacity)} E §7(${power.netEpm >= 0 ? "+" : ""}${power.netEpm.toFixed(1)} EPM) | Transmisores: §b${ctx.powerGrid.getTransmitterCount()} §7(enlaces: ${ctx.powerGrid.getActiveLinkEdges().length})`,
            "§fCola FIFO de Generadores:",
            fifoSummary,
          ].join("\n")
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 2d. /pelagos:leviathan [status|void_test|reset_fixed] (Parte 1B §3) ────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:leviathan",
      description: "Consulta conteo vivo/muerto de Leviatanes fijos (25/6/3), prueba el Void o reinicia el registro.",
      permissionLevel: CommandPermissionLevel.Admin,
      cheatsRequired: false,
      optionalParameters: [
        {
          name: LEVIATHAN_ACTION_ENUM,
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

      const action = typeof actionArg === "string" ? actionArg : "status";
      system.run(() => {
        if (!entity.isValid) return;

        if (action === "reset_fixed") {
          const s = ctx.leviathans.resetFixedRoster();
          entity.sendMessage(
            `§3[LEVIATHAN]§r Registro fijo reiniciado: Reapers §f${s.reaper.alive}/${s.reaper.total}§r · Ghosts §f${s.ghostTotal.alive}/${s.ghostTotal.total}§r (3A/3J) · Sea Dragons §f${s.seaDragon.alive}/${s.seaDragon.total}§r.`
          );
          return;
        }

        if (action === "void_test") {
          const res = ctx.leviathans.toggleVoidTestForPlayer(entity);
          if (res.active) {
            entity.sendMessage(
              "§4[VOID TEST]§r Simulación de §cCrater Edge (Void)§r ACTIVADA: 1er Ghost Adulto en §e3 s§r, refuerzos cada §e30–40 s§r (máx. §e3§r). Ejecuta §e/pelagos:leviathan void_test§r otra vez para salir y despawnearlos."
            );
          } else {
            entity.sendMessage(
              "§b[VOID TEST]§r Simulación de Void DESACTIVADA: bioma restaurado y Ghosts del Void retirados limpiamente."
            );
          }
          return;
        }

        const s = ctx.leviathans.getRosterSummary();
        const voidState = ctx.leviathans.getVoidStateForPlayer(entity.id);
        const totalVoid = ctx.leviathans.getActiveVoidGhostCount();
        entity.sendMessage(
          [
            "§3══════ PELAGOS — Registro Global de Leviatanes ══════",
            `§7Reaper Leviathan (5,000 HP, sin respawn): §f${s.reaper.alive}/${s.reaper.total} vivos §8(10 Crash, 8 Dunes, 7 Mountains)`,
            `§7Ghost Leviathan (8,000 HP, sin respawn): §f${s.ghostTotal.alive}/${s.ghostTotal.total} vivos §8(Adultos ${s.ghostAdult.alive}/${s.ghostAdult.total} · Juveniles ${s.ghostJuvenile.alive}/${s.ghostJuvenile.total})`,
            `§7Sea Dragon Leviathan (5,000 HP, inmune calor): §f${s.seaDragon.alive}/${s.seaDragon.total} vivos §8(2 ILZ, 1 ALZ)`,
            `§7Total fijos vivos: §e${s.totalAlive}/${s.totalFixed}`,
            `§7Void (Crater Edge): ${voidState.inVoid ? "§cACTIVO" : "§aInactivo"} §7| Ghosts del Void activos: §f${totalVoid}/3 §7| Próx. spawn: §e${voidState.nextSpawnCountdownSeconds.toFixed(1)}s`,
          ].join("\n")
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 3. /pelagos:lifepod (Despliega Cápsula Salvavidas 5 en superficie) ─────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:lifepod",
      description: "Despliega la Cápsula Salvavidas 5 (Fabricador, Botiquines, Radio y Taquilla).",
      permissionLevel: CommandPermissionLevel.Admin,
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
        if (!entity.isValid) return;
        const insidePos = ctx.lifepod.spawnLifepod5(
          entity.dimension,
          entity.location.x,
          entity.location.z
        );
        if (!insidePos) {
          entity.sendMessage(ctx.lifepod.hasLifepod()
            ? "§eLa cápsula 5 ya está desplegada. Consulta la baliza."
            : "§eBusca una superficie de agua libre de 5 × 5 en el mundo principal.");
          return;
        }
        try {
          entity.teleport(insidePos, { dimension: entity.dimension });
        } catch {
          // Ignorar
        }
        entity.sendMessage(
          "§a[CÁPSULA 5]§r Cápsula Salvavidas 5 desplegada: incluye Fabricador, Fabricador de Botiquines, Radio averiada y Taquilla con 2 Aguas Filtradas, 2 Bloques Nutritivos y 2 Bengalas."
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 4. /pelagos:mode ───────────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:mode",
      description: "Cambia o consulta el modo de juego de PELAGOS (survival, freedom, hardcore, creative).",
      permissionLevel: CommandPermissionLevel.Admin,
      cheatsRequired: false,
      optionalParameters: [
        {
          name: MODE_NAME_ENUM,
          type: CustomCommandParamType.Enum,
        },
      ],
    },
    (origin, modeArg?: unknown) => {
      const entity = origin.sourceEntity;
      if (!(entity instanceof Player)) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Este comando solo puede ejecutarlo un jugador.",
        };
      }

      system.run(() => {
        if (!entity.isValid) return;
        if (typeof modeArg !== "string") {
          entity.sendMessage(
            `§3[PELAGOS]§r Modo actual: §b${ctx.gameModes.getMode()}§r. Opciones: §esurvival§r | §efreedom§r | §ehardcore§r | §ecreative§r.`
          );
          return;
        }

        const nextMode = modeArg as PelagosGameMode;
        ctx.gameModes.setMode(nextMode);
        entity.sendMessage(`§3[PELAGOS]§r Modo de juego establecido en §b${nextMode}§r.`);
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 5. /pelagos:event ──────────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:event",
      description: "Dispara o ajusta eventos del mundo (Aurora, Sunbeam, Eclipse, Kharaa, QEP, escala Y).",
      permissionLevel: CommandPermissionLevel.Admin,
      cheatsRequired: false,
      mandatoryParameters: [
        {
          name: EVENT_ACTION_ENUM,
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

      const action = String(actionArg ?? "");
      system.run(() => {
        if (!entity.isValid) return;

        switch (action) {
          case "aurora_explode":
            ctx.worldEvents.triggerAuroraExplosionNow();
            break;
          case "aurora_seal":
            ctx.worldEvents.sealAllAuroraLeaks();
            break;
          case "sunbeam_start":
            ctx.worldEvents.startSunbeamCountdown();
            break;
          case "sunbeam_finish": {
            const outcome = ctx.worldEvents.resolveSunbeamNow();
            entity.sendMessage(`§b[SUNBEAM]§r Desenlace resuelto: §f${outcome}`);
            break;
          }
          case "eclipse": {
            const dur = ctx.solarCycle.triggerEclipse();
            entity.sendMessage(`§5[ECLIPSE]§r Eclipse activado por §f${dur}s§5.`);
            break;
          }
          case "kharaa_next": {
            const st = ctx.kharaa.advanceStageManual();
            entity.sendMessage(`§5[KHARAA]§r Etapa actual: §d${st}`);
            break;
          }
          case "kharaa_cure":
            ctx.kharaa.setStage("cured");
            break;
          case "qep_disable": {
            const ok = ctx.worldEvents.disableQep(false);
            if (!ok) {
              entity.sendMessage(
                "§c[QEP]§r Acceso denegado: primero debes curarte de Kharaa (Enzima 42 o /pelagos:event kharaa_cure)."
              );
            }
            break;
          }
          case "set_aurora_here":
            ctx.worldEvents.setAuroraCenter(entity.dimension.id, entity.location);
            entity.sendMessage("§3[AURORA]§r Epicentro de radiación fijado aquí (radio 940 m).");
            break;
          case "set_sunbeam_here":
            ctx.worldEvents.setSunbeamLandingSite(entity.location);
            entity.sendMessage("§b[SUNBEAM]§r Sitio de aterrizaje fijado aquí.");
            break;
          case "set_treecove_here":
            ctx.hazards.registerTreeCoveSafeZone(entity.dimension.id, entity.location, 48);
            entity.sendMessage("§a[TREE COVE]§r Zona segura de salmuera azul registrada aquí (radio 48 m).");
            break;
          case "depth_1":
            setDepthScale(1);
            entity.sendMessage("§3[PELAGOS]§r Escala de profundidad ajustada a §b1 m/bloque§r.");
            break;
          case "depth_5":
            setDepthScale(5);
            entity.sendMessage("§3[PELAGOS]§r Escala de profundidad ajustada a §b5 m/bloque§r.");
            break;
          default:
            entity.sendMessage(`§c[PELAGOS]§r Acción desconocida: ${action}`);
        }
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 6. /pelagos:blueprints ─────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:blueprints",
      description: "Muestra tu progreso de planos escaneados (N/M).",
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
        if (!entity.isValid) return;
        const lines = ctx.scanner.getBlueprintSummaryLines(entity);
        entity.sendMessage(["§3══════ PELAGOS — Planos Escaneados ══════", ...lines].join("\n"));
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 7. /pelagos:status ─────────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:status",
      description: "Muestra telemetría completa de supervivencia, PDA, energía y eventos.",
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
        if (!entity.isValid) return;

        const submersion = getPlayerSubmersionInfo(entity);
        const gear = getPlayerPelagosGear(entity);
        const o2 = ctx.oxygen.getPlayerState(entity);
        const vitals = ctx.vitals.getPlayerVitals(entity);
        const hydro = ctx.hydro.getPlayerState(entity.id);
        const targetSpeed = hydro?.targetSpeedMps ?? ctx.hydro.computeForPlayer(entity, submersion, gear);
        const hazard = ctx.hazards.getPlayerSnapshot(entity.id);
        const habitat = PelagosBridge.getPlayerHabitat(entity);
        const ev = ctx.worldEvents.getState();
        const solarPct = Math.round(ctx.solarCycle.getSolarIntensity() * 100);
        const powerStats = habitat
          ? PelagosBridge.getPowerGrid().getBasePowerStats(habitat.id)
          : undefined;

        const zoneLabel = habitat
          ? `§3⌂ ${habitat.kind} (${habitat.hasPower ? "§aCon energía" : "§cSin energía"}§3)`
          : submersion.zone
            ? `${submersion.zone.hudColor}${submersion.zone.displayName}`
            : "§aSuperficie / Aire";

        const lines = [
          "§3══════ PELAGOS — Telemetría Completa ══════",
          `§7Modo: §f${ctx.gameModes.getMode()} §7| Escala: §f${getDepthScale()} m/blq §7| Y=§f${submersion.currentY} §7(§b${Math.round(submersion.effectiveDepthMeters)} m§7)`,
          `§7Zona: ${zoneLabel} §7| Niebla: §f${ctx.depthFog.getActiveFogId(entity.id) ?? "vanilla"}`,
          `§7O2: §b${Math.ceil(o2.currentOxygenSeconds)}/${Math.round(o2.maxOxygenSeconds)}s §7| Respirador: §f${gear.hasRebreather ? "§aSí" : "§cNo"} §7| Stillsuit: §f${gear.hasStillsuit ? "§aSí" : "§7No"}`,
          `§7Vitales: §6Comida ${Math.round(vitals.food)}§7/100(200) | §bAgua ${Math.round(vitals.water)}§7/100 | Vel: §f${targetSpeed.toFixed(2)} m/s${ctx.vitals.isPlayerSeated(entity.id) ? " §a(Sentado)" : ""}`,
          `§7Radio: ${ctx.radio.isRepaired() ? "§aOK" : "§cAveriada"} §7(Pend: ${ctx.radio.getPendingCount()}) §7| Balizas: §b${ctx.beacons.getAllSignals().length} §7| Fijadas PDA: §e${ctx.pda.getPinnedRecipeIds(entity).length}/4`,
          `§7Ambiente: §f${Math.round(hazard?.temperatureC ?? 22)}°C §7| Rad=${hazard?.inRadiation ? "§cPELIGRO" : "§aOK"} §7| Solar §e${solarPct}%${ctx.solarCycle.isEclipseActive() ? " §5(ECLIPSE)" : ""}`,
          `§7Eventos: §7Kharaa §d${ctx.kharaa.getStage()} §7| Aurora §f${ev.auroraPhase} §7| QEP §f${ev.qepActive ? "§cActiva" : "§aOFF"} §7| Sunbeam §f${ev.sunbeamPhase}`,
        ];

        if (powerStats) {
          lines.push(
            `§7Red Eléctrica (${habitat!.id}): §e${Math.round(powerStats.stored)}/${Math.round(powerStats.capacity)} E §7(${powerStats.netEpm >= 0 ? "+" : ""}${Math.round(powerStats.netEpm)} EPM, ${powerStats.generatorCount} gen.)`
          );
        }

        entity.sendMessage(lines.join("\n"));
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 8. /pelagos:refill ─────────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:refill",
      description: "Recarga oxígeno, comida y agua al 100% al instante.",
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
        if (!entity.isValid) return;
        const o2 = ctx.oxygen.refillPlayer(entity);
        ctx.vitals.refillPlayer(entity);
        entity.sendMessage(
          `§3[PELAGOS]§r Recarga completa: O2 §b${Math.round(o2.maxOxygenSeconds)}s§r · Comida §6100§r · Agua §b100§r.`
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );
}
