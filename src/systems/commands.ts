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
  AIR_BLADDER_ITEM_ID,
  FINS_BASIC_ITEM_ID,
  FINS_SWIM_CHARGE_ITEM_ID,
  FINS_ULTRAGLIDE_ITEM_ID,
  FLARE_ITEM_ID,
  GRAV_TRAP_ITEM_ID,
  HABITAT_BUILDER_ITEM_ID,
  OXYGEN_TANK_HC_ITEM_ID,
  OXYGEN_TANK_LIGHT_ITEM_ID,
  OXYGEN_TANK_MK1_ITEM_ID,
  OXYGEN_TANK_UHC_ITEM_ID,
  PATHFINDER_ITEM_ID,
  RADIATION_GLOVES_ITEM_ID,
  RADIATION_HELMET_ITEM_ID,
  RADIATION_SUIT_ITEM_ID,
  REBREATHER_ITEM_ID,
  REINFORCED_DIVE_SUIT_ITEM_ID,
  REPAIR_TOOL_ITEM_ID,
  SCANNER_ITEM_ID,
  SEA_PROPULSOR_ITEM_ID,
} from "../config/gear.js";
import {
  CREATURE_EGG_ITEM_ID,
  ENZYME_42_ITEM_ID,
  ION_CUBE_ITEM_ID,
  KYANITE_ITEM_ID,
  MARINE_KNIFE_ITEM_ID,
  METAL_SALVAGE_ITEM_ID,
  PURPLE_TABLET_ITEM_ID,
  REACTOR_ROD_ITEM_ID,
  TITANIUM_ITEM_ID,
} from "../config/resources.js";
import { getDepthScale, setDepthScale } from "../config/zones.js";
import { PelagosBridge, type PelagosGameMode } from "../contracts/part1Bridge.js";
import { getPlayerPelagosGear, getPlayerSubmersionInfo } from "../core/playerContext.js";
import { ACU_CORE_BLOCK_ID } from "./acu.js";
import type { BaseBuilderSystem } from "./baseBuilder.js";
import type { DepthFogSystem } from "./depthFog.js";
import { ALIEN_ARCH_BLOCK_ID, NEPTUNE_PLATFORM_BLOCK_ID } from "./endgame.js";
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
import type { OxygenSystem } from "./oxygen.js";
import type { ScannerSystem } from "./scanner.js";
import type { SolarCycleSystem } from "./solarCycle.js";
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
  FLARE_ITEM_ID,
  MARINE_KNIFE_ITEM_ID,
  SEA_PROPULSOR_ITEM_ID,
  HABITAT_BUILDER_ITEM_ID,
  AIR_BLADDER_ITEM_ID,
  SCANNER_ITEM_ID,
  GRAV_TRAP_ITEM_ID,
  PATHFINDER_ITEM_ID,
  REPAIR_TOOL_ITEM_ID,
]);

export interface PelagosCommandContext {
  readonly oxygen: OxygenSystem;
  readonly depthFog: DepthFogSystem;
  readonly baseBuilder: BaseBuilderSystem;
  readonly gameModes: GameModeManager;
  readonly vitals: VitalsSystem;
  readonly hydro: HydrodynamicsSystem;
  readonly hazards: EnvironmentalHazardsSystem;
  readonly solarCycle: SolarCycleSystem;
  readonly kharaa: KharaaSystem;
  readonly worldEvents: WorldEventsSystem;
  readonly scanner: ScannerSystem;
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
 * Registra los comandos de prueba y administración de PELAGOS en fase `startup`:
 *  - `/pelagos:kit [equip|give|base|parte2|clear]`
 *  - `/pelagos:mode [survival|freedom|hardcore|creative]`
 *  - `/pelagos:event [aurora_explode|aurora_seal|sunbeam_start|sunbeam_finish|eclipse|kharaa_next|kharaa_cure|qep_disable|set_aurora_here|set_sunbeam_here|set_treecove_here|depth_1|depth_5]`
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
    "parte2",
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

  // ── 1. /pelagos:kit ────────────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:kit",
      description: "Entrega, equipa o retira los kits de prueba de PELAGOS (incluye Parte 2).",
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
          giveOrDropItem(entity, new ItemStack(REACTOR_ROD_ITEM_ID, 2));
          entity.sendMessage(
            "§3[PELAGOS]§r Pack de Base + Energía entregado: Constructor, Impulsor, materiales, Panel Solar, Planta Térmica, Biorreactor, Reactor Nuclear, Papelera de Residuos y Filtración de Agua."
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
          giveOrDropItem(entity, new ItemStack("pelagos:cooked_peeper", 2));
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
          entity.sendMessage(
            "§3[PELAGOS Parte 2]§r Kit completo de pruebas equipado (Respirador, Tanque UHC 225s, Traje Reforzado, Ultra Glide, Vejiga, Escáner, Trampa Gravitatoria, Pathfinder, Reparador, Traje Radiación 3pz, comida/agua, Enzima 42, ACU, Arcos, Neptuno, QEP y Teclado)."
          );
          return;
        }

