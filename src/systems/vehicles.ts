import {
  type BlockCustomComponent,
  ButtonState,
  type Dimension,
  type Entity,
  EntityComponentTypes,
  EntityDamageCause,
  EquipmentSlot,
  InputButton,
  type ItemCustomComponent,
  ItemStack,
  Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { CREATURE_DECOY_ITEM_ID, REPAIR_TOOL_ITEM_ID } from "../config/gear.js";
import { LARGE_DEPOSIT_KYANITE_BLOCK_ID } from "../config/outcrop_config.js";
import {
  ION_POWER_CELL_ITEM_ID,
  KYANITE_ITEM_ID,
  POWER_CELL_ITEM_ID,
} from "../config/resources.js";
import {
  CYCLOPS_DOCKING_REPAIR_ID,
  CYCLOPS_DOCK_BLOCK_ID,
  CYCLOPS_ENGINE_BLOCK_ID,
  CYCLOPS_ENGINE_EFFICIENCY_ID,
  CYCLOPS_ENTITY_ID,
  CYCLOPS_FIRE_SUPPRESSION_ID,
  CYCLOPS_HATCH_BLOCK_ID,
  CYCLOPS_HELM_BLOCK_ID,
  CYCLOPS_PANEL_BLOCK_ID,
  CYCLOPS_SHIELD_GENERATOR_ID,
  CYCLOPS_SONAR_ID,
  CYCLOPS_THERMAL_REACTOR_ID,
  GAS_TORPEDO_ITEM_ID,
  MVB_ENTITY_ID,
  MVB_ITEM_ID,
  MVB_RECIPES,
  POWER_CELL_ENERGY,
  PRAWN_CLAW_DAMAGE,
  PRAWN_ENTITY_ID,
  PRAWN_GRAPPLE_MAX_RANGE_M,
  PRAWN_JUMP_JET_UPGRADE_ID,
  PRAWN_THERMAL_REACTOR_ID,
  PRAWN_TORPEDO_MAX_PER_ARM,
  SEAMOTH_ENTITY_ID,
  SEAMOTH_PERIMETER_DEFENSE_ID,
  SEAMOTH_SOLAR_CHARGER_ID,
  SEAMOTH_SONAR_ID,
  SEAMOTH_TORPEDO_MAX,
  SEAMOTH_TORPEDO_SYSTEM_ID,
  VEHICLE_BASE_STATS,
  VEHICLE_CONTROL_ITEM_ID,
  VEHICLE_STORAGE_MODULE_ID,
  VEHICLE_UPGRADES,
  VEHICLE_UPGRADE_BY_ID,
  VORTEX_TORPEDO_ITEM_ID,
  applyCyclopsHullDamage,
  computeCrushDamagePerSecond,
  computeCyclopsCameraWorldTransform,
  computeCyclopsEnergyRatePerSecond,
  computeCyclopsNoiseRadius,
  computeHullCollisionDamage,
  computeVehicleCrushDepthMeters,
  computeVehicleMaxEnergy,
  getCyclopsInteriorOrigin,
  itemIdToPrawnArm,
  prawnArmToItemId,
  type CyclopsCameraMode,
  type CyclopsSpeedMode,
  type PowerCellKind,
  type PrawnArmType,
} from "../config/vehicles.js";
import { SEA_LEVEL_Y, getEffectiveDepthMeters } from "../config/zones.js";
import {
  PelagosBridge,
  type HabitatSafeContext,
  type LeviathanGrabRequest,
  type VehicleContext,
  type VehicleDamageKind,
  type VehicleKind,
} from "../contracts/part1Bridge.js";
import { clamp, distance3D, normalizeVector3, subnauticaHpToEntityHp } from "../core/mathUtils.js";
import { isSurvivalLikeGameMode, isWaterLikeBlock, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import { rollLargeDepositKyanite } from "../core/shuffle_bag.js";
import { ITEM_ENERGY_PROP } from "./furniture.js";
import type { GameModeManager } from "./gameModes.js";
import { canPropulsionCannonGrab } from "./physicsTools.js";
import type { SupportToolsSystem } from "./supportTools.js";

// ── Custom Component IDs (Parte 1C) ───────────────────────────────────────────
export const MVB_DEPLOY_COMPONENT_ID = "pelagos:mvb_deploy_behavior";
export const VEHICLE_CONTROL_COMPONENT_ID = "pelagos:vehicle_control_behavior";
export const VEHICLE_UPGRADE_CONSOLE_COMPONENT_ID = "pelagos:vehicle_upgrade_console_behavior";
export const CYCLOPS_HELM_COMPONENT_ID = "pelagos:cyclops_helm_behavior";
export const CYCLOPS_PANEL_COMPONENT_ID = "pelagos:cyclops_panel_behavior";
export const CYCLOPS_ENGINE_COMPONENT_ID = "pelagos:cyclops_engine_behavior";
export const CYCLOPS_DOCK_COMPONENT_ID = "pelagos:cyclops_dock_behavior";
export const CYCLOPS_HATCH_COMPONENT_ID = "pelagos:cyclops_hatch_behavior";

const VEHICLES_SHARD_PREFIX = "pelagos:vehicles_v1";
const MVB_SHARD_PREFIX = "pelagos:mvb_units_v1";

export interface VehicleStorageStack {
  readonly itemId: string;
  amount: number;
}

export interface PersistedVehicleRecord {
  readonly id: string;
  readonly kind: VehicleKind;
  name: string;
  dimensionId: string;
  location: Vector3;
  yawDeg: number;
  entityId?: string;
  hp: number;
  overshield: number; // Cyclops: 1200 regen overshield; Seamoth/PRAWN: 0
  hullLeaks: number; // Cyclops external leaks repairable with repair_tool
  energy: number;
  powerCells: PowerCellKind[];
  upgrades: string[];
  storage: VehicleStorageStack[];
  lightsOn: boolean;
  empDisabledUntilTick: number;
  lastDamagedTick: number;
  // Docking state
  dockedMoonpoolId?: string;
  dockedCyclopsId?: string;
  // P.R.A.W.N. specific
  armLeft: PrawnArmType;
  armRight: PrawnArmType;
  activeArmSide: "left" | "right";
  jumpJetFuel: number; // 0..100
  // Torpedoes (Seamoth or P.R.A.W.N.)
  vortexTorpedoes: number;
  gasTorpedoes: number;
  // Cyclops specific
  cyclopsSlotIndex?: number;
  cyclopsInteriorBuilt?: boolean;
  speedMode: CyclopsSpeedMode;
  silentRunning: boolean;
  shieldActive: boolean;
  cameraMode: CyclopsCameraMode;
  engineHeat: number; // 0..100
  engineFires: number;
  decoyTubeCount: number;
  dockedVehicleId?: string;
}

interface MvbRecord {
  readonly id: string;
  readonly dimensionId: string;
  location: Vector3;
  entityId?: string;
  risingToSurface: boolean;
}

interface CyclopsHelmSession {
  readonly cyclopsId: string;
  readonly playerId: string;
}

interface ActiveReaperGrab {
  readonly vehicleId: string;
  readonly req: LeviathanGrabRequest;
  expiresAtTick: number;
}

interface ActiveTorpedoGasCloud {
  readonly dimensionId: string;
  readonly center: Vector3;
  remainingSeconds: number;
}

interface ActivePrawnPropulsionHold {
  readonly vehicleId: string;
  readonly entityId: string;
  readonly dimensionId: string;
}

function countInInventory(player: Player, itemId: string): number {
  const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
  if (!inv) return 0;
  let total = 0;
  for (let i = 0; i < inv.size; i++) {
    const s = inv.getItem(i);
    if (s?.typeId === itemId) total += s.amount;
  }
  return total;
}

function consumeFromInventory(player: Player, itemId: string, amount: number): void {
  const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
  if (!inv) return;
  let rem = amount;
  for (let i = 0; i < inv.size && rem > 0; i++) {
    const s = inv.getItem(i);
    if (!s || s.typeId !== itemId) continue;
    if (s.amount <= rem) {
      rem -= s.amount;
      inv.setItem(i, undefined);
    } else {
      s.amount -= rem;
      rem = 0;
      inv.setItem(i, s);
    }
  }
}

function giveItemToPlayer(player: Player, itemId: string, amount: number): void {
  const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
  const stack = new ItemStack(itemId, amount);
  const left = inv ? inv.addItem(stack) : stack;
  if (left) {
    try {
      player.dimension.spawnItem(left, player.location);
    } catch {
      // Ignorar
    }
  }
}

/**
 * ============================================================================
 * SISTEMA COMPLETO DE VEHÍCULOS — PELAGOS PARTE 1C
 * ============================================================================
 * Módulos integrados:
 *  1. Bahía de Vehículos Móvil (`pelagos:mobile_vehicle_bay`) + Consola de Mejoras (`pelagos:vehicle_upgrade_console`)
 *  2. Seamoth (`pelagos:seamoth`): 6DOF, 200 HP, 1 Power Cell, 200/300/500/900 m, 4 mejoras, Moonpool/Cyclops dock
 *  3. Traje P.R.A.W.N. (`pelagos:prawn_suit` + 4 brazos): 600 HP, 2 Power Cells, 900/1300/1700 m, Jump Jet,
 *     inmune a calor/salmuera, 4 mejoras + 2 sockets de brazo (Garra/Taladro/Gancho/Propulsión/Torpedo)
 *  4. Submarino Cyclops (`pelagos:cyclops`): 1500 HP (1200 overshield + 300 hull), 6 Power Cells, 500/900/1300/1700 m,
 *     interior instanciado seguro (Y=280), 3 cámaras externas (Torre/Quilla/Hélice), ruido, Silent Running,
 *     Escudo (bloquea Leviatanes + despega Lava Larvas), Sonar, Extinción, Tubo Señuelos y Bahía de Acople.
 */
export class VehiclesSystem {
  private readonly vehicles = new Map<string, PersistedVehicleRecord>();
  private readonly entityIdToVehicleId = new Map<string, string>();
  private readonly mvbs = new Map<string, MvbRecord>();
  private readonly mvbEntityToId = new Map<string, string>();

  private readonly cyclopsHelmSessions = new Map<string, CyclopsHelmSession>(); // playerId -> session
  private readonly playerInsideCyclopsId = new Map<string, string>(); // playerId -> cyclopsId
  private readonly activeReaperGrabs = new Map<string, ActiveReaperGrab>(); // playerId -> grab
  private readonly prawnPropulsionHolds = new Map<string, ActivePrawnPropulsionHold>(); // playerId -> hold
  private readonly torpedoGasClouds: ActiveTorpedoGasCloud[] = [];
  private readonly perimeterDefenseActiveUntil = new Map<string, number>(); // vehicleId -> tick
  private readonly interactDebounce = new Map<string, number>();
  private readonly dockCooldownUntil = new Map<string, number>(); // vehicleId -> tick
  private readonly buildingMvbIds = new Set<string>();

  private fastHandle: number | undefined;
  private slowHandle: number | undefined;
  private persistCounter = 0;
  private loaded = false;

  constructor(
    private readonly gameModes: GameModeManager,
    private readonly supportTools: SupportToolsSystem
  ) {}

  // ── Registro en fase `startup` ──────────────────────────────────────────────

  public registerComponents(startupEvent: StartupEvent): void {
    const mvbComp: ItemCustomComponent = {
      onUse: (event) => {
        this.deployMobileVehicleBay(event.source);
      },
    };

    const ctrlComp: ItemCustomComponent = {
      onUse: (event) => {
        this.handleCockpitTrigger(event.source);
      },
    };

    const vucComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        void this.openUpgradeConsoleUi(event.player, event.block.dimension.id, event.block.location);
      },
    };

    const helmComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const cyc = this.findCyclopsByInteriorLocation(event.block.dimension.id, event.block.location);
        if (!cyc) return;
        if (event.player.isSneaking) {
          void this.openCyclopsBridgePanelUi(event.player, cyc);
        } else {
          this.enterCyclopsHelm(event.player, cyc);
        }
      },
    };

    const panelComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const cyc = this.findCyclopsByInteriorLocation(event.block.dimension.id, event.block.location);
        if (cyc) void this.openCyclopsBridgePanelUi(event.player, cyc);
      },
    };

    const engineComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const cyc = this.findCyclopsByInteriorLocation(event.block.dimension.id, event.block.location);
        if (cyc) void this.openCyclopsEngineUi(event.player, cyc);
      },
    };

    const dockComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const cyc = this.findCyclopsByInteriorLocation(event.block.dimension.id, event.block.location);
        if (cyc) void this.openCyclopsDockUi(event.player, cyc);
      },
    };

    const hatchComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const cyc = this.findCyclopsByInteriorLocation(event.block.dimension.id, event.block.location);
        if (cyc) this.exitCyclopsInterior(event.player, cyc);
      },
    };

    startupEvent.itemComponentRegistry.registerCustomComponent(MVB_DEPLOY_COMPONENT_ID, mvbComp);
    startupEvent.itemComponentRegistry.registerCustomComponent(VEHICLE_CONTROL_COMPONENT_ID, ctrlComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(VEHICLE_UPGRADE_CONSOLE_COMPONENT_ID, vucComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(CYCLOPS_HELM_COMPONENT_ID, helmComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(CYCLOPS_PANEL_COMPONENT_ID, panelComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(CYCLOPS_ENGINE_COMPONENT_ID, engineComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(CYCLOPS_DOCK_COMPONENT_ID, dockComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(CYCLOPS_HATCH_COMPONENT_ID, hatchComp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    // 1. Registrar proveedor de vehículos en PelagosBridge (O2, inmunidades calor/salmuera/radiación, Checkpoint)
    PelagosBridge.registerVehicleProvider({
      getPlayerVehicle: (player) => this.resolvePlayerVehicleContext(player),
    });

    // 2. Registrar interior del Cyclops como Hábitat válido (`kind: "cyclops"`) en PelagosBridge
    PelagosBridge.registerHabitatProvider(
      {
        getPlayerHabitat: (player) => this.resolvePlayerCyclopsHabitat(player),
        findHabitatAtLocation: (dimId, loc) => {
          const cyc = this.findCyclopsByInteriorLocation(dimId, loc);
          return cyc ? this.toCyclopsHabitatContext(cyc) : undefined;
        },
        getHabitatById: (id) => {
          const cyc = this.vehicles.get(id);
          return cyc?.kind === "cyclops" ? this.toCyclopsHabitatContext(cyc) : undefined;
        },
      },
      true
    );

    // 3. Registrar adaptador completo de combate, ruido, escudo, expulsión Warper, agarre Reaper y Lava Larva
    PelagosBridge.setVehicleCombatAdapter({
      getPlayerNoiseRadius: (player) => this.computePlayerNoiseRadius(player),
      applyVehicleDamage: (player, amount, kind) => this.handleBridgeVehicleDamage(player, amount, kind),
      startLeviathanGrab: (player, req) => this.handleBridgeLeviathanGrab(player, req),
      ejectPlayerFromVehicle: (player, allowCyclops) => this.handleBridgeEjectPlayer(player, allowCyclops),
      isVehicleShieldActive: (player) => this.isPlayerVehicleShieldActive(player),
      drainVehicleEnergy: (vehicleEntityId, amount) => this.handleBridgeDrainEnergy(vehicleEntityId, amount),
    });

    // 4. Registrar faros activos de vehículos en PelagosBridge (atraen Crabsquid y Boneshark)
    PelagosBridge.registerLightSourceProvider(() => {
      const out = [];
      for (const v of this.vehicles.values()) {
        if (!v.lightsOn || v.energy <= 0 || v.dockedCyclopsId) continue;
        if (v.empDisabledUntilTick > system.currentTick) continue;
        out.push({
          id: `vehicle_light:${v.id}`,
          dimensionId: v.dimensionId,
          location: v.location,
          radius: v.kind === "cyclops" ? 30 : 22,
        });
      }
      return out;
    });

    // 5. Registrar Extintor para apagar incendios dentro de la sala de motores del Cyclops
    PelagosBridge.registerFireExtinguishListener((dimId, center, radius) => {
      let extinguished = 0;
      for (const v of this.vehicles.values()) {
        if (v.kind !== "cyclops" || v.engineFires <= 0 || v.cyclopsSlotIndex === undefined) continue;
        if (dimId !== "minecraft:overworld") continue;
        const origin = getCyclopsInteriorOrigin(v.cyclopsSlotIndex);
        const engineCenter: Vector3 = { x: origin.x + 3.5, y: origin.y + 1.5, z: origin.z + 15.5 };
        if (distance3D(center, engineCenter) <= Math.max(radius, 8)) {
          extinguished += v.engineFires;
          v.engineFires = 0;
          v.engineHeat = Math.max(0, v.engineHeat - 40);
          this.saveAll();
        }
      }
      return extinguished;
    });

    // 6. Registrar pulso EMP de Crabsquid (desactiva vehículos en radio durante durationTicks)
    PelagosBridge.registerEmpListener((dimId, center, radius, durationTicks) => {
      const nowTick = system.currentTick;
      let affected = 0;
      for (const v of this.vehicles.values()) {
        if (v.dimensionId !== dimId || v.dockedCyclopsId) continue;
        if (distance3D(v.location, center) <= radius) {
          v.empDisabledUntilTick = Math.max(v.empDisabledUntilTick, nowTick + durationTicks);
          v.shieldActive = false;
          affected++;
        }
      }
      return affected;
    });

    // 7. Interacción con entidades (MVB, Cyclops hatch, Seamoth/PRAWN crouch panel o Repair Tool)
    world.afterEvents.playerInteractWithEntity.subscribe((event) => {
      const { player, target } = event;
      if (!player.isValid || !target.isValid) return;

      const now = system.currentTick;
      if (now - (this.interactDebounce.get(player.id) ?? -50) < 6) return;
      this.interactDebounce.set(player.id, now);

      if (target.typeId === MVB_ENTITY_ID) {
        const mvb = this.getOrAdoptMvb(target);
        void this.openMvbUi(player, mvb, target);
        return;
      }

      if (
        target.typeId === SEAMOTH_ENTITY_ID ||
        target.typeId === PRAWN_ENTITY_ID ||
        target.typeId === CYCLOPS_ENTITY_ID
      ) {
        const veh = this.getOrAdoptVehicle(target);
        const held = player
          .getComponent(EntityComponentTypes.Equippable)
          ?.getEquipment(EquipmentSlot.Mainhand);

        // Reparar casco externo con Herramienta Reparadora
        if (held?.typeId === REPAIR_TOOL_ITEM_ID) {
          this.repairVehicleExternal(player, veh, target);
          return;
        }

        // Cyclops: entrar al interior instanciado (o panel rápido si agachado)
        if (veh.kind === "cyclops") {
          if (player.isSneaking) {
            void this.openVehicleMaintenanceUi(player, veh);
          } else {
            this.enterCyclopsInterior(player, veh);
          }
          return;
        }

        // Seamoth / P.R.A.W.N.: agachado abre panel trasero (células, mejoras, almacenamiento, brazos)
        if (player.isSneaking) {
          void this.openVehicleMaintenanceUi(player, veh);
        }
      }
    });

    // 8. Golpe cuerpo a cuerpo montado en P.R.A.W.N. -> Garra (50 daño) o Taladro continuo
    world.afterEvents.entityHitEntity.subscribe((event) => {
      const attacker = event.damagingEntity;
      if (!(attacker instanceof Player) || !attacker.isValid) return;
      const veh = this.getRiddenVehicle(attacker);
      if (!veh || veh.kind !== "prawn") return;
      const target = event.hitEntity;
      if (!target.isValid || target.id === veh.entityId) return;

      const arm = veh.activeArmSide === "left" ? veh.armLeft : veh.armRight;
      if (arm === "drill") {
        this.applySubnauticaEntityDamage(target, 28, attacker);
        try {
          target.dimension.spawnParticle("minecraft:basic_crit_particle", target.location);
          attacker.playSound("dig.stone", { volume: 0.7, pitch: 1.5 });
        } catch {
          // Ignorar
        }
      } else {
        this.applySubnauticaEntityDamage(target, PRAWN_CLAW_DAMAGE, attacker);
        try {
          attacker.playSound("mob.irongolem.throw", { volume: 0.7, pitch: 0.85 });
        } catch {
          // Ignorar
        }
      }
    });

    // 9. Limpieza al salir del juego o morir
    world.afterEvents.entityDie.subscribe((event) => {
      if (event.deadEntity instanceof Player) {
        this.removePlayerById(event.deadEntity.id);
      }
    });

    // Bucle rápido (10 Hz = cada 2 ticks): conducción 6DOF Seamoth, P.R.A.W.N. walk/JumpJet, Cyclops timón & cámaras, MVB ascenso
    this.fastHandle = system.runInterval(() => {
      this.tickFast(0.1);
    }, 2);

    // Bucle lento (1 Hz = cada 20 ticks): crush depth, energía, Solar/Thermal, auto-dock Moonpool/Cyclops, incendios, gases
    this.slowHandle = system.runInterval(() => {
      this.tickSlow(1.0);
    }, 20);
  }

  public dispose(): void {
    if (this.fastHandle !== undefined) system.clearRun(this.fastHandle);
    if (this.slowHandle !== undefined) system.clearRun(this.slowHandle);
    this.fastHandle = undefined;
    this.slowHandle = undefined;
    for (const playerId of [...this.cyclopsHelmSessions.keys()]) {
      const p = world.getEntity(playerId);
      if (p instanceof Player && p.isValid) this.exitCyclopsHelm(p);
    }
    this.saveAll();
  }

  public removePlayerById(playerId: string): void {
    const p = world.getEntity(playerId);
    if (p instanceof Player && p.isValid && this.cyclopsHelmSessions.has(playerId)) {
      this.exitCyclopsHelm(p);
    }
    this.cyclopsHelmSessions.delete(playerId);
    this.playerInsideCyclopsId.delete(playerId);
    this.activeReaperGrabs.delete(playerId);
    this.prawnPropulsionHolds.delete(playerId);
  }

  /**
   * Sufijo HUD compacto añadido junto a `O2:<10 glifos>` sin alterar nunca el protocolo HUD.
   */
  public getHudVehicleSnippet(player: Player): string {
    const helmSession = this.cyclopsHelmSessions.get(player.id);
    if (helmSession) {
      const cyc = this.vehicles.get(helmSession.cyclopsId);
      if (cyc) return this.formatVehicleHudBadge(cyc, true);
    }
    const ridden = this.getRiddenVehicle(player);
    if (ridden) return this.formatVehicleHudBadge(ridden, false);

    const insideId = this.playerInsideCyclopsId.get(player.id);
    if (insideId) {
      const cyc = this.vehicles.get(insideId);
      if (cyc) return this.formatVehicleHudBadge(cyc, false);
    }
    return "";
  }

  private formatVehicleHudBadge(v: PersistedVehicleRecord, atHelm: boolean): string {
    const maxE = computeVehicleMaxEnergy(v.kind, v.powerCells);
    const ePct = Math.round((v.energy / Math.max(1, maxE)) * 100);
    const maxDepth = computeVehicleCrushDepthMeters(v.kind, v.upgrades);
    const depthM = Math.round(getEffectiveDepthMeters(v.location.y));
    const depthCol = depthM > maxDepth ? "§c§l" : "§b";
    const empTag = v.empDisabledUntilTick > system.currentTick ? " §9[EMP]" : "";

    if (v.kind === "seamoth") {
      const hpPct = Math.round((v.hp / VEHICLE_BASE_STATS.seamoth.maxHp) * 100);
      const lightIcon = v.lightsOn ? "§e☀" : "§8☀";
      return ` §7| §fSeamoth §a${hpPct}%HP §e${ePct}%E ${depthCol}${depthM}/${maxDepth}m ${lightIcon}${empTag}`;
    }

    if (v.kind === "prawn") {
      const hpPct = Math.round((v.hp / VEHICLE_BASE_STATS.prawn.maxHp) * 100);
      const jetPct = Math.round(v.jumpJetFuel);
      const activeArm = v.activeArmSide === "left" ? v.armLeft : v.armRight;
      return ` §7| §fP.R.A.W.N. §a${hpPct}%HP §e${ePct}%E ${depthCol}${depthM}/${maxDepth}m §bJet:${jetPct}% §7[${activeArm}]${empTag}`;
    }

    // Cyclops
    const totalHp = Math.round(v.overshield + v.hp);
    const spdLbl = v.speedMode.toUpperCase();
    const silentTag = v.silentRunning ? " §9[SIL]" : "";
    const shieldTag = v.shieldActive ? " §b[ESC]" : "";
    const fireTag = v.engineFires > 0 ? ` §c🔥${v.engineFires}` : "";
    const camTag = atHelm ? ` §7[${v.cameraMode}]` : "";
    return ` §7| §fCyclops §a${totalHp}/1500HP §e${ePct}%E ${depthCol}${depthM}/${maxDepth}m §6${spdLbl}${silentTag}${shieldTag}${fireTag}${camTag}${empTag}`;
  }

  // ── MÓDULO 1: BAHÍA DE VEHÍCULOS MÓVIL (MVB) ────────────────────────────────

  private deployMobileVehicleBay(player: Player): void {
    const dir = player.getViewDirection();
    const spawnLoc: Vector3 = {
      x: player.location.x + dir.x * 2.5,
      y: player.location.y + 0.5,
      z: player.location.z + dir.z * 2.5,
    };

    try {
      const ent = player.dimension.spawnEntity(MVB_ENTITY_ID, spawnLoc);
      const id = `mvb_${system.currentTick}_${Math.floor(Math.random() * 9999)}`;
      const rec: MvbRecord = {
        id,
        dimensionId: player.dimension.id,
        location: { ...spawnLoc },
        entityId: ent.id,
        risingToSurface: spawnLoc.y < SEA_LEVEL_Y,
      };
      this.mvbs.set(id, rec);
      this.mvbEntityToId.set(ent.id, id);
      this.saveAll();

      if (isSurvivalLikeGameMode(player) && !this.gameModes.isCreative(player)) {
        consumeFromInventory(player, MVB_ITEM_ID, 1);
      }
      player.playSound("random.splash", { volume: 0.7, pitch: 1.0 });
      player.sendMessage(
        rec.risingToSurface
          ? "§b[MVB]§r Bahía de Vehículos Móvil desplegada — ascendiendo a la superficie..."
          : "§b[MVB]§r Bahía de Vehículos Móvil lista en superficie. Interactúa con ella para construir vehículos."
      );
    } catch {
      player.sendMessage("§c[MVB]§r No se pudo desplegar aquí (busca agua despejada).");
    }
  }

  private getOrAdoptMvb(ent: Entity): MvbRecord {
    const existingId = this.mvbEntityToId.get(ent.id);
    if (existingId && this.mvbs.has(existingId)) {
      const rec = this.mvbs.get(existingId)!;
      rec.location = { ...ent.location };
      return rec;
    }
    const id = `mvb_${ent.id}`;
    const rec: MvbRecord = {
      id,
      dimensionId: ent.dimension.id,
      location: { ...ent.location },
      entityId: ent.id,
      risingToSurface: ent.location.y < SEA_LEVEL_Y,
    };
    this.mvbs.set(id, rec);
    this.mvbEntityToId.set(ent.id, id);
    this.saveAll();
    return rec;
  }

  private async openMvbUi(player: Player, mvb: MvbRecord, mvbEnt: Entity): Promise<void> {
    if (this.buildingMvbIds.has(mvb.id)) {
      player.sendMessage("§e[MVB]§r Construcción de vehículo en curso...");
      return;
    }

    const isCreative = this.gameModes.isCreative(player);
    const api = PelagosBridge.getPart2Api();

    const form = new ActionFormData()
      .title("Bahía de Vehículos Móvil (MVB)")
      .body("Selecciona el vehículo o plataforma a fabricar en agua despejada:");

    for (const r of MVB_RECIPES) {
      const unlocked = isCreative || (api?.isBlueprintUnlocked(player, r.blueprintId) ?? true);
      const lockBadge = unlocked ? "§a✔" : "§c🔒";
      const costStr = r.ingredients.map((i) => `${i.count}× ${i.label}`).join(", ");
      form.button(`${lockBadge} ${r.displayName}\n§7${costStr}`);
    }
    form.button("Recoger Bahía de Vehículos Móvil");
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    // Otro piloto puede haber usado la misma bahía mientras se mostraba el formulario.
    if (!mvbEnt.isValid || this.mvbs.get(mvb.id) !== mvb || this.buildingMvbIds.has(mvb.id) ||
        player.dimension.id !== mvb.dimensionId || mvb.risingToSurface) {
      player.sendMessage("§e[MVB]§r Espera a que la bahía esté libre en la superficie.");
      return;
    }
    if (resp.selection === MVB_RECIPES.length) {
      // Recoger MVB
      try {
        mvbEnt.remove();
      } catch {
        return;
      }
      this.mvbs.delete(mvb.id);
      if (mvb.entityId) this.mvbEntityToId.delete(mvb.entityId);
      giveItemToPlayer(player, MVB_ITEM_ID, 1);
      this.saveAll();
      player.sendMessage("§a[MVB]§r Bahía de Vehículos Móvil guardada en tu inventario.");
      return;
    }

    const recipe = MVB_RECIPES[resp.selection];
    if (!recipe) return;

    const unlocked = isCreative || (api?.isBlueprintUnlocked(player, recipe.blueprintId) ?? true);
    if (!unlocked) {
      player.sendMessage(
        `§c[MVB]§r Plano bloqueado: escanea fragmentos de §f${recipe.displayName}§c con tu Escáner primero.`
      );
      return;
    }

    if (!isCreative) {
      for (const ing of recipe.ingredients) {
        const have = countInInventory(player, ing.itemId);
        if (have < ing.count) {
          player.sendMessage(
            `§c[MVB]§r Faltan materiales para ${recipe.displayName}: necesitas ${ing.count}× ${ing.label} (tienes ${have}).`
          );
          return;
        }
      }
    }

    // Secuencia de construcción con drones/partículas de 3 segundos (6 pulsos x 10 ticks)
    this.buildingMvbIds.add(mvb.id);
    const dim = player.dimension;
    const dir = player.getViewDirection();
    const horizontal = Math.hypot(dir.x, dir.z);
    const spawnDist = recipe.id === "cyclops" ? 14 : 6;
    const targetLoc: Vector3 = {
      x: Math.floor(mvb.location.x + (horizontal > 0.001 ? dir.x / horizontal : 0) * spawnDist) + 0.5,
      y: SEA_LEVEL_Y - (recipe.id === "cyclops" ? 3 : 1),
      z: Math.floor(mvb.location.z + (horizontal > 0.001 ? dir.z / horizontal : 1) * spawnDist) + 0.5,
    };

    player.sendMessage(`§b[MVB]§r Iniciando ensamblaje de §f${recipe.displayName}§b (3 s)...`);
    let step = 0;
    const buildTimer = system.runInterval(() => {
      step++;
      try {
        for (let i = 0; i < 10; i++) {
          const angle = (i / 10) * Math.PI * 2 + step * 0.4;
          const r = recipe.id === "cyclops" ? 5.5 : 2.2;
          dim.spawnParticle("minecraft:endrod", {
            x: targetLoc.x + Math.cos(angle) * r,
            y: targetLoc.y + 1.5 + (step % 3) * 0.6,
            z: targetLoc.z + Math.sin(angle) * r,
          });
        }
        dim.playSound("beacon.power", targetLoc, { volume: 0.6, pitch: 0.85 + step * 0.08 });
      } catch {
        // Ignorar
      }

      if (step >= 6) {
        system.clearRun(buildTimer);
        this.buildingMvbIds.delete(mvb.id);
        if (player.isValid && mvbEnt.isValid && this.mvbs.get(mvb.id) === mvb &&
            player.dimension.id === dim.id && this.gameModes.isCreative(player) === isCreative) {
          this.finishMvbSpawn(dim, targetLoc, recipe, player, isCreative);
        }
      }
    }, 10);
  }

  private finishMvbSpawn(
    dim: Dimension,
    targetLoc: Vector3,
    recipe: (typeof MVB_RECIPES)[number],
    player: Player,
    creative: boolean
  ): void {
    // Cobrar solo después de generar el destino. La animación dura 60 ticks y el
    // inventario, la plataforma o el terreno pueden haber cambiado mientras tanto.
    if (!creative && recipe.ingredients.some(i => countInInventory(player, i.itemId) < i.count)) {
      player.sendMessage("§e[MVB]§r Materiales insuficientes al terminar el ensamblaje.");
      return;
    }
    const platform = recipe.spawnType === "block";
    const loc = platform
      ? { x: Math.floor(targetLoc.x), y: SEA_LEVEL_Y, z: Math.floor(targetLoc.z) }
      : targetLoc;
    const isWater = (id?: string) => id === "minecraft:water" || id === "minecraft:flowing_water";
    const anchor = tryGetBlock(dim, loc);
    if (!anchor || !isWater(anchor.typeId)) {
      player.sendMessage("§e[MVB]§r El punto de lanzamiento debe estar en agua despejada.");
      return;
    }
    if (!platform) {
      const radius = recipe.id === "cyclops" ? 3 : 1;
      const height = recipe.id === "cyclops" ? 6 : recipe.id === "prawn_suit" ? 3 : 2;
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dz = -radius; dz <= radius; dz++) {
          for (let dy = 0; dy < height; dy++) {
            const pos = { x: loc.x + dx, y: loc.y + dy, z: loc.z + dz };
            const cell = tryGetBlock(dim, pos);
            if (!cell || (!isWater(cell.typeId) && !(pos.y > SEA_LEVEL_Y && cell.isAir))) {
              player.sendMessage("§e[MVB]§r Falta espacio libre para el vehículo. Busca aguas abiertas.");
              return;
            }
          }
        }
      }
    }
    let msg: string;
    try {
      if (platform) {
        anchor.setType(recipe.targetId);
        msg = "§a[MVB]§r ¡Plataforma de Lanzamiento Neptuno desplegada en la superficie!";
      } else {
        const ent = dim.spawnEntity(recipe.targetId, loc);
        const kind = recipe.id === "seamoth" ? "seamoth" : recipe.id === "prawn_suit" ? "prawn" : "cyclops";
        const veh = this.createVehicleRecord(kind, dim.id, loc, ent.id);
        msg = "§a[MVB]§r ¡" + veh.name + " ensamblado! Usa el Control de Cabina para activar módulos y brazos.";
      }
    } catch {
      player.sendMessage("§c[MVB]§r No se pudo desplegar. Conservas los materiales.");
      return;
    }
    if (!creative) {
      for (const ing of recipe.ingredients) consumeFromInventory(player, ing.itemId, ing.count);
    }
    player.sendMessage(msg);
    try {
      if (!platform) dim.playSound("random.splash", loc, { volume: 1.0, pitch: 0.75 });
      player.playSound("random.levelup", { volume: 0.85, pitch: 1.1 });
    } catch {
      // El sonido no condiciona la construcción.
    }
  }

  // ── MÓDULO 1.2: CONSOLA DE MEJORAS DE VEHÍCULOS ─────────────────────────────

  private async openUpgradeConsoleUi(
    player: Player,
    dimensionId: string,
    consoleLoc: Vector3
  ): Promise<void> {
    const dockedVeh = this.findNearestVehicle(dimensionId, consoleLoc, 16);

    const form = new ActionFormData()
      .title("Consola de Mejoras de Vehículos")
      .body(
        dockedVeh
          ? `§7Vehículo cercano/acoplado: §b${dockedVeh.name} §7(${dockedVeh.kind.toUpperCase()})\n§7HP: §a${Math.round(dockedVeh.hp + dockedVeh.overshield)} §7| Energía: §e${Math.round(dockedVeh.energy)} E §7| Prof. máx.: §b${computeVehicleCrushDepthMeters(dockedVeh.kind, dockedVeh.upgrades)} m`
          : "§7No hay ningún vehículo acoplado cerca (radio 16 m). Aún puedes fabricar módulos y brazos."
      )
      .button("Fabricar Mejoras / Brazos P.R.A.W.N.");

    if (dockedVeh) {
      form.button(`Instalar / Quitar Módulos (${dockedVeh.upgrades.length}/${VEHICLE_BASE_STATS[dockedVeh.kind].upgradeSlots})`);
      if (dockedVeh.kind === "prawn") {
        form.button(`Equipar Brazos P.R.A.W.N. (${dockedVeh.armLeft} / ${dockedVeh.armRight})`);
      }
      form.button(`Renombrar vehículo (${dockedVeh.name})`);
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (resp.selection === 0) {
      await this.openCraftUpgradeUi(player);
      return;
    }

    if (!dockedVeh) return;
    let idx = 1;
    if (resp.selection === idx) {
      await this.openVehicleUpgradesUi(player, dockedVeh);
      return;
    }
    idx++;
    if (dockedVeh.kind === "prawn") {
      if (resp.selection === idx) {
        await this.openPrawnArmsUi(player, dockedVeh);
        return;
      }
      idx++;
    }
    if (resp.selection === idx) {
      await this.openRenameVehicleUi(player, dockedVeh);
    }
  }

  private async openCraftUpgradeUi(player: Player): Promise<void> {
    const isCreative = this.gameModes.isCreative(player);
    const form = new ActionFormData()
      .title("Fabricador de Mejoras de Vehículos")
      .body("Elige un módulo de mejora o brazo P.R.A.W.N. para fabricar:");

    for (const u of VEHICLE_UPGRADES) {
      const costStr = u.ingredients.map((i) => `${i.count}× ${i.label}`).join(", ");
      form.button(`${u.displayName}\n§7${costStr}`);
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;
    const spec = VEHICLE_UPGRADES[resp.selection];
    if (!spec) return;

    if (!isCreative) {
      for (const ing of spec.ingredients) {
        const have = countInInventory(player, ing.itemId);
        if (have < ing.count) {
          player.sendMessage(
            `§c[Consola Mejoras]§r Faltan materiales para ${spec.displayName}: necesitas ${ing.count}× ${ing.label} (tienes ${have}).`
          );
          return;
        }
      }
      for (const ing of spec.ingredients) {
        consumeFromInventory(player, ing.itemId, ing.count);
      }
    }

    giveItemToPlayer(player, spec.itemId, 1);
    try {
      player.playSound("random.anvil_use", { volume: 0.7, pitch: 1.25 });
    } catch {
      // Ignorar
    }
    player.sendMessage(`§a[Consola Mejoras]§r Fabricado: §f${spec.displayName}§a.`);
  }

  private async openRenameVehicleUi(player: Player, veh: PersistedVehicleRecord): Promise<void> {
    const modal = new ModalFormData()
      .title("Renombrar Vehículo")
      .textField("Nuevo nombre del vehículo:", veh.name, { defaultValue: veh.name });
    const resp = await modal.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !resp.formValues) return;
    const nextName = String(resp.formValues[0] ?? "").trim().slice(0, 24);
    if (!nextName) return;
    veh.name = nextName;
    if (veh.entityId) {
      try {
        const ent = world.getEntity(veh.entityId);
        if (ent?.isValid) ent.nameTag = nextName;
      } catch {
        // Ignorar
      }
    }
    this.saveAll();
    player.sendMessage(`§a[Vehículo]§r Renombrado a §b${nextName}§a.`);
  }

  // ── PANELES DE MANTENIMIENTO, MEJORAS, CÉLULAS, BRAZOS Y ALMACENAMIENTO ─────

  private async openVehicleMaintenanceUi(
    player: Player,
    veh: PersistedVehicleRecord
  ): Promise<void> {
    const maxE = computeVehicleMaxEnergy(veh.kind, veh.powerCells);
    const maxDepth = computeVehicleCrushDepthMeters(veh.kind, veh.upgrades);
    const maxSlots = VEHICLE_BASE_STATS[veh.kind].upgradeSlots;

    const form = new ActionFormData()
      .title(`${veh.name} — Panel de Acceso`)
      .body(
        [
          `§7Integridad: §a${Math.round(veh.hp + veh.overshield)}/${VEHICLE_BASE_STATS[veh.kind].maxHp} HP §7| Energía: §e${Math.round(veh.energy)}/${maxE} E`,
          `§7Profundidad máx.: §b${maxDepth} m §7| Mejoras: §f${veh.upgrades.length}/${maxSlots}`,
          veh.kind === "prawn"
            ? `§7Brazos: Izq §b${veh.armLeft} §7| Der §b${veh.armRight}`
            : `§7Torpedos: §b${veh.vortexTorpedoes} Vórtice §7/ §a${veh.gasTorpedoes} Gas`,
        ].join("\n")
      )
      .button("Módulos de Mejora (Instalar / Quitar)")
      .button(`Celdas de Energía (${veh.powerCells.length} slots)`)
      .button(`Almacenamiento (${veh.storage.length} pilas)`)
      .button(veh.lightsOn ? "Apagar Faros" : "Encender Faros");

    if (veh.kind === "prawn") {
      form.button(`Brazos P.R.A.W.N. (${veh.armLeft} / ${veh.armRight})`);
    }
    if (veh.kind === "seamoth" || veh.kind === "prawn") {
      form.button("Cargar Torpedos (Vórtice / Gas)");
    }
    form.button("Renombrar Vehículo");
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (resp.selection === 0) return void this.openVehicleUpgradesUi(player, veh);
    if (resp.selection === 1) return void this.openPowerCellsUi(player, veh);
    if (resp.selection === 2) return void this.openVehicleStorageUi(player, veh);
    if (resp.selection === 3) {
      veh.lightsOn = !veh.lightsOn;
      this.saveAll();
      player.sendMessage(`§b[${veh.name}]§r Faros ${veh.lightsOn ? "§aENCENDIDOS" : "§7APAGADOS"}§r.`);
      return;
    }

    let idx = 4;
    if (veh.kind === "prawn") {
      if (resp.selection === idx) return void this.openPrawnArmsUi(player, veh);
      idx++;
    }
    if (veh.kind === "seamoth" || veh.kind === "prawn") {
      if (resp.selection === idx) return void this.loadTorpedoesFromInventory(player, veh);
      idx++;
    }
    if (resp.selection === idx) {
      return void this.openRenameVehicleUi(player, veh);
    }
  }

  private async openVehicleUpgradesUi(player: Player, veh: PersistedVehicleRecord): Promise<void> {
    const original = veh.upgrades.slice();
    const maxSlots = VEHICLE_BASE_STATS[veh.kind].upgradeSlots;
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const availableInInv: string[] = [];
    if (inv) {
      const seen = new Set<string>();
      for (let i = 0; i < inv.size; i++) {
        const s = inv.getItem(i);
        if (!s || seen.has(s.typeId)) continue;
        const spec = VEHICLE_UPGRADE_BY_ID.get(s.typeId);
        if (spec && !spec.isPrawnArm && spec.compatible.includes(veh.kind)) {
          seen.add(s.typeId);
          availableInInv.push(s.typeId);
        }
      }
    }

    const form = new ActionFormData()
      .title(`${veh.name} — Mejoras (${veh.upgrades.length}/${maxSlots})`)
      .body("Pulsa un módulo instalado para quitarlo o uno de tu inventario para instalarlo:");

    for (const modId of veh.upgrades) {
      const spec = VEHICLE_UPGRADE_BY_ID.get(modId);
      form.button(`§c[Quitar] §f${spec?.displayName ?? modId}`);
    }
    for (const invId of availableInInv) {
      const spec = VEHICLE_UPGRADE_BY_ID.get(invId);
      form.button(`§a[Instalar] §f${spec?.displayName ?? invId}`);
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (this.vehicles.get(veh.id) !== veh || original.length !== veh.upgrades.length ||
        original.some((id, i) => id !== veh.upgrades[i])) {
      player.sendMessage("§eEl equipo ha cambiado. Vuelve a abrir el panel.");
      return;
    }
    if (resp.selection < veh.upgrades.length) {
      if (veh.upgrades[resp.selection] === VEHICLE_STORAGE_MODULE_ID) {
        const remaining = veh.upgrades.filter(id => id === VEHICLE_STORAGE_MODULE_ID).length - 1;
        if (veh.storage.length > VEHICLE_BASE_STATS[veh.kind].baseStorageSlots + remaining * 16) {
          player.sendMessage("§eVacía el almacenamiento sobrante antes de quitar el módulo.");
          return;
        }
      }
      const removed = veh.upgrades.splice(resp.selection, 1)[0]!;
      if (removed === CYCLOPS_SHIELD_GENERATOR_ID && !veh.upgrades.includes(removed)) veh.shieldActive = false;
      giveItemToPlayer(player, removed, 1);
      this.saveAll();
      player.sendMessage(`§e[${veh.name}]§r Módulo retirado: ${VEHICLE_UPGRADE_BY_ID.get(removed)?.displayName ?? removed}.`);
      return;
    }

    const addIdx = resp.selection - veh.upgrades.length;
    const toAdd = availableInInv[addIdx];
    if (!toAdd) return;
    if (veh.upgrades.length >= maxSlots) {
      player.sendMessage(`§c[${veh.name}]§r Todos los slots de mejora están ocupados (${maxSlots}/${maxSlots}).`);
      return;
    }
    if (!this.gameModes.isCreative(player)) {
      if (countInInventory(player, toAdd) < 1) return;
      consumeFromInventory(player, toAdd, 1);
    }
    veh.upgrades.push(toAdd);
    this.saveAll();
    const newDepth = computeVehicleCrushDepthMeters(veh.kind, veh.upgrades);
    player.sendMessage(
      `§a[${veh.name}]§r Instalado: §f${VEHICLE_UPGRADE_BY_ID.get(toAdd)?.displayName ?? toAdd}§a (Prof. máx.: ${newDepth} m).`
    );
  }

  private async openPowerCellsUi(player: Player, veh: PersistedVehicleRecord): Promise<void> {
    const maxE = computeVehicleMaxEnergy(veh.kind, veh.powerCells);
    const hasStd = countInInventory(player, POWER_CELL_ITEM_ID) > 0;
    const hasIon = countInInventory(player, ION_POWER_CELL_ITEM_ID) > 0;

    const form = new ActionFormData()
      .title(`${veh.name} — Celdas de Energía`)
      .body(
        `§7Energía actual: §e${Math.round(veh.energy)} / ${maxE} E\n§7Celdas instaladas:\n${veh.powerCells
          .map((c, i) => `  Slot #${i + 1}: ${c === "ion" ? "§aCelda de Iones (1000 E)" : "§bCelda Estándar (200 E)"}`)
          .join("\n")}`
      );

    if (hasIon) form.button("§aInstalar Celda de Iones (hasta 1000 E)");
    if (hasStd) form.button("§bReemplazar con Celda Estándar (hasta 200 E)");
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    let idx = 0;
    if (hasIon) {
      if (resp.selection === idx) {
        this.swapPowerCell(player, veh, "ion");
        return;
      }
      idx++;
    }
    if (hasStd && resp.selection === idx) {
      this.swapPowerCell(player, veh, "standard");
    }
  }

  private swapPowerCell(player: Player, veh: PersistedVehicleRecord, kind: PowerCellKind): void {
    const itemId = kind === "ion" ? ION_POWER_CELL_ITEM_ID : POWER_CELL_ITEM_ID;
    if (this.vehicles.get(veh.id) !== veh) return;
    const slotIdx = veh.powerCells.findIndex(c => c !== kind);
    const targetSlot = slotIdx >= 0 ? slotIdx : 0;
    const prevKind = veh.powerCells[targetSlot] ?? "standard";

    const prevMax = computeVehicleMaxEnergy(veh.kind, veh.powerCells);
    // El vehículo comparte un depósito. Cada celda extraída conserva su parte proporcional.
    const outgoing = clamp(veh.energy / prevMax, 0, 1) * POWER_CELL_ENERGY[prevKind];
    let incoming: number = POWER_CELL_ENERGY[kind];
    if (!this.gameModes.isCreative(player)) {
      const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
      if (!inv) return;
      let bestSlot = -1;
      let bestCharge = -1;
      for (let slot = 0; slot < inv.size; slot++) {
        const cell = inv.getItem(slot);
        if (!cell || cell.typeId !== itemId || cell.amount !== 1) continue;
        const saved = cell.getDynamicProperty(ITEM_ENERGY_PROP);
        const charge = typeof saved === "number" && Number.isFinite(saved)
          ? clamp(saved, 0, POWER_CELL_ENERGY[kind]) : POWER_CELL_ENERGY[kind];
        if (charge > bestCharge) {
          bestCharge = charge;
          bestSlot = slot;
        }
      }
      if (bestSlot < 0) return;
      incoming = bestCharge;
      const prev = new ItemStack(prevKind === "ion" ? ION_POWER_CELL_ITEM_ID : POWER_CELL_ITEM_ID, 1);
      prev.setDynamicProperty(ITEM_ENERGY_PROP, outgoing);
      prev.setLore(["§aCarga: " + Math.round(outgoing) + "/" + POWER_CELL_ENERGY[prevKind] + " E"]);
      inv.setItem(bestSlot, prev);
    }

    veh.powerCells[targetSlot] = kind;
    const nextMax = computeVehicleMaxEnergy(veh.kind, veh.powerCells);
    veh.energy = clamp(veh.energy - outgoing + incoming, 0, nextMax);
    this.saveAll();
    try {
      player.playSound("beacon.activate", { volume: 0.65, pitch: 1.3 });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      `§a[${veh.name}]§r Celda ${kind === "ion" ? "de Iones" : "Estándar"} instalada en slot #${targetSlot + 1} (${Math.round(veh.energy)}/${nextMax} E).`
    );
  }

  private async openPrawnArmsUi(player: Player, veh: PersistedVehicleRecord): Promise<void> {
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const armsInInv: string[] = [];
    if (inv) {
      const seen = new Set<string>();
      for (let i = 0; i < inv.size; i++) {
        const s = inv.getItem(i);
        if (!s || seen.has(s.typeId)) continue;
        if (itemIdToPrawnArm(s.typeId)) {
          seen.add(s.typeId);
          armsInInv.push(s.typeId);
        }
      }
    }

    const form = new ActionFormData()
      .title(`${veh.name} — Brazos (arm_left / arm_right)`)
      .body(
        `§7Brazo Izquierdo: §b${veh.armLeft}\n§7Brazo Derecho: §b${veh.armRight}\n§7Brazo Activo rápido: §e${veh.activeArmSide}`
      )
      .button(`Alternar brazo activo (ahora: ${veh.activeArmSide})`)
      .button(`Restaurar Garra en Izquierdo (actual: ${veh.armLeft})`)
      .button(`Restaurar Garra en Derecho (actual: ${veh.armRight})`);

    for (const armItem of armsInInv) {
      const label = VEHICLE_UPGRADE_BY_ID.get(armItem)?.displayName ?? armItem;
      form.button(`§a[Equipar Izq] §f${label}`);
      form.button(`§b[Equipar Der] §f${label}`);
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (resp.selection === 0) {
      veh.activeArmSide = veh.activeArmSide === "left" ? "right" : "left";
      this.saveAll();
      player.sendMessage(`§b[${veh.name}]§r Brazo activo cambiado a §e${veh.activeArmSide}§b.`);
      return;
    }
    if (resp.selection === 1 || resp.selection === 2) {
      const side = resp.selection === 1 ? "left" : "right";
      const prev = side === "left" ? veh.armLeft : veh.armRight;
      const prevItem = prawnArmToItemId(prev);
      if (prevItem) giveItemToPlayer(player, prevItem, 1);
      if (side === "left") veh.armLeft = "claw";
      else veh.armRight = "claw";
      this.saveAll();
      player.sendMessage(`§a[${veh.name}]§r Garra estándar restaurada en brazo ${side}.`);
      return;
    }

    const rel = resp.selection - 3;
    const armIdx = Math.floor(rel / 2);
    const side: "left" | "right" = rel % 2 === 0 ? "left" : "right";
    const armItem = armsInInv[armIdx];
    if (!armItem) return;
    const armType = itemIdToPrawnArm(armItem);
    if (!armType) return;

    const prev = side === "left" ? veh.armLeft : veh.armRight;
    const prevItem = prawnArmToItemId(prev);
    if (!this.gameModes.isCreative(player)) {
      if (countInInventory(player, armItem) < 1) return;
      consumeFromInventory(player, armItem, 1);
      if (prevItem) giveItemToPlayer(player, prevItem, 1);
    }
    if (side === "left") veh.armLeft = armType;
    else veh.armRight = armType;
    veh.activeArmSide = side;
    this.saveAll();
    player.sendMessage(`§a[${veh.name}]§r Brazo §b${armType}§a equipado en socket ${side}.`);
  }

  private async openVehicleStorageUi(player: Player, veh: PersistedVehicleRecord): Promise<void> {
    const storageModCount = veh.upgrades.filter((u) => u === VEHICLE_STORAGE_MODULE_ID).length;
    const maxStacks = VEHICLE_BASE_STATS[veh.kind].baseStorageSlots + storageModCount * 16;
    const storageView = veh.storage.slice();
    if (maxStacks <= 0) {
      player.sendMessage(
        `§e[${veh.name}]§r Instala un §bMódulo de Almacenamiento§e (\`pelagos:vehicle_storage_module\`) para habilitar el maletero.`
      );
      return;
    }

    const held = player
      .getComponent(EntityComponentTypes.Equippable)
      ?.getEquipment(EquipmentSlot.Mainhand);

    const form = new ActionFormData()
      .title(`${veh.name} — Almacenamiento (${veh.storage.length}/${maxStacks})`)
      .body("Deposita el objeto de tu mano o pulsa un objeto guardado para retirarlo:");

    form.button(
      held
        ? `§a[Guardar mano] §f${held.amount}× ${held.typeId.replace("pelagos:", "").replace("minecraft:", "")}`
        : "§8(Sostén un objeto para depositar)"
    );
    for (const st of veh.storage) {
      form.button(`§b[Retirar] §f${st.amount}× ${st.itemId.replace("pelagos:", "").replace("minecraft:", "")}`);
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (this.vehicles.get(veh.id) !== veh) return;
    const capacity = VEHICLE_BASE_STATS[veh.kind].baseStorageSlots +
      veh.upgrades.filter(id => id === VEHICLE_STORAGE_MODULE_ID).length * 16;
    if (resp.selection === 0) {
      const equip = player.getComponent(EntityComponentTypes.Equippable);
      const current = equip?.getEquipment(EquipmentSlot.Mainhand);
      if (!equip || !held || !current || held.typeId !== current.typeId || current.amount !== held.amount) return;
      if (!this.canStoreStack(current)) {
        player.sendMessage("§eNo se pueden guardar aquí objetos con datos personalizados o desgaste.");
        return;
      }
      const backup = veh.storage.map(entry => ({ ...entry }));
      if (!this.addToVehicleStorage(veh, held.typeId, held.amount, capacity)) {
        player.sendMessage("§cAlmacenamiento lleno.");
        return;
      }
      try {
        if (!equip.setEquipment(EquipmentSlot.Mainhand, undefined)) {
          veh.storage = backup;
          return;
        }
      } catch {
        veh.storage = backup;
        return;
      }
      this.saveAll();
      return;
    }

    const takeIdx = resp.selection - 1;
    const entry = veh.storage[takeIdx];
    if (!entry || entry !== storageView[takeIdx]) return;
    // Las partidas antiguas pueden tener pilas mayores que el máximo de Bedrock.
    const amount = Math.min(entry.amount, new ItemStack(entry.itemId).maxAmount);
    giveItemToPlayer(player, entry.itemId, amount);
    entry.amount -= amount;
    if (entry.amount === 0) veh.storage.splice(takeIdx, 1);
    this.saveAll();
  }

  private canStoreStack(stack: ItemStack): boolean {
    // El registro persistido solo admite identificador y cantidad.
    return !stack.nameTag && !stack.getLore().length && !stack.getDynamicPropertyIds().length &&
      !stack.getComponent("minecraft:durability")?.damage &&
      !stack.getComponent("minecraft:enchantable")?.getEnchantments().length;
  }

  private addToVehicleStorage(
    veh: PersistedVehicleRecord,
    itemId: string,
    amount: number,
    maxStacks = 48
  ): boolean {
    if (!Number.isInteger(amount) || amount < 1) return false;
    const limit = new ItemStack(itemId).maxAmount;
    const partial = veh.storage.filter(s => s.itemId === itemId && s.amount < limit);
    const free = partial.reduce((total, s) => total + limit - s.amount, 0) +
      Math.max(0, maxStacks - veh.storage.length) * limit;
    if (amount > free) return false;
    for (const stack of partial) {
      const transfer = Math.min(limit - stack.amount, amount);
      stack.amount += transfer;
      amount -= transfer;
    }
    while (amount > 0) {
      const n = Math.min(amount, limit);
      veh.storage.push({ itemId, amount: n });
      amount -= n;
    }
    return true;
  }

  private hasLauncher(veh: PersistedVehicleRecord): boolean {
    return veh.kind === "seamoth" ? veh.upgrades.includes(SEAMOTH_TORPEDO_SYSTEM_ID)
      : veh.kind === "prawn" && (veh.armLeft === "torpedo" || veh.armRight === "torpedo");
  }

  private loadTorpedoesFromInventory(player: Player, veh: PersistedVehicleRecord): void {
    const maxCap =
      veh.kind === "seamoth"
        ? SEAMOTH_TORPEDO_MAX
        : PRAWN_TORPEDO_MAX_PER_ARM *
          ((veh.armLeft === "torpedo" ? 1 : 0) + (veh.armRight === "torpedo" ? 1 : 0));
    if (!this.hasLauncher(veh) || maxCap <= 0) {
      player.sendMessage(`§e[${veh.name}]§r Instala el Sistema/Brazo de Torpedos primero.`);
      return;
    }

    let loaded = 0;
    while (veh.vortexTorpedoes + veh.gasTorpedoes < maxCap && countInInventory(player, VORTEX_TORPEDO_ITEM_ID) > 0) {
      consumeFromInventory(player, VORTEX_TORPEDO_ITEM_ID, 1);
      veh.vortexTorpedoes++;
      loaded++;
    }
    while (veh.vortexTorpedoes + veh.gasTorpedoes < maxCap && countInInventory(player, GAS_TORPEDO_ITEM_ID) > 0) {
      consumeFromInventory(player, GAS_TORPEDO_ITEM_ID, 1);
      veh.gasTorpedoes++;
      loaded++;
    }
    this.saveAll();
    player.sendMessage(
      loaded > 0
        ? `§a[${veh.name}]§r Cargados ${loaded} torpedo(s) (${veh.vortexTorpedoes} Vórtice, ${veh.gasTorpedoes} Gas / máx ${maxCap}).`
        : `§e[${veh.name}]§r Lleva \`pelagos:vortex_torpedo\` o \`pelagos:gas_torpedo\` en el inventario (actual: ${veh.vortexTorpedoes + veh.gasTorpedoes}/${maxCap}).`
    );
  }

  // ── CONTROL RÁPIDO DE CABINA (SEAMOTH / P.R.A.W.N. / CYCLOPS) ───────────────

  private handleCockpitTrigger(player: Player): void {
    // 1. Si está en el timón del Cyclops -> abrir panel rápido de cámaras y sistemas
    const helm = this.cyclopsHelmSessions.get(player.id);
    if (helm) {
      const cyc = this.vehicles.get(helm.cyclopsId);
      if (cyc) void this.openCyclopsBridgePanelUi(player, cyc);
      return;
    }

    const veh = this.getRiddenVehicle(player);
    if (!veh) {
      player.sendMessage(
        "§7[Control de Vehículo]§r Móntate en un Seamoth, Traje P.R.A.W.N. o usa el Timón del Cyclops para activar módulos y brazos."
      );
      return;
    }

    if (veh.empDisabledUntilTick > system.currentTick) {
      player.onScreenDisplay.setActionBar("§9⚡ Sistemas desactivados temporalmente por pulso EMP");
      return;
    }

    const heldId = player
      .getComponent(EntityComponentTypes.Equippable)
      ?.getEquipment(EquipmentSlot.Mainhand)?.typeId;

    // 2. P.R.A.W.N. Suit: si sostiene un brazo específico o Control de Cabina -> disparar brazo activo
    if (veh.kind === "prawn") {
      const heldArm = heldId ? itemIdToPrawnArm(heldId) : undefined;
      if (heldId === VEHICLE_CONTROL_ITEM_ID && player.isSneaking) {
        void this.openPrawnCockpitMenu(player, veh);
        return;
      }
      const armToFire =
        heldArm && (veh.armLeft === heldArm || veh.armRight === heldArm)
          ? heldArm
          : veh.activeArmSide === "left"
            ? veh.armLeft
            : veh.armRight;
      this.firePrawnArm(player, veh, armToFire);
      return;
    }

    // 3. Seamoth: abrir menú rápido o disparar Defensa Perimetral / Sonar / Torpedo
    if (veh.kind === "seamoth") {
      if (player.isSneaking) {
        void this.openSeamothCockpitMenu(player, veh);
      } else if (veh.upgrades.includes(SEAMOTH_PERIMETER_DEFENSE_ID)) {
        this.fireSeamothPerimeterDefense(player, veh);
      } else if (veh.upgrades.includes(SEAMOTH_SONAR_ID)) {
        this.fireVehicleSonar(player, veh, 48);
      } else if (veh.upgrades.includes(SEAMOTH_TORPEDO_SYSTEM_ID)) {
        this.fireTorpedo(player, veh);
      } else {
        void this.openSeamothCockpitMenu(player, veh);
      }
    }
  }

  private async openSeamothCockpitMenu(player: Player, veh: PersistedVehicleRecord): Promise<void> {
    const form = new ActionFormData()
      .title(`${veh.name} — Cabina`)
      .body(`Energía: §e${Math.round(veh.energy)} E §7| Casco: §a${Math.round(veh.hp)}/200 HP`)
      .button(veh.lightsOn ? "Apagar Faros" : "Encender Faros")
      .button("Pulso Defensa Perimetral (EMP eléctrico)")
      .button("Pulso Sonar (48 m)")
      .button(`Disparar Torpedo (V:${veh.vortexTorpedoes} / G:${veh.gasTorpedoes})`)
      .button("Abrir Almacenamiento")
      .button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (resp.selection === 0) {
      veh.lightsOn = !veh.lightsOn;
      this.saveAll();
    } else if (resp.selection === 1) {
      this.fireSeamothPerimeterDefense(player, veh);
    } else if (resp.selection === 2) {
      this.fireVehicleSonar(player, veh, 48);
    } else if (resp.selection === 3) {
      this.fireTorpedo(player, veh);
    } else if (resp.selection === 4) {
      void this.openVehicleStorageUi(player, veh);
    }
  }

  private async openPrawnCockpitMenu(player: Player, veh: PersistedVehicleRecord): Promise<void> {
    const form = new ActionFormData()
      .title(`${veh.name} — Cabina P.R.A.W.N.`)
      .body(`Izq: §b${veh.armLeft} §7| Der: §b${veh.armRight} §7| Activo: §e${veh.activeArmSide}`)
      .button(`Usar Brazo Izquierdo (${veh.armLeft})`)
      .button(`Usar Brazo Derecho (${veh.armRight})`)
      .button("Alternar Brazo Activo")
      .button(veh.lightsOn ? "Apagar Faros" : "Encender Faros")
      .button("Abrir Almacenamiento")
      .button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (resp.selection === 0) this.firePrawnArm(player, veh, veh.armLeft);
    else if (resp.selection === 1) this.firePrawnArm(player, veh, veh.armRight);
    else if (resp.selection === 2) {
      veh.activeArmSide = veh.activeArmSide === "left" ? "right" : "left";
      this.saveAll();
    } else if (resp.selection === 3) {
      veh.lightsOn = !veh.lightsOn;
      this.saveAll();
    } else if (resp.selection === 4) {
      void this.openVehicleStorageUi(player, veh);
    }
  }

  // ── MÓDULO 2: HABILIDADES SEAMOTH (DEFENSA PERIMETRAL, SONAR, TORPEDO) ──────

  private fireSeamothPerimeterDefense(player: Player, veh: PersistedVehicleRecord): void {
    if (!veh.upgrades.includes(SEAMOTH_PERIMETER_DEFENSE_ID)) {
      player.sendMessage("§e[Seamoth]§r Instala el módulo §bDefensa Perimetral§e primero.");
      return;
    }
    if (veh.energy < 5) {
      player.sendMessage("§c[Seamoth]§r Energía insuficiente para Defensa Perimetral.");
      return;
    }
    veh.energy = Math.max(0, veh.energy - 5);
    this.perimeterDefenseActiveUntil.set(veh.id, system.currentTick + 40); // 2 s escudo activo

    // Cortar agarre de Reaper Leviathan si está activo
    const grab = this.activeReaperGrabs.get(player.id);
    if (grab && grab.vehicleId === veh.id) {
      this.activeReaperGrabs.delete(player.id);
      player.sendMessage("§a⚡ [Defensa Perimetral]§r ¡Agarre de Reaper Leviathan interrumpido!");
    }

    // Despegar Lava Larvas y repeler fauna cercana en radio 14 m
    PelagosBridge.broadcastVehicleShieldActivated(veh.entityId ?? veh.id);
    try {
      const dim = player.dimension;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        dim.spawnParticle("minecraft:electric_spark_particle", {
          x: veh.location.x + Math.cos(a) * 4.0,
          y: veh.location.y + 0.8,
          z: veh.location.z + Math.sin(a) * 4.0,
        });
      }
      player.playSound("beacon.deactivate", { volume: 0.9, pitch: 1.4 });

      const nearby = dim.getEntities({ location: veh.location, maxDistance: 14 });
      for (const ent of nearby) {
        if (!ent.isValid || ent.id === player.id || ent.id === veh.entityId) continue;
        if (ent.typeId.startsWith("pelagos:") && !ent.typeId.includes("seamoth") && !ent.typeId.includes("cyclops") && !ent.typeId.includes("prawn")) {
          const push = normalizeVector3({
            x: ent.location.x - veh.location.x,
            y: 0.35,
            z: ent.location.z - veh.location.z,
          });
          ent.applyImpulse({ x: push.x * 1.4, y: 0.35, z: push.z * 1.4 });
          this.applySubnauticaEntityDamage(ent, 30, player, EntityDamageCause.lightning);
        }
      }
    } catch {
      // Ignorar
    }
    this.saveAll();
  }

  private fireVehicleSonar(player: Player, veh: PersistedVehicleRecord, radius: number): void {
    const reqMod = veh.kind === "cyclops" ? CYCLOPS_SONAR_ID : SEAMOTH_SONAR_ID;
    if (!veh.upgrades.includes(reqMod)) {
      player.sendMessage(`§e[${veh.name}]§r Instala el módulo de §bSonar§e primero.`);
      return;
    }
    if (veh.energy < 4) {
      player.sendMessage(`§c[${veh.name}]§r Energía insuficiente para el Sonar.`);
      return;
    }
    veh.energy = Math.max(0, veh.energy - 4);
    try {
      const dim = world.getDimension(veh.dimensionId);
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        dim.spawnParticle("minecraft:endrod", {
          x: veh.location.x + Math.cos(a) * 10,
          y: veh.location.y + 1,
          z: veh.location.z + Math.sin(a) * 10,
        });
      }
      player.playSound("note.bell", { volume: 0.9, pitch: 0.7 });
      const threats = dim
        .getEntities({ location: veh.location, maxDistance: radius })
        .filter((e) => e.isValid && e.typeId.startsWith("pelagos:") && e.id !== veh.entityId && !e.typeId.includes("fish_"));
      player.sendMessage(
        threats.length > 0
          ? `§b[SONAR ${radius} m]§r Detectadas §e${threats.length}§b silueta(s) cercana(s): ${threats
              .slice(0, 4)
              .map((t) => `${t.typeId.replace("pelagos:", "")} (${Math.round(distance3D(veh.location, t.location))} m)`)
              .join(", ")}`
          : `§b[SONAR ${radius} m]§r Barrido completado — perímetro despejado.`
      );
    } catch {
      // Ignorar
    }
    this.saveAll();
  }

  private fireTorpedo(player: Player, veh: PersistedVehicleRecord): void {
    if (!this.hasLauncher(veh)) {
      player.sendMessage("§eInstala un lanzador de torpedos antes de disparar.");
      return;
    }
    const isVortex = veh.vortexTorpedoes > 0;
    const isGas = !isVortex && veh.gasTorpedoes > 0;
    if (!isVortex && !isGas) {
      player.sendMessage(`§e[${veh.name}]§r Sin torpedos cargados (abre el Panel Trasero para cargar Vórtice o Gas).`);
      return;
    }

    if (isVortex) veh.vortexTorpedoes--;
    else veh.gasTorpedoes--;

    const dir = player.getViewDirection();
    const impact: Vector3 = {
      x: veh.location.x + dir.x * 16,
      y: veh.location.y + 1 + dir.y * 16,
      z: veh.location.z + dir.z * 16,
    };

    try {
      const dim = player.dimension;
      for (let i = 1; i <= 8; i++) {
        dim.spawnParticle(isVortex ? "minecraft:portal_directional" : "minecraft:villager_happy", {
          x: veh.location.x + dir.x * i * 2,
          y: veh.location.y + 1 + dir.y * i * 2,
          z: veh.location.z + dir.z * i * 2,
        });
      }
      player.playSound("mob.ghast.fireball", { volume: 0.75, pitch: 1.35 });

      if (isVortex) {
        const caught = dim.getEntities({ location: impact, maxDistance: 10 });
        for (const ent of caught) {
          if (!ent.isValid || ent.id === player.id || ent.id === veh.entityId) continue;
          const pull = normalizeVector3({
            x: impact.x - ent.location.x,
            y: impact.y - ent.location.y,
            z: impact.z - ent.location.z,
          });
          ent.applyImpulse({ x: pull.x * 1.2 + dir.x * 0.8, y: 0.5, z: pull.z * 1.2 + dir.z * 0.8 });
        }
        player.sendMessage(`§b[TORPEDO VÓRTICE]§r Detonado (restan ${veh.vortexTorpedoes} V / ${veh.gasTorpedoes} G).`);
      } else {
        this.torpedoGasClouds.push({
          dimensionId: dim.id,
          center: impact,
          remainingSeconds: 6,
        });
        player.sendMessage(`§a[TORPEDO DE GAS]§r Nube tóxica desplegada (restan ${veh.vortexTorpedoes} V / ${veh.gasTorpedoes} G).`);
      }
    } catch {
      // Ignorar
    }
    this.saveAll();
  }

  // ── MÓDULO 3: LOS 5 BRAZOS DEL TRAJE P.R.A.W.N. ─────────────────────────────

  private firePrawnArm(player: Player, veh: PersistedVehicleRecord, arm: PrawnArmType): void {
    const vehEnt = veh.entityId ? world.getEntity(veh.entityId) : undefined;
    if (!vehEnt || !vehEnt.isValid) return;

    // 1. Garra por defecto: recoger ítems cercanos al almacenamiento o golpe 50 daño
    if (arm === "claw") {
      let picked = 0;
      try {
        const items = player.dimension.getEntities({
          type: "minecraft:item",
          location: vehEnt.location,
          maxDistance: 5.5,
        });
        const maxStacks =
          VEHICLE_BASE_STATS.prawn.baseStorageSlots +
          veh.upgrades.filter((u) => u === VEHICLE_STORAGE_MODULE_ID).length * 16;
        for (const itemEnt of items) {
          const stack = itemEnt.getComponent(EntityComponentTypes.Item)?.itemStack;
          if (!stack || !this.canStoreStack(stack)) continue;
          if (this.addToVehicleStorage(veh, stack.typeId, stack.amount, maxStacks)) {
            itemEnt.remove();
            picked++;
          }
        }
      } catch {
        // Ignorar
      }
      if (picked > 0) {
        this.saveAll();
        player.playSound("random.pop", { volume: 0.7, pitch: 1.15 });
        player.onScreenDisplay.setActionBar(`§a[Garra P.R.A.W.N.]§r Recogido(s) ${picked} objeto(s) al almacenamiento.`);
        return;
      }

      // Golpe frontal de 50 daño
      const dir = player.getViewDirection();
      const strikeLoc: Vector3 = {
        x: vehEnt.location.x + dir.x * 3.2,
        y: vehEnt.location.y + 1.4 + dir.y * 2.5,
        z: vehEnt.location.z + dir.z * 3.2,
      };
      try {
        const targets = player.dimension.getEntities({ location: strikeLoc, maxDistance: 3.5 });
        for (const t of targets) {
          if (!t.isValid || t.id === player.id || t.id === vehEnt.id) continue;
          this.applySubnauticaEntityDamage(t, PRAWN_CLAW_DAMAGE, player);
        }
        player.playSound("mob.irongolem.throw", { volume: 0.75, pitch: 0.9 });
      } catch {
        // Ignorar
      }
      return;
    }

    // 2. Brazo Taladro: taladra depósitos grandes (large_deposit_kyanite) al almacenamiento + daño fauna cercana
    if (arm === "drill") {
      if (veh.energy < 1) {
        player.sendMessage("§c[P.R.A.W.N.]§r Sin energía para operar el Brazo Taladro.");
        return;
      }
      veh.energy = Math.max(0, veh.energy - 1);
      try {
        const hit = player.getBlockFromViewDirection({ maxDistance: 5.5, includeLiquidBlocks: false });
        const blk = hit?.block;
        if (blk && blk.typeId === LARGE_DEPOSIT_KYANITE_BLOCK_ID) {
          const amount = rollLargeDepositKyanite(Math.random);
          const maxStacks =
            VEHICLE_BASE_STATS.prawn.baseStorageSlots +
            veh.upgrades.filter((u) => u === VEHICLE_STORAGE_MODULE_ID).length * 16;
          blk.setType("minecraft:water");
          const stored = this.addToVehicleStorage(veh, KYANITE_ITEM_ID, amount, maxStacks);
          if (!stored) giveItemToPlayer(player, KYANITE_ITEM_ID, amount);
          player.dimension.spawnParticle("minecraft:basic_crit_particle", blk.center());
          player.playSound("random.orb", { volume: 0.85, pitch: 1.25 });
          player.sendMessage(
            `§b[Brazo Taladro]§r ¡Depósito de Cianita taladrado! §a+${amount}× Cianita§b almacenados en el P.R.A.W.N.`
          );
          this.saveAll();
          return;
        }

        // Daño continuo de taladro a fauna frente al P.R.A.W.N.
        const dir = player.getViewDirection();
        const drillLoc: Vector3 = {
          x: vehEnt.location.x + dir.x * 3.0,
          y: vehEnt.location.y + 1.4 + dir.y * 2.5,
          z: vehEnt.location.z + dir.z * 3.0,
        };
        player.dimension.spawnParticle("minecraft:basic_crit_particle", drillLoc);
        player.playSound("dig.stone", { volume: 0.75, pitch: 1.5 });
        for (const t of player.dimension.getEntities({ location: drillLoc, maxDistance: 3.6 })) {
          if (!t.isValid || t.id === player.id || t.id === vehEnt.id) continue;
          this.applySubnauticaEntityDamage(t, 28, player);
        }
      } catch {
        // Ignorar
      }
      return;
    }

    // 3. Brazo Gancho: raycast hasta 35 bloques hacia terreno o criaturas grandes -> tracción vectorial
    if (arm === "grapple") {
      try {
        const blkHit = player.getBlockFromViewDirection({
          maxDistance: PRAWN_GRAPPLE_MAX_RANGE_M,
          includeLiquidBlocks: false,
        });
        const entHits = player.getEntitiesFromViewDirection({ maxDistance: PRAWN_GRAPPLE_MAX_RANGE_M });
        const anchor: Vector3 | undefined =
          blkHit?.block?.center() ??
          entHits.find((h) => h.entity.id !== player.id && h.entity.id !== vehEnt.id)?.entity.location;

        if (!anchor) {
          player.onScreenDisplay.setActionBar("§e[Brazo Gancho]§r Sin anclaje en rango (máx. 35 m)");
          return;
        }

        const pullDir = normalizeVector3({
          x: anchor.x - vehEnt.location.x,
          y: anchor.y - vehEnt.location.y,
          z: anchor.z - vehEnt.location.z,
        });
        vehEnt.applyImpulse({
          x: pullDir.x * 1.15,
          y: clamp(pullDir.y * 1.1 + 0.25, -0.4, 0.95),
          z: pullDir.z * 1.15,
        });
        // Línea visual de cable con partículas
        const steps = 8;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          player.dimension.spawnParticle("minecraft:endrod", {
            x: vehEnt.location.x + (anchor.x - vehEnt.location.x) * t,
            y: vehEnt.location.y + 1.5 + (anchor.y - vehEnt.location.y) * t,
            z: vehEnt.location.z + (anchor.z - vehEnt.location.z) * t,
          });
        }
        player.playSound("random.bow", { volume: 0.8, pitch: 0.7 });
      } catch {
        // Ignorar
      }
      return;
    }

    // 4. Brazo Cañón de Propulsión: agarra y lanza objetos/peces/pequeños depredadores (reusa physicsTools)
    if (arm === "propulsion") {
      const existingHold = this.prawnPropulsionHolds.get(player.id);
      if (existingHold) {
        this.prawnPropulsionHolds.delete(player.id);
        const heldEnt = world.getEntity(existingHold.entityId);
        if (heldEnt?.isValid) {
          const dir = player.getViewDirection();
          try {
            heldEnt.applyImpulse({ x: dir.x * 1.8, y: dir.y * 1.4 + 0.25, z: dir.z * 1.8 });
            player.playSound("mob.ghast.fireball", { volume: 0.7, pitch: 1.5 });
            player.onScreenDisplay.setActionBar("§b[Brazo Propulsión]§r ¡Objeto lanzado!");
          } catch {
            // Ignorar
          }
        }
        return;
      }

      try {
        const hits = player.getEntitiesFromViewDirection({ maxDistance: 20 });
        const target = hits.find(
          (h) =>
            h.entity.isValid &&
            h.entity.id !== player.id &&
            h.entity.id !== vehEnt.id &&
            canPropulsionCannonGrab(h.entity.typeId)
        )?.entity;
        if (!target) {
          player.onScreenDisplay.setActionBar("§e[Brazo Propulsión]§r Apunta a un objeto o criatura ligera (<25 kg)");
          return;
        }
        this.prawnPropulsionHolds.set(player.id, {
          vehicleId: veh.id,
          entityId: target.id,
          dimensionId: target.dimension.id,
        });
        player.playSound("beacon.activate", { volume: 0.65, pitch: 1.4 });
        player.onScreenDisplay.setActionBar(
          `§b[Brazo Propulsión]§r Sujetando ${target.typeId.replace("pelagos:", "").replace("minecraft:", "")} — usa de nuevo para lanzar`
        );
      } catch {
        // Ignorar
      }
      return;
    }

    // 5. Brazo Torpedo
    if (arm === "torpedo") {
      this.fireTorpedo(player, veh);
    }
  }

  // ── MÓDULO 4: CYCLOPS — INTERIOR INSTANCIADO, TIMÓN Y 3 CÁMARAS EXTERNAS ────

  private enterCyclopsInterior(player: Player, cyc: PersistedVehicleRecord): void {
    if (cyc.cyclopsSlotIndex === undefined) {
      cyc.cyclopsSlotIndex = this.allocateNextCyclopsSlot();
    }
    const origin = getCyclopsInteriorOrigin(cyc.cyclopsSlotIndex);
    const spawnPos: Vector3 = { x: origin.x + 3.5, y: origin.y + 1.5, z: origin.z + 9.5 };

    try {
      const overworld = world.getDimension("minecraft:overworld");
      player.addEffect("slow_falling", 120, { amplifier: 0, showParticles: false });
      player.teleport(spawnPos, { dimension: overworld, rotation: { x: 0, y: 180 } });
      this.playerInsideCyclopsId.set(player.id, cyc.id);
    } catch {
      return;
    }

    // Asegurar generación del interior una vez cargado el chunk en destino
    let tries = 0;
    const ensureTimer = system.runInterval(() => {
      if (!player.isValid || this.playerInsideCyclopsId.get(player.id) !== cyc.id || !this.vehicles.has(cyc.id)) {
        system.clearRun(ensureTimer);
        return;
      }
      tries++;
      try {
        const overworld = world.getDimension("minecraft:overworld");
        if (this.ensureCyclopsInteriorBuilt(overworld, cyc)) {
          system.clearRun(ensureTimer);
          if (player.location.y < origin.y + 1) player.teleport(spawnPos, { dimension: overworld });
          return;
        }
      } catch {
        // Volver a comprobar ambos chunks mientras se carga la instancia.
      }
      if (tries >= 12) {
        system.clearRun(ensureTimer);
        this.exitCyclopsInterior(player, cyc);
        player.sendMessage("§eInterior sin cargar. Se ha cancelado la entrada al Cyclops.");
      }
    }, 5);

    player.sendMessage(
      `§b[${cyc.name}]§r Bienvenido a bordo, Capitán. Puente al frente (Timón + Panel), Bahía de Acople al centro, Sala de Motores atrás.`
    );
  }

  private exitCyclopsInterior(player: Player, cyc: PersistedVehicleRecord): void {
    if (this.cyclopsHelmSessions.has(player.id)) {
      this.exitCyclopsHelm(player);
    }
    this.playerInsideCyclopsId.delete(player.id);

    try {
      const dim = world.getDimension(cyc.dimensionId);
      const exitLoc: Vector3 = {
        x: cyc.location.x + 5.5,
        y: Math.min(SEA_LEVEL_Y, cyc.location.y + 1.0),
        z: cyc.location.z,
      };
      player.teleport(exitLoc, { dimension: dim });
      player.playSound("block.iron_trapdoor.close", { volume: 0.8, pitch: 0.8 });
      player.sendMessage(`§b[${cyc.name}]§r Has salido por la escotilla exterior.`);
    } catch {
      // Ignorar
    }
  }

  private ensureCyclopsInteriorBuilt(dim: Dimension, cyc: PersistedVehicleRecord): boolean {
    if (cyc.cyclopsSlotIndex === undefined) return false;
    const o = getCyclopsInteriorOrigin(cyc.cyclopsSlotIndex);
    const probe = tryGetBlock(dim, { x: o.x + 3, y: o.y, z: o.z + 9 });
    // El casco ocupa 19 bloques y atraviesa un límite de chunk en Z.
    if (!probe || !tryGetBlock(dim, { x: o.x + 6, y: o.y + 5, z: o.z + 18 })) return false;

    const W = 7;
    const H = 6;
    const L = 19;

    // Si ya está construido (escotilla y timón en sitio), evitar sobrescribir muebles del jugador
    const helmBlk = tryGetBlock(dim, { x: o.x + 3, y: o.y + 1, z: o.z + 2 });
    if (cyc.cyclopsInteriorBuilt && helmBlk?.typeId === CYCLOPS_HELM_BLOCK_ID) {
      return true;
    }

    for (let dx = 0; dx < W; dx++) {
      for (let dy = 0; dy < H; dy++) {
        for (let dz = 0; dz < L; dz++) {
          const blk = tryGetBlock(dim, { x: o.x + dx, y: o.y + dy, z: o.z + dz });
          if (!blk) return false;

          const edgeX = dx === 0 || dx === W - 1;
          const edgeY = dy === 0 || dy === H - 1;
          const edgeZ = dz === 0 || dz === L - 1;

          if (!edgeX && !edgeY && !edgeZ) {
            blk.setType("minecraft:air");
            continue;
          }

          if (dy === 0) {
            blk.setType(dz < 5 ? "minecraft:gray_concrete" : "minecraft:light_gray_concrete");
          } else if (dy === H - 1) {
            blk.setType(dx === 3 && dz % 4 === 2 ? "minecraft:sea_lantern" : "minecraft:white_concrete");
          } else if (dz === 0 && dy >= 2 && dy <= 4 && dx >= 1 && dx <= 5) {
            // Gran mirador frontal de cristal del Puente de Mando
            blk.setType("minecraft:glass");
          } else if (edgeX && dy === 3 && (dz === 2 || dz === 9 || dz === 15)) {
            blk.setType("minecraft:glass");
          } else {
            blk.setType(dz >= 13 ? "minecraft:gray_concrete" : "minecraft:white_concrete");
          }
        }
      }
    }

    // Estaciones interactivas del interior del Cyclops:
    // 1. Puente (proa, Z=2)
    tryGetBlock(dim, { x: o.x + 3, y: o.y + 1, z: o.z + 2 })?.setType(CYCLOPS_HELM_BLOCK_ID);
    tryGetBlock(dim, { x: o.x + 1, y: o.y + 1, z: o.z + 2 })?.setType(CYCLOPS_PANEL_BLOCK_ID);
    // 2. Cabina media (Bahía de Acople + Escotilla de Salida; resto libre y construible para Fabricador/Taquillas/Jardineras!)
    tryGetBlock(dim, { x: o.x + 1, y: o.y + 1, z: o.z + 10 })?.setType(CYCLOPS_DOCK_BLOCK_ID);
    tryGetBlock(dim, { x: o.x + 5, y: o.y + 1, z: o.z + 10 })?.setType(CYCLOPS_HATCH_BLOCK_ID);
    // 3. Sala de Motores (popa, Z=16)
    tryGetBlock(dim, { x: o.x + 3, y: o.y + 1, z: o.z + 16 })?.setType(CYCLOPS_ENGINE_BLOCK_ID);

    cyc.cyclopsInteriorBuilt = true;
    this.saveAll();
    return true;
  }

  private enterCyclopsHelm(player: Player, cyc: PersistedVehicleRecord): void {
    if ([...this.cyclopsHelmSessions.values()].some(s => s.cyclopsId === cyc.id && s.playerId !== player.id)) {
      player.sendMessage("§eOtro piloto ya ocupa el timón.");
      return;
    }
    if (cyc.energy <= 0) {
      player.sendMessage("§c[Cyclops]§r Sin energía: recarga o reemplaza las 6 Power Cells en la Sala de Motores.");
      return;
    }
    if (cyc.speedMode === "off") {
      cyc.speedMode = "standard";
    }
    this.cyclopsHelmSessions.set(player.id, { cyclopsId: cyc.id, playerId: player.id });
    this.playerInsideCyclopsId.set(player.id, cyc.id);
    this.saveAll();

    player.sendMessage(
      `§b[${cyc.name} — TIMÓN]§r Pilotaje activo (W/S avanzar, A/D girar, Saltar subir, §eAgacharse para soltar timón§b). Usa Control de Cabina o Panel para cambiar entre las §f3 Cámaras Externas§b (Torre / Quilla / Hélice).`
    );
  }

  private exitCyclopsHelm(player: Player): void {
    this.cyclopsHelmSessions.delete(player.id);
    try {
      player.camera.clear();
    } catch {
      // Ignorar
    }
    player.onScreenDisplay.setActionBar("§7[Cyclops] Timón liberado — cámara de puente restaurada.");
  }

  private async openCyclopsBridgePanelUi(
    player: Player,
    cyc: PersistedVehicleRecord
  ): Promise<void> {
    const noiseR = computeCyclopsNoiseRadius(cyc.speedMode, cyc.silentRunning);
    const form = new ActionFormData()
      .title(`${cyc.name} — Puente de Mando`)
      .body(
        [
          `§7Motor: §6${cyc.speedMode.toUpperCase()} §7| Ruido: §e${noiseR} m §7| Calor motor: §c${Math.round(cyc.engineHeat)}%`,
          `§7Cámara actual: §b${cyc.cameraMode} §7| Señuelos en tubo: §a${cyc.decoyTubeCount}`,
          `§7Silent Running: ${cyc.silentRunning ? "§9ACTIVO" : "§8Off"} §7| Escudo: ${cyc.shieldActive ? "§bACTIVO" : "§8Off"} §7| Incendios: §c${cyc.engineFires}`,
        ].join("\n")
      )
      .button("Velocidad: Apagar Motor (0 m ruido)")
      .button("Velocidad: Ahead Slow (bajo ruido)")
      .button("Velocidad: Ahead Standard (media)")
      .button("Velocidad: Ahead Flank (máxima / calor)")
      .button(cyc.silentRunning ? "Desactivar Silent Running" : "Activar Rig for Silent Running")
      .button(cyc.shieldActive ? "Desactivar Generador de Escudo" : "Activar Generador de Escudo")
      .button("Pulso Sonar Cyclops (64 m)")
      .button(`Lanzar Señuelo de Criaturas (${cyc.decoyTubeCount} disp.)`)
      .button("Activar Extinción de Incendios")
      .button("Cámara: Puente (Bridge)")
      .button("Cámara Externa 1: Torre (Conning Tower)")
      .button("Cámara Externa 2: Quilla (Keel)")
      .button("Cámara Externa 3: Hélice (Screw)")
      .button("Soltar Timón / Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    switch (resp.selection) {
      case 0:
        cyc.speedMode = "off";
        break;
      case 1:
        cyc.speedMode = "slow";
        break;
      case 2:
        cyc.speedMode = "standard";
        break;
      case 3:
        cyc.speedMode = "flank";
        break;
      case 4:
        cyc.silentRunning = !cyc.silentRunning;
        player.sendMessage(`§9[Cyclops]§r Rig for Silent Running: ${cyc.silentRunning ? "§aACTIVO" : "§7DESACTIVADO"}.`);
        break;
      case 5:
        if (!cyc.upgrades.includes(CYCLOPS_SHIELD_GENERATOR_ID) && !this.gameModes.isCreative(player)) {
          player.sendMessage("§e[Cyclops]§r Instala el módulo §bGenerador de Escudo§e en la Sala de Motores.");
          return;
        }
        cyc.shieldActive = !cyc.shieldActive;
        if (cyc.shieldActive) {
          const detached = PelagosBridge.broadcastVehicleShieldActivated(cyc.entityId ?? cyc.id);
          player.playSound("beacon.activate", { volume: 0.9, pitch: 0.8 });
          player.sendMessage(
            `§b[Cyclops Escudo]§r Escudo ACTIVO (bloquea Leviatanes · ${detached} Lava Larva(s) desprendida(s)).`
          );
        } else {
          player.sendMessage("§7[Cyclops Escudo]§r Escudo desactivado.");
        }
        break;
      case 6:
        this.fireVehicleSonar(player, cyc, 64);
        break;
      case 7:
        this.launchCyclopsDecoy(player, cyc);
        break;
      case 8:
        if (!cyc.upgrades.includes(CYCLOPS_FIRE_SUPPRESSION_ID) && !this.gameModes.isCreative(player)) {
          player.sendMessage("§e[Cyclops]§r Instala el sistema de §bExtinción de Incendios§e o usa un Extintor manual.");
          return;
        }
        cyc.engineFires = 0;
        cyc.engineHeat = 0;
        player.playSound("random.fizz", { volume: 0.9, pitch: 0.7 });
        player.sendMessage("§a[Cyclops]§r Sistema de Extinción activado — todos los incendios apagados.");
        break;
      case 9:
        cyc.cameraMode = "bridge";
        this.enterCyclopsHelm(player, cyc);
        break;
      case 10:
        cyc.cameraMode = "conning_tower";
        this.enterCyclopsHelm(player, cyc);
        break;
      case 11:
        cyc.cameraMode = "keel";
        this.enterCyclopsHelm(player, cyc);
        break;
      case 12:
        cyc.cameraMode = "screw";
        this.enterCyclopsHelm(player, cyc);
        break;
      case 13:
        if (this.cyclopsHelmSessions.has(player.id)) this.exitCyclopsHelm(player);
        break;
    }
    this.saveAll();
  }

  private launchCyclopsDecoy(player: Player, cyc: PersistedVehicleRecord): void {
    if (cyc.decoyTubeCount <= 0) {
      if (countInInventory(player, CREATURE_DECOY_ITEM_ID) > 0) {
        consumeFromInventory(player, CREATURE_DECOY_ITEM_ID, 1);
        cyc.decoyTubeCount++;
      } else if (!this.gameModes.isCreative(player)) {
        player.sendMessage("§e[Cyclops]§r Tubo de Señuelos vacío — lleva `pelagos:creature_decoy` para recargarlo.");
        return;
      }
    }
    if (!this.gameModes.isCreative(player)) {
      cyc.decoyTubeCount = Math.max(0, cyc.decoyTubeCount - 1);
    }

    try {
      const dim = world.getDimension(cyc.dimensionId);
      const dropPos: Vector3 = {
        x: cyc.location.x,
        y: cyc.location.y - 2,
        z: cyc.location.z,
      };
      this.supportTools.spawnDecoyAt(dim, dropPos, 48);
      player.playSound("note.bell", { volume: 0.85, pitch: 1.3 });
      player.sendMessage(`§b[Cyclops]§r ¡Señuelo de Criaturas lanzado al exterior! (restan ${cyc.decoyTubeCount}).`);
    } catch {
      // Ignorar
    }
    this.saveAll();
  }

  private async openCyclopsEngineUi(player: Player, cyc: PersistedVehicleRecord): Promise<void> {
    const maxE = computeVehicleMaxEnergy("cyclops", cyc.powerCells);
    const form = new ActionFormData()
      .title(`${cyc.name} — Sala de Motores`)
      .body(
        [
          `§7Energía: §e${Math.round(cyc.energy)}/${maxE} E §7(6 Power Cells)`,
          `§7Casco: §a${Math.round(cyc.overshield)}/1200 Overshield §7+ §b${Math.round(cyc.hp)}/300 Casco Real`,
          `§7Brechas externas: §c${cyc.hullLeaks} §7| Incendios activos: §c${cyc.engineFires} §7| Calor: §6${Math.round(cyc.engineHeat)}%`,
          `§7Lava Larvas adheridas: §6${PelagosBridge.getAttachedLavaLarvae(cyc.entityId ?? cyc.id).length}/44`,
        ].join("\n")
      )
      .button("Gestionar 6 Power Cells")
      .button(`Gestionar 6 Módulos de Mejora (${cyc.upgrades.length}/6)`)
      .button("Recargar Tubo de Señuelos desde inventario")
      .button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (resp.selection === 0) return void this.openPowerCellsUi(player, cyc);
    if (resp.selection === 1) return void this.openVehicleUpgradesUi(player, cyc);
    if (resp.selection === 2) {
      let added = 0;
      while (cyc.decoyTubeCount < 5 && countInInventory(player, CREATURE_DECOY_ITEM_ID) > 0) {
        consumeFromInventory(player, CREATURE_DECOY_ITEM_ID, 1);
        cyc.decoyTubeCount++;
        added++;
      }
      this.saveAll();
      player.sendMessage(
        added > 0
          ? `§a[Cyclops]§r Cargados ${added} Señuelo(s) en el tubo (total: ${cyc.decoyTubeCount}/5).`
          : `§e[Cyclops]§r Lleva \`pelagos:creature_decoy\` en el inventario (actual: ${cyc.decoyTubeCount}/5).`
      );
    }
  }

  private async openCyclopsDockUi(player: Player, cyc: PersistedVehicleRecord): Promise<void> {
    const docked = cyc.dockedVehicleId ? this.vehicles.get(cyc.dockedVehicleId) : undefined;
    const form = new ActionFormData()
      .title(`${cyc.name} — Bahía de Acoplamiento`)
      .body(
        docked
          ? `§7Vehículo acoplado: §b${docked.name} §7(${docked.kind.toUpperCase()})\n§7HP: §a${Math.round(docked.hp)}/${VEHICLE_BASE_STATS[docked.kind].maxHp} §7| Energía: §e${Math.round(docked.energy)}/${computeVehicleMaxEnergy(docked.kind, docked.powerCells)} E`
          : "§7Bahía vacía. Acerca un Seamoth o Traje P.R.A.W.N. por debajo del Cyclops para acoplarlo automáticamente."
      );

    if (docked) {
      form.button(`Desplegar ${docked.name} al océano`);
      form.button(`Configurar ${docked.name} (Mejoras / Celdas / Brazos)`);
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (docked && resp.selection === 0) {
      this.undockFromCyclops(player, cyc, docked);
    } else if (docked && resp.selection === 1) {
      void this.openVehicleMaintenanceUi(player, docked);
    }
  }

  private undockFromCyclops(
    player: Player,
    cyc: PersistedVehicleRecord,
    docked: PersistedVehicleRecord
  ): void {
    // Una segunda respuesta del mismo formulario nunca puede crear otra copia.
    if (this.vehicles.get(cyc.id) !== cyc || this.vehicles.get(docked.id) !== docked ||
        cyc.dockedVehicleId !== docked.id || docked.dockedCyclopsId !== cyc.id) return;
    const target = {
      x: cyc.location.x,
      y: Math.max(-54, cyc.location.y - 4.5),
      z: cyc.location.z,
    };
    let ent: Entity;
    try {
      const dim = world.getDimension(cyc.dimensionId);
      ent = dim.spawnEntity(VEHICLE_BASE_STATS[docked.kind].entityId, target);
    } catch {
      player.sendMessage("§eNo se pudo desplegar. El vehículo sigue acoplado.");
      return;
    }
    cyc.dockedVehicleId = undefined;
    docked.dockedCyclopsId = undefined;
    docked.dimensionId = cyc.dimensionId;
    docked.location = target;
    docked.entityId = ent.id;
    this.entityIdToVehicleId.set(ent.id, docked.id);
    this.dockCooldownUntil.set(docked.id, system.currentTick + 140);
    this.saveAll();
    try {
      ent.nameTag = docked.name;
      player.teleport(target, { dimension: ent.dimension });
      this.playerInsideCyclopsId.delete(player.id);
      if (this.cyclopsHelmSessions.has(player.id)) this.exitCyclopsHelm(player);
      const rideable = ent.getComponent(EntityComponentTypes.Rideable);
      if (!rideable?.addRider(player)) {
        player.sendMessage("§eVehículo desplegado. Monta manualmente.");
        return;
      }
      player.playSound("block.iron_trapdoor.open", { volume: 0.85, pitch: 0.9 });
      player.sendMessage("§a[Bahía Cyclops]§r " + docked.name + " desplegado.");
    } catch {
      player.sendMessage("§eVehículo desplegado bajo el Cyclops. Comprueba el montaje manualmente.");
    }
  }

  // ── BUCLES DE SIMULACIÓN (FAST 10 Hz + SLOW 1 Hz) ───────────────────────────

  private tickFast(dtSeconds: number): void {
    const now = system.currentTick;

    // 1. Ascenso a superficie de MVBs desplegadas bajo el agua
    for (const mvb of this.mvbs.values()) {
      if (!mvb.risingToSurface || !mvb.entityId) continue;
      const ent = world.getEntity(mvb.entityId);
      if (!ent || !ent.isValid) continue;
      if (ent.location.y >= SEA_LEVEL_Y + 0.1) {
        mvb.risingToSurface = false;
        mvb.location = { ...ent.location };
        continue;
      }
      const nextY = Math.min(SEA_LEVEL_Y + 0.1, ent.location.y + 0.35);
      try {
        ent.teleport({ x: ent.location.x, y: nextY, z: ent.location.z }, { dimension: ent.dimension });
        ent.dimension.spawnParticle("minecraft:bubble_column_up_particle", ent.location);
        mvb.location = { ...ent.location };
      } catch {
        // Ignorar
      }
    }

    // 2. Conducción en tiempo real de jugadores montados en Seamoth o P.R.A.W.N.
    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;

      const riddenEnt = this.getRiddenEntity(player);
      if (riddenEnt) {
        const veh = this.getOrAdoptVehicle(riddenEnt);
        veh.dimensionId = riddenEnt.dimension.id;
        veh.location = { ...riddenEnt.location };

        if (veh.empDisabledUntilTick > now || veh.energy <= 0) {
          try {
            riddenEnt.clearVelocity();
          } catch {
            // Ignorar
          }
          continue;
        }

        if (veh.kind === "seamoth") {
          this.stepSeamothMovement(player, riddenEnt, veh, dtSeconds);
        } else if (veh.kind === "prawn") {
          this.stepPrawnMovement(player, riddenEnt, veh, dtSeconds);
        }
      }

      // 3. Mantener objeto sujetado por Brazo Propulsión del P.R.A.W.N.
      const propHold = this.prawnPropulsionHolds.get(player.id);
      if (propHold) {
        const target = world.getEntity(propHold.entityId);
        if (!target || !target.isValid || !this.getRiddenVehicle(player)) {
          this.prawnPropulsionHolds.delete(player.id);
        } else {
          const dir = player.getViewDirection();
          const head = player.getHeadLocation();
          try {
            target.teleport(
              { x: head.x + dir.x * 4.2, y: head.y + dir.y * 4.2, z: head.z + dir.z * 4.2 },
              { dimension: target.dimension }
            );
          } catch {
            this.prawnPropulsionHolds.delete(player.id);
          }
        }
      }
    }

    // 4. Pilotaje en tiempo real desde el Timón del Cyclops + 3 Cámaras Externas
    for (const [playerId, session] of [...this.cyclopsHelmSessions.entries()]) {
      const ent = world.getEntity(playerId);
      if (!(ent instanceof Player) || !ent.isValid) {
        this.cyclopsHelmSessions.delete(playerId);
        continue;
      }
      if (ent.isSneaking) {
        this.exitCyclopsHelm(ent);
        continue;
      }
      const cyc = this.vehicles.get(session.cyclopsId);
      if (!cyc || cyc.energy <= 0 || cyc.empDisabledUntilTick > now) {
        this.exitCyclopsHelm(ent);
        continue;
      }
      this.stepCyclopsHelm(ent, cyc, dtSeconds);
    }
  }

  private stepSeamothMovement(
    player: Player,
    ent: Entity,
    veh: PersistedVehicleRecord,
    dtSeconds: number
  ): void {
    let moveVec = { x: 0, y: 0 };
    let jumpPressed = false;
    try {
      moveVec = player.inputInfo.getMovementVector();
      jumpPressed = player.inputInfo.getButtonState(InputButton.Jump) === ButtonState.Pressed;
    } catch {
      // Fallback
    }

    const view = player.getViewDirection();
    const rot = player.getRotation();
    veh.yawDeg = rot.y;

    // Rotar suavemente el Seamoth hacia donde mira el piloto
    try {
      ent.setRotation({ x: 0, y: rot.y });
    } catch {
      // Ignorar
    }

    const forward = moveVec.y;
    const strafe = moveVec.x;
    const moving = Math.abs(forward) > 0.05 || Math.abs(strafe) > 0.05 || jumpPressed;

    if (!moving) {
      // Frenado suave en agua al soltar
      try {
        const vel = ent.getVelocity();
        ent.clearVelocity();
        ent.applyImpulse({ x: vel.x * 0.65, y: vel.y * 0.65, z: vel.z * 0.65 });
      } catch {
        // Ignorar
      }
      return;
    }

    // Desacoplar si estaba en Moonpool
    if (veh.dockedMoonpoolId) {
      veh.dockedMoonpoolId = undefined;
      this.dockCooldownUntil.set(veh.id, system.currentTick + 100);
    }

    // Vectores 6DOF (pitch + yaw + strafe)
    const rightX = -view.z;
    const rightZ = view.x;
    const speed = 0.62; // ~11.25 m/s en agua
    let vx = (view.x * forward - rightX * strafe * 0.7) * speed;
    let vy = view.y * forward * speed + (jumpPressed ? 0.32 : 0);
    let vz = (view.z * forward - rightZ * strafe * 0.7) * speed;

    // No catapultar por encima del nivel del mar
    if (ent.location.y >= SEA_LEVEL_Y - 0.3 && vy > 0) {
      vy = 0;
    }

    try {
      ent.clearVelocity();
      ent.applyImpulse({ x: vx, y: vy, z: vz });
      ent.dimension.spawnParticle("minecraft:basic_bubble_particle", {
        x: ent.location.x - view.x * 1.6,
        y: ent.location.y + 0.5,
        z: ent.location.z - view.z * 1.6,
      });
    } catch {
      // Ignorar
    }

    veh.energy = Math.max(0, veh.energy - 0.12 * dtSeconds);
  }

  private stepPrawnMovement(
    player: Player,
    ent: Entity,
    veh: PersistedVehicleRecord,
    dtSeconds: number
  ): void {
    let moveVec = { x: 0, y: 0 };
    let jumpPressed = false;
    try {
      moveVec = player.inputInfo.getMovementVector();
      jumpPressed = player.inputInfo.getButtonState(InputButton.Jump) === ButtonState.Pressed;
    } catch {
      // Fallback
    }

    const rot = player.getRotation();
    veh.yawDeg = rot.y;
    try {
      ent.setRotation({ x: 0, y: rot.y });
    } catch {
      // Ignorar
    }

    const yawRad = (rot.y * Math.PI) / 180;
    const fwdX = -Math.sin(yawRad);
    const fwdZ = Math.cos(yawRad);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    const hasJetUpgrade = veh.upgrades.includes(PRAWN_JUMP_JET_UPGRADE_ID);
    const belowBlk = tryGetBlock(ent.dimension, {
      x: ent.location.x,
      y: ent.location.y - 0.35,
      z: ent.location.z,
    });
    const grounded =
      belowBlk !== undefined &&
      !isWaterLikeBlock(belowBlk) &&
      belowBlk.typeId !== "minecraft:air";

    // Recarga de barra Jump Jet al tocar suelo marino
    if (grounded && !jumpPressed) {
      veh.jumpJetFuel = Math.min(100, veh.jumpJetFuel + (hasJetUpgrade ? 45 : 30) * dtSeconds);
    }

    const moveSpeed = 0.28;
    const vx = (fwdX * moveVec.y - rightX * moveVec.x * 0.7) * moveSpeed;
    const vz = (fwdZ * moveVec.y - rightZ * moveVec.x * 0.7) * moveSpeed;

    let vy = ent.getVelocity().y;
    if (veh.dockedMoonpoolId && (Math.abs(moveVec.x) > 0.05 || Math.abs(moveVec.y) > 0.05)) {
      veh.dockedMoonpoolId = undefined;
      this.dockCooldownUntil.set(veh.id, system.currentTick + 100);
    }
    if (jumpPressed && veh.jumpJetFuel > 2) {
      if (veh.dockedMoonpoolId) {
        veh.dockedMoonpoolId = undefined;
        this.dockCooldownUntil.set(veh.id, system.currentTick + 100);
      }
      const burnRate = hasJetUpgrade ? 22 : 38;
      veh.jumpJetFuel = Math.max(0, veh.jumpJetFuel - burnRate * dtSeconds);
      vy = hasJetUpgrade ? 0.38 : 0.28;
      veh.energy = Math.max(0, veh.energy - 0.16 * dtSeconds);
      try {
        ent.dimension.spawnParticle("minecraft:bubble_column_up_particle", {
          x: ent.location.x,
          y: ent.location.y + 0.4,
          z: ent.location.z,
        });
      } catch {
        // Ignorar
      }
    } else if (!grounded) {
      // Gravedad submarina controlada
      vy = Math.max(-0.22, vy - 0.04);
    } else {
      vy = 0;
    }

    if (Math.abs(moveVec.y) > 0.05 || Math.abs(moveVec.x) > 0.05 || jumpPressed) {
      try {
        ent.clearVelocity();
        ent.applyImpulse({ x: vx, y: vy, z: vz });
      } catch {
        // Ignorar
      }
      veh.energy = Math.max(0, veh.energy - 0.06 * dtSeconds);
    }
  }

  private stepCyclopsHelm(
    player: Player,
    cyc: PersistedVehicleRecord,
    dtSeconds: number
  ): void {
    let moveVec = { x: 0, y: 0 };
    let jumpPressed = false;
    try {
      moveVec = player.inputInfo.getMovementVector();
      jumpPressed = player.inputInfo.getButtonState(InputButton.Jump) === ButtonState.Pressed;
    } catch {
      // Fallback
    }

    const rot = player.getRotation();
    // Girar casco del Cyclops con A/D
    if (Math.abs(moveVec.x) > 0.1) {
      cyc.yawDeg = (cyc.yawDeg - moveVec.x * 32 * dtSeconds + 360) % 360;
    }

    const speedMps =
      cyc.speedMode === "off"
        ? 0
        : cyc.speedMode === "slow"
          ? 4.0
          : cyc.speedMode === "standard"
            ? 8.5
            : 13.0;

    if (speedMps > 0 && (Math.abs(moveVec.y) > 0.05 || jumpPressed)) {
      const yawRad = (cyc.yawDeg * Math.PI) / 180;
      const fwdX = -Math.sin(yawRad);
      const fwdZ = Math.cos(yawRad);
      const stepDist = speedMps * dtSeconds * moveVec.y;
      const pitchVert = Math.abs(moveVec.y) > 0.05 ? clamp(-rot.x / 65, -0.5, 0.5) * speedMps * dtSeconds : 0;
      const ascVert = jumpPressed ? 3.5 * dtSeconds : 0;

      const nextLoc: Vector3 = {
        x: cyc.location.x + fwdX * stepDist,
        y: clamp(cyc.location.y + pitchVert + ascVert, -56, SEA_LEVEL_Y - 2),
        z: cyc.location.z + fwdZ * stepDist,
      };
      cyc.location = nextLoc;

      if (cyc.entityId) {
        const hull = world.getEntity(cyc.entityId);
        if (hull?.isValid) {
          try {
            hull.teleport(nextLoc, {
              dimension: hull.dimension,
              rotation: { x: 0, y: cyc.yawDeg },
            });
          } catch {
            // Ignorar
          }
        }
      }
    }

    // Actualizar cámara externa seleccionada (Bridge / Conning Tower / Keel / Screw)
    const cam = computeCyclopsCameraWorldTransform(cyc.location, cyc.yawDeg, cyc.cameraMode, rot.x);
    try {
      player.camera.setCamera("minecraft:free", {
        location: cam.location,
        rotation: cam.rotation,
      });
    } catch {
      this.exitCyclopsHelm(player);
    }
  }

  private tickSlow(dtSeconds: number): void {
    const now = system.currentTick;
    const api = PelagosBridge.getPart2Api();
    const moonpools = PelagosBridge.getMoonpools();

    for (const veh of [...this.vehicles.values()]) {
      if (veh.dockedCyclopsId || !this.vehicles.has(veh.id)) continue;

      // Sincronizar posición con entidad si está cargada
      const ent = veh.entityId ? world.getEntity(veh.entityId) : undefined;
      if (ent?.isValid) {
        veh.location = { ...ent.location };
        veh.dimensionId = ent.dimension.id;
      }

      const maxE = computeVehicleMaxEnergy(veh.kind, veh.powerCells);
      const depthM = getEffectiveDepthMeters(veh.location.y);
      const maxDepth = computeVehicleCrushDepthMeters(veh.kind, veh.upgrades);

      // 1. Profundidad de aplastamiento (Crush Depth)
      const crushDps = computeCrushDamagePerSecond(depthM, maxDepth);
      if (crushDps > 0 && !this.isAnyCreativePilot(veh)) {
        this.damageVehicleRecord(veh, crushDps * dtSeconds, "crush");
        this.notifyVehicleOccupant(
          veh,
          `§4§l⚠ PROFUNDIDAD CRÍTICA (${Math.round(depthM)}/${maxDepth} m) — ¡DAÑO DE CASCO!`
        );
      }

      // 2. Solar Charger (Seamoth cerca de superficie de día)
      if (veh.kind === "seamoth" && veh.upgrades.includes(SEAMOTH_SOLAR_CHARGER_ID) && depthM <= 180) {
        const solar = api?.getSolarIntensity() ?? 0.5;
        if (solar > 0.05 && veh.energy < maxE) {
          const depthFactor = clamp(1 - depthM / 200, 0, 1);
          veh.energy = Math.min(maxE, veh.energy + 1.8 * solar * depthFactor * dtSeconds);
        }
      }

      // 3. Thermal Reactor (P.R.A.W.N. y Cyclops en zonas calientes >= 30 °C)
      const hasThermal =
        (veh.kind === "prawn" && veh.upgrades.includes(PRAWN_THERMAL_REACTOR_ID)) ||
        (veh.kind === "cyclops" && veh.upgrades.includes(CYCLOPS_THERMAL_REACTOR_ID));
      if (hasThermal && veh.energy < maxE) {
        try {
          const dim = world.getDimension(veh.dimensionId);
          const tempC = api?.getAmbientTemperatureC(dim, veh.location) ?? 20;
          if (tempC >= 30) {
            veh.energy = Math.min(maxE, veh.energy + (tempC - 25) * 0.08 * dtSeconds);
          }
        } catch {
          // Ignorar
        }
      }

      // 4. Acople automático en Moonpool y Bahía del Cyclops (Seamoth y P.R.A.W.N.)
      if (veh.kind === "seamoth" || veh.kind === "prawn") {
        this.tickSmallVehicleDocking(veh, ent, moonpools, maxE, dtSeconds, now);
      }

      // 5. Lógica específica del Cyclops (energía, overshield regen, calor Flank, incendios, bahía)
      if (veh.kind === "cyclops") {
        this.tickCyclopsSlow(veh, maxE, dtSeconds, now);
      }
    }

    // 6. Nubes de gas de Torpedos de Gas (5 DPS a fauna hostil)
    for (let i = this.torpedoGasClouds.length - 1; i >= 0; i--) {
      const cloud = this.torpedoGasClouds[i]!;
      cloud.remainingSeconds -= dtSeconds;
      if (cloud.remainingSeconds <= 0) {
        this.torpedoGasClouds.splice(i, 1);
        continue;
      }
      try {
        const dim = world.getDimension(cloud.dimensionId);
        dim.spawnParticle("minecraft:villager_happy", cloud.center);
        for (const mob of dim.getEntities({ location: cloud.center, maxDistance: 5.5 })) {
          if (!mob.isValid || mob instanceof Player) continue;
          if (mob.typeId.startsWith("pelagos:") && !mob.typeId.includes("seamoth") && !mob.typeId.includes("prawn") && !mob.typeId.includes("cyclops")) {
            this.applySubnauticaEntityDamage(mob, 12, undefined, EntityDamageCause.magic);
          }
        }
      } catch {
        // Ignorar
      }
    }

    this.persistCounter++;
    if (this.persistCounter >= 5) {
      this.persistCounter = 0;
      this.saveAll();
    }
  }

  private tickSmallVehicleDocking(
    veh: PersistedVehicleRecord,
    ent: Entity | undefined,
    moonpools: ReturnType<typeof PelagosBridge.getMoonpools>,
    maxE: number,
    dtSeconds: number,
    now: number
  ): void {
    // Evitar duplicar vehículos de chunks descargados o ya destruidos.
    if (!ent?.isValid || this.vehicles.get(veh.id) !== veh || veh.entityId !== ent.id) return;
    // A. Si ya está acoplado en Moonpool -> recargar desde red FIFO de la base y reparar lentamente
    if (veh.dockedMoonpoolId) {
      const mp = moonpools.find((m) => m.id === veh.dockedMoonpoolId);
      if (!mp || mp.dimensionId !== veh.dimensionId || distance3D(veh.location, mp.location) > 5) {
        veh.dockedMoonpoolId = undefined;
        return;
      }
      const grid = PelagosBridge.getPowerGrid();
      if (veh.energy < maxE && grid.consumeEnergy(mp.baseId, 2.5 * dtSeconds)) {
        veh.energy = Math.min(maxE, veh.energy + 4.0 * dtSeconds);
      }
      const maxHp = VEHICLE_BASE_STATS[veh.kind].maxHp;
      if (veh.hp < maxHp && grid.consumeEnergy(mp.baseId, 1.0 * dtSeconds)) {
        veh.hp = Math.min(maxHp, veh.hp + 2.5 * dtSeconds);
      }
      return;
    }

    if ((this.dockCooldownUntil.get(veh.id) ?? 0) > now) return;

    // B. Auto-acople en Moonpool cercano (por debajo / dentro de 5 bloques)
    for (const mp of moonpools) {
      if (mp.dimensionId !== veh.dimensionId) continue;
      if (distance3D(veh.location, mp.location) <= 5.0) {
        veh.dockedMoonpoolId = mp.id;
        this.ejectRiderIfAny(ent);
        if (ent?.isValid) {
          try {
            ent.teleport(
              { x: mp.location.x + 0.5, y: mp.location.y + 0.5, z: mp.location.z + 0.5 },
              { dimension: ent.dimension }
            );
          } catch {
            // Ignorar
          }
        }
        this.saveAll();
        return;
      }
    }

    // C. Auto-acople en Bahía inferior de un Cyclops libre (dentro de 6.5 bloques)
    for (const cyc of this.vehicles.values()) {
      if (cyc.kind !== "cyclops" || cyc.dockedVehicleId || cyc.dimensionId !== veh.dimensionId ||
          !cyc.entityId || !world.getEntity(cyc.entityId)?.isValid) continue;
      const bayLoc: Vector3 = { x: cyc.location.x, y: cyc.location.y - 1.5, z: cyc.location.z };
      if (distance3D(veh.location, bayLoc) <= 6.5) {
        const rider = this.getRiderPlayer(ent);
        this.ejectRiderIfAny(ent);
        try {
          ent.remove();
        } catch {
          return;
        }
        this.entityIdToVehicleId.delete(veh.entityId);
        veh.entityId = undefined;
        cyc.dockedVehicleId = veh.id;
        veh.dockedCyclopsId = cyc.id;
        this.saveAll();
        if (rider?.isValid) {
          this.enterCyclopsInterior(rider, cyc);
          rider.sendMessage(`§a[Bahía Cyclops]§r ${veh.name} acoplado automáticamente en el ${cyc.name}.`);
        }
        return;
      }
    }
  }

  private tickCyclopsSlow(
    cyc: PersistedVehicleRecord,
    _maxE: number,
    dtSeconds: number,
    now: number
  ): void {
    const hasEff = cyc.upgrades.includes(CYCLOPS_ENGINE_EFFICIENCY_ID);
    const rate = computeCyclopsEnergyRatePerSecond(
      cyc.speedMode,
      cyc.silentRunning,
      cyc.shieldActive,
      hasEff
    );
    if (rate > 0) {
      cyc.energy = Math.max(0, cyc.energy - rate * dtSeconds);
      if (cyc.energy <= 0) {
        cyc.speedMode = "off";
        cyc.silentRunning = false;
        cyc.shieldActive = false;
      }
    }

    // Regeneración del Overshield (1200) fuera de combate (>= 10 s sin daño y sin brechas externas)
    if (cyc.hullLeaks === 0 && cyc.overshield < VEHICLE_BASE_STATS.cyclops.overshieldMax && now - cyc.lastDamagedTick >= 200) {
      cyc.overshield = Math.min(VEHICLE_BASE_STATS.cyclops.overshieldMax, cyc.overshield + 20 * dtSeconds);
    }

    // Sobrecalentamiento en Ahead Flank -> riesgo progresivo de incendio en sala de motores
    if (cyc.speedMode === "flank") {
      cyc.engineHeat = Math.min(100, cyc.engineHeat + 7.5 * dtSeconds);
      if (cyc.engineHeat >= 100 && Math.random() < 0.35) {
        cyc.engineFires = Math.min(5, cyc.engineFires + 1);
        cyc.engineHeat = 65;
        this.notifyVehicleOccupant(
          cyc,
          `§c§l🔥 [CYCLOPS] ¡INCENDIO EN SALA DE MOTORES! (${cyc.engineFires}) Usa Extintor o Extinción de Incendios.`
        );
      }
    } else {
      cyc.engineHeat = Math.max(0, cyc.engineHeat - 5.0 * dtSeconds);
    }

    // Incendios activos dañan el casco y emiten partículas de fuego en la sala de motores
    if (cyc.engineFires > 0) {
      this.damageVehicleRecord(cyc, cyc.engineFires * 4 * dtSeconds, "fire");
      if (cyc.cyclopsSlotIndex !== undefined) {
        const o = getCyclopsInteriorOrigin(cyc.cyclopsSlotIndex);
        try {
          world.getDimension("minecraft:overworld").spawnParticle("minecraft:lava_particle", {
            x: o.x + 3.5,
            y: o.y + 1.5,
            z: o.z + 15.5,
          });
        } catch {
          // Ignorar
        }
      }
    }

    if (!this.vehicles.has(cyc.id)) return;
    // Recarga y reparación del vehículo acoplado en Bahía del Cyclops
    if (cyc.dockedVehicleId) {
      const docked = this.vehicles.get(cyc.dockedVehicleId);
      if (docked) {
        const dMaxE = computeVehicleMaxEnergy(docked.kind, docked.powerCells);
        if (docked.energy < dMaxE && cyc.energy > 10) {
          const xfer = Math.min(5 * dtSeconds, dMaxE - docked.energy, cyc.energy - 10);
          docked.energy += xfer;
          cyc.energy -= xfer;
        }
        const dMaxHp = VEHICLE_BASE_STATS[docked.kind].maxHp;
        if (cyc.upgrades.includes(CYCLOPS_DOCKING_REPAIR_ID) && docked.hp < dMaxHp && cyc.energy >= 10 + 0.5 * dtSeconds) {
          docked.hp = Math.min(dMaxHp, docked.hp + 4 * dtSeconds);
          cyc.energy -= 0.5 * dtSeconds;
        }
      }
    }
  }

  // ── DAÑO, REPARACIÓN Y HOOKS DE PELAGOSBRIDGE ───────────────────────────────

  private repairVehicleExternal(player: Player, veh: PersistedVehicleRecord, ent: Entity): void {
    const maxHull = VEHICLE_BASE_STATS[veh.kind].hullHpMax;
    if (veh.hp >= maxHull && veh.hullLeaks === 0) {
      player.onScreenDisplay.setActionBar(`§a[${veh.name}]§r Casco al 100% — no necesita reparaciones.`);
      return;
    }

    veh.hp = Math.min(maxHull, veh.hp + 30);
    if (veh.hullLeaks > 0) {
      veh.hullLeaks = Math.max(0, veh.hullLeaks - 1);
    }
    this.saveAll();

    try {
      ent.dimension.spawnParticle("minecraft:electric_spark_particle", {
        x: ent.location.x,
        y: ent.location.y + 1.2,
        z: ent.location.z,
      });
      player.playSound("random.anvil_use", { volume: 0.6, pitch: 1.35 });
    } catch {
      // Ignorar
    }
    player.onScreenDisplay.setActionBar(
      `§a[Reparando ${veh.name}]§r Casco: ${Math.round(veh.hp)}/${maxHull} HP${veh.hullLeaks > 0 ? ` · Brechas: ${veh.hullLeaks}` : ""}`
    );
  }

  private damageVehicleRecord(
    veh: PersistedVehicleRecord,
    rawAmount: number,
    kind: VehicleDamageKind | "crush" | "fire"
  ): void {
    if (rawAmount <= 0) return;
    veh.lastDamagedTick = system.currentTick;

    if (veh.kind === "cyclops") {
      const res = applyCyclopsHullDamage(veh.overshield, veh.hp, rawAmount, veh.shieldActive);
      if (res.blockedByShield) return;
      veh.overshield = res.nextOvershield;
      veh.hp = res.nextHullHp;
      if (res.openedBreach) {
        veh.hullLeaks = Math.min(6, veh.hullLeaks + 1);
        this.notifyVehicleOccupant(
          veh,
          `§c[CYCLOPS]§r ¡Brecha en el casco externo (${veh.hullLeaks})! Repara por fuera con \`pelagos:repair_tool\`.`
        );
      }
      if (veh.hp <= 0) {
        this.destroyVehicle(veh);
      }
      return;
    }

    const dmg = kind === "ram" ? computeHullCollisionDamage(rawAmount, veh.upgrades) : rawAmount;
    veh.hp = Math.max(0, veh.hp - dmg);
    if (veh.hp <= 0) {
      this.destroyVehicle(veh);
    }
  }

  private destroyVehicle(veh: PersistedVehicleRecord): void {
    // Expulsar ocupantes antes de destruir
    if (veh.kind === "cyclops") {
      for (const [pid, cid] of [...this.playerInsideCyclopsId.entries()]) {
        if (cid !== veh.id) continue;
        const p = world.getEntity(pid);
        if (p instanceof Player && p.isValid) {
          this.exitCyclopsInterior(p, veh);
          p.sendMessage(`§4§l[${veh.name}]§r ¡Casco colapsado! Abandona el submarino.`);
        }
      }
    } else if (veh.entityId) {
      const ent = world.getEntity(veh.entityId);
      const rider = this.getRiderPlayer(ent);
      this.ejectRiderIfAny(ent);
      rider?.sendMessage(`§4§l[${veh.name}]§r ¡Vehículo destruido por daño estructural!`);
    }

    if (veh.entityId) {
      const ent = world.getEntity(veh.entityId);
      this.entityIdToVehicleId.delete(veh.entityId);
      try {
        ent?.dimension.createExplosion(veh.location, 2.5, {
          breaksBlocks: false,
          causesFire: false,
          allowUnderwater: true,
        });
        ent?.remove();
      } catch {
        // Ignorar
      }
    }
    this.vehicles.delete(veh.id);
    this.saveAll();
  }

  // ── ADAPTADORES DE CONTRATO PELAGOSBRIDGE ───────────────────────────────────

  private resolvePlayerVehicleContext(player: Player): VehicleContext | undefined {
    const helm = this.cyclopsHelmSessions.get(player.id);
    if (helm) {
      const cyc = this.vehicles.get(helm.cyclopsId);
      if (cyc) return this.toVehicleContext(cyc);
    }

    const ridden = this.getRiddenVehicle(player);
    if (ridden) return this.toVehicleContext(ridden);

    const insideCycId = this.playerInsideCyclopsId.get(player.id);
    if (insideCycId) {
      const cyc = this.vehicles.get(insideCycId);
      if (cyc) return this.toVehicleContext(cyc);
    }
    return undefined;
  }

  private toVehicleContext(veh: PersistedVehicleRecord): VehicleContext {
    const isCyclops = veh.kind === "cyclops";
    const isPrawn = veh.kind === "prawn";
    return {
      kind: veh.kind,
      entityId: veh.entityId ?? veh.id,
      isImmuneToBrine: isPrawn || isCyclops,
      isImmuneToHeat: isPrawn || isCyclops,
      isImmuneToRadiation: isCyclops,
      providesOxygen: veh.energy > 0,
      isValidCheckpoint: isCyclops,
      respawnLocation:
        isCyclops && veh.cyclopsSlotIndex !== undefined
          ? {
              x: getCyclopsInteriorOrigin(veh.cyclopsSlotIndex).x + 3.5,
              y: getCyclopsInteriorOrigin(veh.cyclopsSlotIndex).y + 1.5,
              z: getCyclopsInteriorOrigin(veh.cyclopsSlotIndex).z + 9.5,
            }
          : undefined,
    };
  }

  private resolvePlayerCyclopsHabitat(player: Player): HabitatSafeContext | undefined {
    const cyc = this.findCyclopsByInteriorLocation(player.dimension.id, player.location);
    if (cyc) {
      this.playerInsideCyclopsId.set(player.id, cyc.id);
      return this.toCyclopsHabitatContext(cyc);
    }
    return undefined;
  }

  private toCyclopsHabitatContext(cyc: PersistedVehicleRecord): HabitatSafeContext {
    const o = getCyclopsInteriorOrigin(cyc.cyclopsSlotIndex ?? 0);
    return {
      kind: "cyclops",
      id: cyc.id,
      dimensionId: "minecraft:overworld",
      respawnLocation: { x: o.x + 3.5, y: o.y + 1.5, z: o.z + 9.5 },
      hasPower: cyc.energy > 0,
      isFlooded: false,
      isAboveWater: false,
    };
  }

  private computePlayerNoiseRadius(player: Player): number {
    const veh = this.getActivePlayerVehicleRecord(player);
    if (!veh) return player.isSneaking ? 8 : 18;
    if (veh.kind === "cyclops") {
      return computeCyclopsNoiseRadius(veh.speedMode, veh.silentRunning);
    }
    if (veh.kind === "seamoth") return veh.lightsOn ? 24 : 18;
    return 16; // P.R.A.W.N.
  }

  private handleBridgeVehicleDamage(
    player: Player,
    amount: number,
    kind: VehicleDamageKind
  ): boolean {
    const veh = this.getActivePlayerVehicleRecord(player);
    if (!veh) return false;
    if (kind === "emp") {
      veh.empDisabledUntilTick = Math.max(veh.empDisabledUntilTick, system.currentTick + 100);
      veh.shieldActive = false;
      return true;
    }
    // En agarre de Reaper, `amount` llega como porcentaje (40-60% Seamoth, 20-30% PRAWN)
    const scaledDmg =
      kind === "grab"
        ? (VEHICLE_BASE_STATS[veh.kind].maxHp * amount) / 100
        : amount;
    this.damageVehicleRecord(veh, scaledDmg, kind);
    this.saveAll();
    return true;
  }

  private handleBridgeLeviathanGrab(player: Player, req: LeviathanGrabRequest): boolean {
    const veh = this.getActivePlayerVehicleRecord(player);
    if (!veh || veh.kind === "cyclops") return false;
    if (this.isPlayerVehicleShieldActive(player)) {
      player.sendMessage("§b⚡ [Defensa Perimetral]§r ¡Escudo eléctrico repelió el agarre del Leviatán!");
      return false;
    }
    this.activeReaperGrabs.set(player.id, {
      vehicleId: veh.id,
      req,
      expiresAtTick: system.currentTick + 80,
    });
    return true;
  }

  private handleBridgeEjectPlayer(player: Player, allowCyclops = false): boolean {
    const veh = this.getActivePlayerVehicleRecord(player);
    if (!veh) return false;
    if (veh.kind === "cyclops" && !allowCyclops) {
      return false; // Regla estricta: Warper NUNCA expulsa del Cyclops
    }
    if (veh.kind === "cyclops") {
      this.exitCyclopsInterior(player, veh);
      return true;
    }
    const ent = veh.entityId ? world.getEntity(veh.entityId) : undefined;
    this.ejectRiderIfAny(ent);
    return true;
  }

  private isPlayerVehicleShieldActive(player: Player): boolean {
    const veh = this.getActivePlayerVehicleRecord(player);
    if (!veh) return false;
    if (veh.kind === "cyclops") return veh.shieldActive && veh.energy > 0;
    if (veh.kind === "seamoth") {
      return (this.perimeterDefenseActiveUntil.get(veh.id) ?? 0) > system.currentTick;
    }
    return false;
  }

  private handleBridgeDrainEnergy(vehicleEntityId: string, amount: number): boolean {
    const id = this.entityIdToVehicleId.get(vehicleEntityId) ?? vehicleEntityId;
    const veh = this.vehicles.get(id);
    if (!veh) return false;
    veh.energy = Math.max(0, veh.energy - Math.max(0, amount));
    return true;
  }

  // ── UTILIDADES DE REGISTRO, BÚSQUEDA Y PERSISTENCIA ─────────────────────────

  private createVehicleRecord(
    kind: VehicleKind,
    dimensionId: string,
    location: Vector3,
    entityId?: string
  ): PersistedVehicleRecord {
    const stats = VEHICLE_BASE_STATS[kind];
    const id = `veh_${kind}_${system.currentTick}_${Math.floor(Math.random() * 9999)}`;
    const cells: PowerCellKind[] = Array.from({ length: stats.cellSlots }, () => "standard");
    const rec: PersistedVehicleRecord = {
      id,
      kind,
      name: stats.displayName,
      dimensionId,
      location: { ...location },
      yawDeg: 0,
      entityId,
      hp: stats.hullHpMax,
      overshield: stats.overshieldMax,
      hullLeaks: 0,
      energy: computeVehicleMaxEnergy(kind, cells),
      powerCells: cells,
      upgrades: [],
      storage: [],
      lightsOn: true,
      empDisabledUntilTick: 0,
      lastDamagedTick: 0,
      armLeft: "claw",
      armRight: "claw",
      activeArmSide: "left",
      jumpJetFuel: 100,
      vortexTorpedoes: 0,
      gasTorpedoes: 0,
      cyclopsSlotIndex: kind === "cyclops" ? this.allocateNextCyclopsSlot() : undefined,
      cyclopsInteriorBuilt: false,
      speedMode: "off",
      silentRunning: false,
      shieldActive: false,
      cameraMode: "bridge",
      engineHeat: 0,
      engineFires: 0,
      decoyTubeCount: 1,
    };
    this.vehicles.set(id, rec);
    if (entityId) this.entityIdToVehicleId.set(entityId, id);
    this.saveAll();
    return rec;
  }

  private getOrAdoptVehicle(ent: Entity): PersistedVehicleRecord {
    const existingId = this.entityIdToVehicleId.get(ent.id);
    if (existingId && this.vehicles.has(existingId)) {
      return this.vehicles.get(existingId)!;
    }

    const kind: VehicleKind =
      ent.typeId === SEAMOTH_ENTITY_ID
        ? "seamoth"
        : ent.typeId === PRAWN_ENTITY_ID
          ? "prawn"
          : "cyclops";

    // Recuperar únicamente registros huérfanos. Dos vehículos cercanos no comparten inventario.
    for (const v of this.vehicles.values()) {
      if (v.entityId || v.kind !== kind || v.dockedCyclopsId || v.dimensionId !== ent.dimension.id) continue;
      if (distance3D(v.location, ent.location) <= 8) {
        v.entityId = ent.id;
        this.entityIdToVehicleId.set(ent.id, v.id);
        this.saveAll();
        return v;
      }
    }

    return this.createVehicleRecord(kind, ent.dimension.id, ent.location, ent.id);
  }

  private getRiddenEntity(player: Player): Entity | undefined {
    try {
      const riding = player.getComponent(EntityComponentTypes.Riding);
      const ent = riding?.entityRidingOn;
      if (!ent || !ent.isValid) return undefined;
      if (ent.typeId === SEAMOTH_ENTITY_ID || ent.typeId === PRAWN_ENTITY_ID) {
        return ent;
      }
    } catch {
      // Ignorar
    }
    return undefined;
  }

  private getRiddenVehicle(player: Player): PersistedVehicleRecord | undefined {
    const ent = this.getRiddenEntity(player);
    return ent ? this.getOrAdoptVehicle(ent) : undefined;
  }

  private getActivePlayerVehicleRecord(player: Player): PersistedVehicleRecord | undefined {
    const helm = this.cyclopsHelmSessions.get(player.id);
    if (helm) return this.vehicles.get(helm.cyclopsId);
    const ridden = this.getRiddenVehicle(player);
    if (ridden) return ridden;
    const inside = this.playerInsideCyclopsId.get(player.id);
    return inside ? this.vehicles.get(inside) : undefined;
  }

  private getRiderPlayer(ent: Entity | undefined): Player | undefined {
    if (!ent || !ent.isValid) return undefined;
    try {
      const riders = ent.getComponent(EntityComponentTypes.Rideable)?.getRiders() ?? [];
      return riders.find((r): r is Player => r instanceof Player && r.isValid);
    } catch {
      return undefined;
    }
  }

  private ejectRiderIfAny(ent: Entity | undefined): void {
    if (!ent || !ent.isValid) return;
    try {
      ent.getComponent(EntityComponentTypes.Rideable)?.ejectRiders();
    } catch {
      // Ignorar
    }
  }

  private isAnyCreativePilot(veh: PersistedVehicleRecord): boolean {
    if (veh.kind === "cyclops") {
      for (const [pid, cid] of this.playerInsideCyclopsId) {
        if (cid !== veh.id) continue;
        const p = world.getEntity(pid);
        if (p instanceof Player && p.isValid && this.gameModes.isCreative(p)) return true;
      }
      return false;
    }
    const ent = veh.entityId ? world.getEntity(veh.entityId) : undefined;
    const rider = this.getRiderPlayer(ent);
    return rider ? this.gameModes.isCreative(rider) : false;
  }

  private notifyVehicleOccupant(veh: PersistedVehicleRecord, message: string): void {
    if (veh.kind === "cyclops") {
      for (const [pid, cid] of this.playerInsideCyclopsId) {
        if (cid !== veh.id) continue;
        const p = world.getEntity(pid);
        if (p instanceof Player && p.isValid) p.sendMessage(message);
      }
      return;
    }
    const ent = veh.entityId ? world.getEntity(veh.entityId) : undefined;
    const rider = this.getRiderPlayer(ent);
    rider?.onScreenDisplay.setActionBar(message);
  }

  private findNearestVehicle(
    dimensionId: string,
    loc: Vector3,
    maxDist: number
  ): PersistedVehicleRecord | undefined {
    let best: PersistedVehicleRecord | undefined;
    let bestD = maxDist;
    for (const v of this.vehicles.values()) {
      if (v.dockedCyclopsId || v.dimensionId !== dimensionId) continue;
      const d = distance3D(v.location, loc);
      if (d <= bestD) {
        best = v;
        bestD = d;
      }
    }
    return best;
  }

  private findCyclopsByInteriorLocation(
    dimensionId: string,
    loc: Vector3
  ): PersistedVehicleRecord | undefined {
    if (dimensionId !== "minecraft:overworld" || loc.y < 274 || loc.y > 292) return undefined;
    for (const v of this.vehicles.values()) {
      if (v.kind !== "cyclops" || v.cyclopsSlotIndex === undefined) continue;
      const o = getCyclopsInteriorOrigin(v.cyclopsSlotIndex);
      if (
        loc.x >= o.x - 1 &&
        loc.x <= o.x + 8 &&
        loc.y >= o.y - 1 &&
        loc.y <= o.y + 7 &&
        loc.z >= o.z - 1 &&
        loc.z <= o.z + 20
      ) {
        return v;
      }
    }
    return undefined;
  }

  private allocateNextCyclopsSlot(): number {
    const used = new Set<number>();
    for (const v of this.vehicles.values()) {
      if (v.cyclopsSlotIndex !== undefined) used.add(v.cyclopsSlotIndex);
    }
    let idx = 0;
    while (used.has(idx)) idx++;
    return idx;
  }

  private applySubnauticaEntityDamage(
    target: Entity,
    subnauticaDmg: number,
    attacker?: Player,
    cause: EntityDamageCause = EntityDamageCause.entityAttack
  ): void {
    const health = target.getComponent(EntityComponentTypes.Health);
    if (!health || health.currentValue <= 0) return;
    const dmg =
      target instanceof Player
        ? Math.max(1, Math.round(subnauticaHpToEntityHp(subnauticaDmg, health.effectiveMax)))
        : Math.max(1, Math.round(subnauticaDmg));
    try {
      target.applyDamage(dmg, { cause, damagingEntity: attacker });
    } catch {
      // Ignorar
    }
  }

  private loadAll(): void {
    const rawV = loadShardedWorldString(VEHICLES_SHARD_PREFIX);
    if (rawV) {
      try {
        const list = JSON.parse(rawV) as PersistedVehicleRecord[];
        if (Array.isArray(list)) {
          for (const v of list) {
            if (!v?.id) continue;
            this.vehicles.set(v.id, v);
            if (v.entityId) this.entityIdToVehicleId.set(v.entityId, v.id);
          }
        }
      } catch {
        // Ignorar
      }
    }

    const rawM = loadShardedWorldString(MVB_SHARD_PREFIX);
    if (rawM) {
      try {
        const list = JSON.parse(rawM) as MvbRecord[];
        if (Array.isArray(list)) {
          for (const m of list) {
            if (!m?.id) continue;
            this.mvbs.set(m.id, m);
            if (m.entityId) this.mvbEntityToId.set(m.entityId, m.id);
          }
        }
      } catch {
        // Ignorar
      }
    }
  }

  private saveAll(): void {
    saveShardedWorldString(
      VEHICLES_SHARD_PREFIX,
      JSON.stringify(Array.from(this.vehicles.values()))
    );
    saveShardedWorldString(MVB_SHARD_PREFIX, JSON.stringify(Array.from(this.mvbs.values())));
  }
}