        if (action === "give") {
          giveOrDropItem(entity, new ItemStack(OXYGEN_TANK_MK1_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FINS_BASIC_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(MARINE_KNIFE_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(SEA_PROPULSOR_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(HABITAT_BUILDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(SCANNER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(AIR_BLADDER_ITEM_ID, 1));
          giveOrDropItem(entity, new ItemStack(FLARE_ITEM_ID, 16));
          giveBaseMaterials(entity);
          entity.sendMessage(
            "§3[PELAGOS]§r Kit estándar añadido al inventario (equipo de buceo, Escáner, Vejiga, Impulsor, Constructor, Bengalas y materiales)."
          );
          return;
        }

        // Acción por defecto: "equip"
        equipSafely(entity, EquipmentSlot.Chest, OXYGEN_TANK_MK1_ITEM_ID);
        equipSafely(entity, EquipmentSlot.Feet, FINS_BASIC_ITEM_ID);
        giveOrDropItem(entity, new ItemStack(MARINE_KNIFE_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(SEA_PROPULSOR_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(HABITAT_BUILDER_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(SCANNER_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(AIR_BLADDER_ITEM_ID, 1));
        giveOrDropItem(entity, new ItemStack(FLARE_ITEM_ID, 16));
        giveBaseMaterials(entity);
        ctx.oxygen.refillPlayer(entity);

        entity.sendMessage(
          "§3[PELAGOS]§r Kit equipado: §bTanque estándar (75s)§r, §bAletas§r, §bCuchillo§r, §bEscáner§r, §bVejiga de Aire§r, §bImpulsor§r, §bConstructor§r y materiales. Usa §e/pelagos:kit parte2§r o §e/pelagos:kit base§r para pruebas avanzadas."
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 2. /pelagos:mode ───────────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:mode",
      description: "Cambia o consulta el modo de juego de PELAGOS (survival, freedom, hardcore, creative).",
      permissionLevel: CommandPermissionLevel.Any,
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
        entity.sendMessage(
          `§3[PELAGOS]§r Modo de juego establecido en §b${nextMode}§r.`
        );
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 3. /pelagos:event ──────────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:event",
      description: "Dispara o ajusta eventos del mundo (Aurora, Sunbeam, Eclipse, Kharaa, QEP, escala Y).",
      permissionLevel: CommandPermissionLevel.Any,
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
                "§c[QEP]§r Acceso denegado: primero debes curarte de Kharaa (usa Enzima 42 o /pelagos:event kharaa_cure)."
              );
            }
            break;
          }
          case "set_aurora_here":
            ctx.worldEvents.setAuroraCenter(entity.dimension.id, entity.location);
            entity.sendMessage(
              `§3[AURORA]§r Epicentro de radiación fijado en tu posición actual (radio 940 m).`
            );
            break;
          case "set_sunbeam_here":
            ctx.worldEvents.setSunbeamLandingSite(entity.location);
            entity.sendMessage("§b[SUNBEAM]§r Sitio de aterrizaje fijado en tu posición actual.");
            break;
          case "set_treecove_here":
            ctx.hazards.registerTreeCoveSafeZone(entity.dimension.id, entity.location, 48);
            entity.sendMessage("§a[TREE COVE]§r Zona segura de salmuera azul registrada aquí (radio 48 m).");
            break;
          case "depth_1":
            setDepthScale(1);
            entity.sendMessage("§3[PELAGOS]§r Escala de profundidad ajustada a §b1 m/bloque§r (1:1 real).");
            break;
          case "depth_5":
            setDepthScale(5);
            entity.sendMessage("§3[PELAGOS]§r Escala de profundidad ajustada a §b5 m/bloque§r (océanos vanilla Y=62..22 -> 0..200 m).");
            break;
          default:
            entity.sendMessage(`§c[PELAGOS]§r Acción desconocida: ${action}`);
        }
      });

      return { status: CustomCommandStatus.Success };
    }
  );

  // ── 4. /pelagos:blueprints ─────────────────────────────────────────────────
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

  // ── 5. /pelagos:status ─────────────────────────────────────────────────────
  customCommandRegistry.registerCommand(
    {
      name: "pelagos:status",
      description: "Muestra telemetría completa de supervivencia, hidrodinámica, energía y eventos.",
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
          `§7O2: §b${Math.ceil(o2.currentOxygenSeconds)}/${Math.round(o2.maxOxygenSeconds)}s §7| Respirador: §f${gear.hasRebreather ? "§aSí" : "§cNo"} §7| Vejiga: §f${o2.airBladderReady ? "§aLista" : "§eVacía"}`,
          `§7Vitales: §6Comida ${Math.round(vitals.food)}§7/100(200) | §bAgua ${Math.round(vitals.water)}§7/100 | Vel. Obj.: §f${targetSpeed.toFixed(2)} m/s`,
          `§7Equipo: §fTanque=${gear.equippedTank?.displayName ?? "Ninguno"} §7| Aletas=${gear.equippedFins?.displayName ?? "Ninguna"} §7| Rad=${gear.radiationPiecesEquipped}/3 §7| Reforzado=${gear.hasReinforcedDiveSuit ? "Sí" : "No"}`,
          `§7Ambiente: §f${Math.round(hazard?.temperatureC ?? 22)}°C §7| Rad=${hazard?.inRadiation ? "§cPELIGRO" : "§aOK"} §7| Salmuera=${hazard?.inAcidBrine ? "§aÁCIDA" : "§7No"}`,
          `§7Mundo: §eSolar ${solarPct}%${ctx.solarCycle.isEclipseActive() ? " §5(ECLIPSE)" : ""} §7| Kharaa: §d${ctx.kharaa.getStage()} §7| Aurora: §f${ev.auroraPhase} §7| QEP: §f${ev.qepActive ? "§cActiva" : "§aOFF"} §7| Sunbeam: §f${ev.sunbeamPhase}`,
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

  // ── 6. /pelagos:refill ─────────────────────────────────────────────────────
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
