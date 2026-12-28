import {
  type Dimension,
  EntityComponentTypes,
  EntityDamageCause,
  EquipmentSlot,
  ItemComponentTypes,
  type ItemCustomComponent,
  ItemStack,
  Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import {
  CREATURE_DECOY_ITEM_ID,
  FIRE_EXTINGUISHER_ITEM_ID,
  FIRST_AID_KIT_ITEM_ID,
  FLASHLIGHT_ITEM_ID,
  FLARE_ITEM_ID,
  LASER_CUTTER_ITEM_ID,
  THERMOBLADE_ITEM_ID,
} from "../config/gear.js";
import { PelagosBridge, type ActiveCreatureDecoy } from "../contracts/part1Bridge.js";
import { distance3D, normalizeVector3, subnauticaHpToEntityHp } from "../core/mathUtils.js";
import {
  getPlayerPelagosGear,
  isSurvivalLikeGameMode,
  isWaterLikeBlock,
  tryGetBlock,
} from "../core/playerContext.js";
import { CRASHFISH_ENTITY_ID, STALKER_ENTITY_ID } from "./fauna.js";
import type { GameModeManager } from "./gameModes.js";

export const FLASHLIGHT_COMPONENT_ID = "pelagos:flashlight_behavior";
export const FIRE_EXTINGUISHER_COMPONENT_ID = "pelagos:fire_extinguisher_behavior";
export const LASER_CUTTER_COMPONENT_ID = "pelagos:laser_cutter_behavior";
export const CREATURE_DECOY_COMPONENT_ID = "pelagos:creature_decoy_behavior";
export const FIRST_AID_KIT_COMPONENT_ID = "pelagos:first_aid_kit_behavior";
export const FLARE_THROW_COMPONENT_ID = "pelagos:flare_throw_behavior";

export const SEALED_DOOR_BLOCK_ID = "pelagos:sealed_door";
export const AURORA_FIRE_BLOCK_ID = "pelagos:aurora_fire";
export const CREATURE_DECOY_BLOCK_ID = "pelagos:creature_decoy_node";

// ── Constantes exactas Bloque 3 §4.2 ──────────────────────────────────────────
export const THERMOBLADE_BASE_SUBNAUTICA_DMG = 20;
export const THERMOBLADE_HEAT_SUBNAUTICA_DMG = 20; // Total 40 (ignorado por inmunes a calor en Parte 1)
export const FIRST_AID_KIT_HEAL_SUBNAUTICA_HP = 50;
/** Stillsuit: ~2 bolsas de Agua Recuperada (+20 Agua, -2 Comida) por día de 20 min = 1 cada 600 s. */
export const STILLSUIT_INTERVAL_SECONDS = 600;
const DECOY_DURATION_SECONDS = 45;
const THROWN_FLARE_DURATION_SECONDS = 180;
const LASER_CUT_REQUIRED_STEPS = 10; // 10 pasos = 100%

const STILLSUIT_ACC_PROP = "pelagos:stillsuit_acc_v1";

interface ActiveDecoyRuntime extends ActiveCreatureDecoy {
  remainingSeconds: number;
}

interface ActiveThrownFlare {
  readonly dimensionId: string;
  readonly location: Vector3;
  remainingSeconds: number;
}

/**
 * Fórmula pura de daño del Termocuchillo (Bloque 3 §4.2):
 *  - 20 daño base + 20 daño de calor = 40 daño total.
 *  - Si la criatura está registrada como inmune al calor en `PelagosBridge`
 *    (ej. Sea Dragon / Lava Lizard de Parte 1), ignora el +20 de calor.
 */
export function computeThermobladeDamage(targetTypeId: string): {
  base: number;
  thermal: number;
  total: number;
  heatIgnored: boolean;
} {
  const immune = PelagosBridge.isEntityHeatImmune(targetTypeId);
  const thermal = immune ? 0 : THERMOBLADE_HEAT_SUBNAUTICA_DMG;
  return {
    base: THERMOBLADE_BASE_SUBNAUTICA_DMG,
    thermal,
    total: THERMOBLADE_BASE_SUBNAUTICA_DMG + thermal,
    heatIgnored: immune,
  };
}

function mapEntityToCookedDrop(entityTypeId: string): string | undefined {
  switch (entityTypeId) {
    case "minecraft:cod":
      return "pelagos:cooked_peeper";
    case "minecraft:salmon":
      return "pelagos:cooked_reginald";
    case "minecraft:tropical_fish":
      return "pelagos:cooked_boomerang";
    case "minecraft:pufferfish":
      return "pelagos:cooked_bladderfish";
    default:
      return undefined;
  }
}

/**
 * Herramientas de Apoyo y Traje Stillsuit (Bloque 3 §4.2):
 *  - Termocuchillo (20 base + 20 calor; cocina peces al matar; flag térmico expuesto en PelagosBridge).
 *  - Linterna (consume batería lentamente e ilumina hacia donde mira el jugador).
 *  - Bengala lanzable (iluminación temporal bajo el agua al lanzar).
 *  - Extintor (apaga fuegos vanilla/Aurora y notifica a Parte 1 para futuros fuegos del Cyclops).
 *  - Cortador Láser (abre puertas selladas con progreso continuo consumiendo batería).
 *  - Stillsuit (~2 bolsas de Agua Recuperada por día de 20 min).
 *  - Señuelo de Criaturas (atrae fauna hostil y se expone vía PelagosBridge).
 *  - Botiquín (+50 HP instantáneo).
 */
export class SupportToolsSystem {
  private readonly flashlightsOn = new Set<string>();
  private readonly decoys = new Map<string, ActiveDecoyRuntime>();
  private readonly thrownFlares: ActiveThrownFlare[] = [];
  private readonly laserCutProgress = new Map<string, number>();
  private flashlightTickCounter = 0;
  private fastHandle: number | undefined;
  private slowHandle: number | undefined;

  constructor(private readonly gameModes: GameModeManager) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const flashlightComp: ItemCustomComponent = {
      onUse: (event) => {
        this.toggleFlashlight(event.source);
      },
    };

    const extinguisherComp: ItemCustomComponent = {
      onUse: (event) => {
        this.useFireExtinguisher(event.source);
      },
    };

    const laserComp: ItemCustomComponent = {
      onUse: (event) => {
        this.useLaserCutter(event.source);
      },
    };

    const decoyComp: ItemCustomComponent = {
      onUse: (event) => {
        this.deployCreatureDecoy(event.source);
      },
    };

    const medkitComp: ItemCustomComponent = {
      onUse: (event) => {
        this.useFirstAidKit(event.source);
      },
    };

    const flareThrowComp: ItemCustomComponent = {
      onUse: (event) => {
        // Agachado + usar lanza la bengala iluminada temporalmente hacia adelante en el agua
        if (event.source.isSneaking) {
          this.throwFlare(event.source);
        }
      },
    };

    startupEvent.itemComponentRegistry.registerCustomComponent(
      FLASHLIGHT_COMPONENT_ID,
      flashlightComp
    );
    startupEvent.itemComponentRegistry.registerCustomComponent(
      FIRE_EXTINGUISHER_COMPONENT_ID,
      extinguisherComp
    );
    startupEvent.itemComponentRegistry.registerCustomComponent(
      LASER_CUTTER_COMPONENT_ID,
      laserComp
    );
    startupEvent.itemComponentRegistry.registerCustomComponent(
      CREATURE_DECOY_COMPONENT_ID,
      decoyComp
    );
    startupEvent.itemComponentRegistry.registerCustomComponent(
      FIRST_AID_KIT_COMPONENT_ID,
      medkitComp
    );
    startupEvent.itemComponentRegistry.registerCustomComponent(
      FLARE_THROW_COMPONENT_ID,
      flareThrowComp
    );
  }

  public init(): void {
    PelagosBridge.setDecoyProvider(() => Array.from(this.decoys.values()));
    PelagosBridge.registerLightSourceProvider(() => {
      const sources: { id: string; dimensionId: string; location: Vector3; radius: number }[] = [];
      for (const playerId of this.flashlightsOn) {
        const ent = world.getEntity(playerId);
        if (ent && ent.isValid) {
          sources.push({
            id: `flashlight:${playerId}`,
            dimensionId: ent.dimension.id,
            location: ent.location,
            radius: 18,
          });
        }
      }
      for (const flare of this.thrownFlares) {
        sources.push({
          id: `flare:${flare.location.x},${flare.location.y},${flare.location.z}`,
          dimensionId: flare.dimensionId,
          location: flare.location,
          radius: 18,
        });
      }
      return sources;
    });

    // Termocuchillo: daño 20 base + 20 calor + cocina instantánea de peces
    world.afterEvents.entityHitEntity.subscribe((event) => {
      if (!(event.damagingEntity instanceof Player)) return;
      const attacker = event.damagingEntity;
      const target = event.hitEntity;
      if (!target.isValid) return;

      const eq = attacker.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId !== THERMOBLADE_ITEM_ID) return;

      const dmgInfo = computeThermobladeDamage(target.typeId);
      PelagosBridge.recordThermalAttack({
        attackerId: attacker.id,
        targetId: target.id,
        targetTypeId: target.typeId,
        baseDamage: dmgInfo.base,
        thermalDamage: dmgInfo.thermal,
        isThermal: true,
      });

      const health = target.getComponent(EntityComponentTypes.Health);
      const bonusSubnautica = dmgInfo.thermal;
      if (health && bonusSubnautica > 0 && health.currentValue > 0) {
        const extraMc = Math.max(1, Math.round(subnauticaHpToEntityHp(bonusSubnautica, health.effectiveMax)));
        try {
          target.applyDamage(extraMc, { cause: EntityDamageCause.fire, damagingEntity: attacker });
        } catch {
          // Ignorar
        }
      }

      try {
        target.dimension.spawnParticle("minecraft:basic_flame_particle", {
          x: target.location.x,
          y: target.location.y + 0.5,
          z: target.location.z,
        });
        attacker.playSound("random.fizz", { volume: 0.45, pitch: 1.4 });
      } catch {
        // Ignorar
      }
    });

    world.afterEvents.entityDie.subscribe((event) => {
      const killer = event.damageSource.damagingEntity;
      if (!(killer instanceof Player)) return;
      const eq = killer.getComponent(EntityComponentTypes.Equippable);
      if (eq?.getEquipment(EquipmentSlot.Mainhand)?.typeId !== THERMOBLADE_ITEM_ID) return;

      const cookedDrop = mapEntityToCookedDrop(event.deadEntity.typeId);
      if (!cookedDrop) return;
      try {
        event.deadEntity.dimension.spawnItem(new ItemStack(cookedDrop, 1), event.deadEntity.location);
      } catch {
        // Ignorar
      }
    });

    // Tick rápido (0.5 s): linterna y atracción de señuelos
    this.fastHandle = system.runInterval(() => {
      this.tickFlashlights();
      this.tickDecoys(0.5);
    }, 10);

    // Tick lento (2 s): Stillsuit y bengalas lanzadas temporales
    this.slowHandle = system.runInterval(() => {
      this.tickStillsuit(2);
      this.tickThrownFlares(2);
    }, 40);
  }

  public dispose(): void {
    if (this.fastHandle !== undefined) system.clearRun(this.fastHandle);
    if (this.slowHandle !== undefined) system.clearRun(this.slowHandle);
    this.fastHandle = undefined;
    this.slowHandle = undefined;
    this.flashlightsOn.clear();
  }

  public removePlayerById(playerId: string): void {
    this.flashlightsOn.delete(playerId);
  }

  // ── 1. Botiquín (+50 HP instantáneo) ───────────────────────────────────────
  private useFirstAidKit(player: Player): void {
    const health = player.getComponent(EntityComponentTypes.Health);
    if (!health) return;
    if (health.currentValue >= health.effectiveMax) {
      player.sendMessage("§7[BOTIQUÍN]§r Tu salud ya está al máximo.");
      return;
    }

    const healMc = subnauticaHpToEntityHp(FIRST_AID_KIT_HEAL_SUBNAUTICA_HP, health.effectiveMax);
    const nextHp = Math.min(health.effectiveMax, health.currentValue + healMc);
    health.setCurrentValue(nextHp);

    if (isSurvivalLikeGameMode(player)) {
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId === FIRST_AID_KIT_ITEM_ID) {
        if (held.amount <= 1) eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
        else {
          held.amount -= 1;
          eq!.setEquipment(EquipmentSlot.Mainhand, held);
        }
      }
    }

    try {
      player.playSound("random.levelup", { volume: 0.55, pitch: 1.5 });
      player.dimension.spawnParticle("minecraft:heart_particle", {
        x: player.location.x,
        y: player.location.y + 1.4,
        z: player.location.z,
      });
    } catch {
      // Ignorar
    }
    player.sendMessage("§a[BOTIQUÍN]§r +50 HP restaurados al instante.");
  }

  // ── 2. Linterna ────────────────────────────────────────────────────────────
  private toggleFlashlight(player: Player): void {
    if (this.flashlightsOn.has(player.id)) {
      this.flashlightsOn.delete(player.id);
      this.clearFlashlightVision(player);
      player.sendMessage("§7[LINTERNA]§r Apagada.");
    } else {
      this.flashlightsOn.add(player.id);
      player.sendMessage("§e[LINTERNA]§r Encendida.");
    }
    try {
      player.playSound("random.click", { volume: 0.5, pitch: 1.3 });
    } catch {
      // Ignorar
    }
  }

  private tickFlashlights(): void {
    this.flashlightTickCounter++;
    const consumeBatteryNow = this.flashlightTickCounter % 8 === 0; // 1 punto cada 4 s

    for (const playerId of [...this.flashlightsOn]) {
      const ent = world.getEntity(playerId);
      if (!ent || !ent.isValid) {
        this.flashlightsOn.delete(playerId);
        continue;
      }
      const player = ent as Player;
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (!held || held.typeId !== FLASHLIGHT_ITEM_ID) {
        this.clearFlashlightVision(player);
        continue;
      }

      if (consumeBatteryNow && isSurvivalLikeGameMode(player) && !this.gameModes.isCreative(player)) {
        const dur = held.getComponent(ItemComponentTypes.Durability);
        if (dur) {
          if (dur.damage + 1 >= dur.maxDurability) {
            this.flashlightsOn.delete(player.id);
            this.clearFlashlightVision(player);
            player.sendMessage("§e[LINTERNA]§r Batería agotada. Recárgala con Aletas de Carga.");
            continue;
          }
          dur.damage += 1;
          eq!.setEquipment(EquipmentSlot.Mainhand, held);
        }
      }

      // Haz direccional ligero de partículas + visión nocturna suave (0 light_block lag)
      const head = player.getHeadLocation();
      const view = player.getViewDirection();
      for (const dist of [2.5, 5.0, 8.0]) {
        try {
          player.dimension.spawnParticle("minecraft:endrod", {
            x: head.x + view.x * dist,
            y: head.y + view.y * dist,
            z: head.z + view.z * dist,
          });
        } catch {
          // Ignorar
        }
      }
      try {
        player.addEffect("night_vision", 35, { amplifier: 0, showParticles: false });
      } catch {
        // Ignorar
      }
    }
  }

  private clearFlashlightVision(player: Player): void {
    try {
      const nv = player.getEffect("night_vision");
      if (nv && nv.duration <= 45) {
        player.removeEffect("night_vision");
      }
    } catch {
      // Ignorar
    }
  }

  // ── 3. Bengala lanzable (iluminación temporal bajo agua) ───────────────────
  private throwFlare(player: Player): void {
    const head = player.getHeadLocation();
    const view = player.getViewDirection();
    let placedPos: Vector3 | undefined;

    for (let step = 4; step >= 1; step--) {
      const candidate: Vector3 = {
        x: Math.floor(head.x + view.x * step),
        y: Math.floor(head.y + view.y * step),
        z: Math.floor(head.z + view.z * step),
      };
      const blk = tryGetBlock(player.dimension, candidate);
      if (blk && (isWaterLikeBlock(blk) || blk.typeId === "minecraft:air")) {
        const wasWater = isWaterLikeBlock(blk);
        try {
          blk.setType(FLARE_ITEM_ID);
          if (wasWater) blk.setWaterlogged(true);
          placedPos = candidate;
          break;
        } catch {
          // Reintentar más cerca
        }
      }
    }

    if (!placedPos) return;

    if (isSurvivalLikeGameMode(player)) {
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId === FLARE_ITEM_ID) {
        if (held.amount <= 1) eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
        else {
          held.amount -= 1;
          eq!.setEquipment(EquipmentSlot.Mainhand, held);
        }
      }
    }

    this.thrownFlares.push({
      dimensionId: player.dimension.id,
      location: placedPos,
      remainingSeconds: THROWN_FLARE_DURATION_SECONDS,
    });
    try {
      player.playSound("random.fizz", { volume: 0.6, pitch: 1.3 });
    } catch {
      // Ignorar
    }
    player.sendMessage("§e[BENGALA]§r Bengala lanzada (iluminación temporal por 3 min).");
  }

  private tickThrownFlares(dtSeconds: number): void {
    for (let i = this.thrownFlares.length - 1; i >= 0; i--) {
      const f = this.thrownFlares[i]!;
      f.remainingSeconds -= dtSeconds;
      if (f.remainingSeconds <= 0) {
        try {
          const dim = world.getDimension(f.dimensionId);
          const blk = tryGetBlock(dim, f.location);
          if (blk?.typeId === FLARE_ITEM_ID) {
            blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
          }
        } catch {
          // Ignorar
        }
        this.thrownFlares.splice(i, 1);
      }
    }
  }

  // ── 4. Extintor ────────────────────────────────────────────────────────────
  private useFireExtinguisher(player: Player): void {
    const head = player.getHeadLocation();
    const view = player.getViewDirection();
    let extinguished = 0;

    for (let step = 1; step <= 5; step++) {
      const cx = Math.floor(head.x + view.x * step);
      const cy = Math.floor(head.y + view.y * step);
      const cz = Math.floor(head.z + view.z * step);

      try {
        player.dimension.spawnParticle("minecraft:basic_smoke_particle", {
          x: head.x + view.x * step,
          y: head.y + view.y * step,
          z: head.z + view.z * step,
        });
      } catch {
        // Ignorar
      }

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            const blk = tryGetBlock(player.dimension, { x: cx + dx, y: cy + dy, z: cz + dz });
            if (!blk) continue;
            if (
              blk.typeId === "minecraft:fire" ||
              blk.typeId === "minecraft:soul_fire" ||
              blk.typeId === AURORA_FIRE_BLOCK_ID
            ) {
              try {
                blk.setType("minecraft:air");
                extinguished++;
              } catch {
                // Ignorar
              }
            }
          }
        }
      }
    }

    // Notificar a Parte 1 (ej. futuros incendios dentro del Cyclops)
    extinguished += PelagosBridge.broadcastFireExtinguish(player.dimension.id, player.location, 6);

    try {
      player.playSound("random.fizz", { volume: 0.7, pitch: 0.75 });
    } catch {
      // Ignorar
    }

    if (extinguished > 0) {
      player.sendMessage(`§b[EXTINTOR]§r Apagados §f${extinguished}§b foco(s) de incendio.`);
    }
  }

  // ── 5. Cortador Láser (Puertas selladas de naufragios / Aurora) ────────────
  private useLaserCutter(player: Player): void {
    const hit = player.getBlockFromViewDirection({ maxDistance: 5, includeLiquidBlocks: false });
    const blk = hit?.block;
    if (!blk || blk.typeId !== SEALED_DOOR_BLOCK_ID) {
      player.sendMessage("§e[CORTADOR LÁSER]§r Apunta a una Puerta Sellada (`pelagos:sealed_door`) para cortarla.");
      return;
    }

    const eq = player.getComponent(EntityComponentTypes.Equippable);
    const held = eq?.getEquipment(EquipmentSlot.Mainhand);
    if (held && held.typeId === LASER_CUTTER_ITEM_ID && isSurvivalLikeGameMode(player) && !this.gameModes.isCreative(player)) {
      const dur = held.getComponent(ItemComponentTypes.Durability);
      if (dur) {
        if (dur.damage + 2 >= dur.maxDurability) {
          player.sendMessage("§c[CORTADOR LÁSER]§r Batería agotada.");
          return;
        }
        dur.damage += 2;
        eq!.setEquipment(EquipmentSlot.Mainhand, held);
      }
    }

    const key = `${blk.dimension.id}:${blk.x},${blk.y},${blk.z}`;
    const nextSteps = (this.laserCutProgress.get(key) ?? 0) + 1;
    const pct = Math.min(100, Math.round((nextSteps / LASER_CUT_REQUIRED_STEPS) * 100));

    try {
      blk.dimension.spawnParticle("minecraft:lava_particle", blk.center());
      player.playSound("random.fizz", { volume: 0.65, pitch: 1.65 });
    } catch {
      // Ignorar
    }

    if (nextSteps < LASER_CUT_REQUIRED_STEPS) {
      this.laserCutProgress.set(key, nextSteps);
      player.onScreenDisplay.setActionBar(`§6Cortando puerta sellada: §e${pct}%`);
      return;
    }

    this.laserCutProgress.delete(key);
    try {
      blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
      player.playSound("random.anvil_land", { volume: 0.55, pitch: 1.2 });
    } catch {
      // Ignorar
    }
    player.sendMessage("§a[CORTADOR LÁSER]§r ¡Puerta sellada abierta (100%)!");
  }

  // ── 6. Stillsuit (~2 bolsas de Agua Recuperada por día de 20 min) ──────────
  private tickStillsuit(dtSeconds: number): void {
    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;
      const gear = getPlayerPelagosGear(player);
      if (!gear.hasStillsuit) continue;

      const prevRaw = player.getDynamicProperty(STILLSUIT_ACC_PROP);
      let acc = typeof prevRaw === "number" ? prevRaw : 0;
      acc += dtSeconds;

      if (acc >= STILLSUIT_INTERVAL_SECONDS) {
        const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
        if (inv && inv.emptySlotsCount > 0) {
          acc -= STILLSUIT_INTERVAL_SECONDS;
          inv.addItem(new ItemStack("pelagos:reclaimed_water", 1));
          player.sendMessage(
            "§b[STILLSUIT]§r Bolsa de §fAgua Recuperada (+20 Agua, -2 Comida)§b añadida al inventario."
          );
          try {
            player.playSound("random.pop", { volume: 0.4, pitch: 1.3 });
          } catch {
            // Ignorar
          }
        } else {
          // Esperar a que haya hueco en el inventario
          acc = STILLSUIT_INTERVAL_SECONDS;
        }
      }

      try {
        player.setDynamicProperty(STILLSUIT_ACC_PROP, acc);
      } catch {
        // Ignorar
      }
    }
  }

  /**
   * Hook público para que el Tubo de Señuelos del Cyclops (Parte 1C) lance
   * un Señuelo de Criaturas activo registrado en `PelagosBridge.getActiveDecoys()`.
   */
  public spawnDecoyAt(dimension: Dimension, location: Vector3, radius = 36): boolean {
    const pos: Vector3 = {
      x: Math.floor(location.x),
      y: Math.floor(location.y),
      z: Math.floor(location.z),
    };
    const blk = tryGetBlock(dimension, pos);
    const isWater = isWaterLikeBlock(blk);
    if (blk && (isWater || blk.typeId === "minecraft:air")) {
      try {
        blk.setType(CREATURE_DECOY_BLOCK_ID);
        if (isWater) blk.setWaterlogged(true);
      } catch {
        // Seguir registrando el señuelo incluso si el bloque está ocupado
      }
    }
    const id = `${dimension.id}:${pos.x},${pos.y},${pos.z}`;
    this.decoys.set(id, {
      id,
      dimensionId: dimension.id,
      location: { x: pos.x + 0.5, y: pos.y + 0.5, z: pos.z + 0.5 },
      radius,
      remainingSeconds: DECOY_DURATION_SECONDS,
    });
    return true;
  }

  // ── 7. Señuelo de Criaturas ────────────────────────────────────────────────
  private deployCreatureDecoy(player: Player): void {
    const head = player.getHeadLocation();
    const view = player.getViewDirection();
    const pos: Vector3 = {
      x: Math.floor(head.x + view.x * 2.5),
      y: Math.floor(head.y + view.y * 1.5),
      z: Math.floor(head.z + view.z * 2.5),
    };
    const blk = tryGetBlock(player.dimension, pos);
    const isWater = isWaterLikeBlock(blk);
    if (!blk || (!isWater && blk.typeId !== "minecraft:air")) {
      player.sendMessage("§e[SEÑUELO]§r Apunta a agua libre para desplegar el Señuelo de Criaturas.");
      return;
    }

    try {
      blk.setType(CREATURE_DECOY_BLOCK_ID);
      if (isWater) blk.setWaterlogged(true);
    } catch {
      return;
    }

    if (isSurvivalLikeGameMode(player)) {
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId === CREATURE_DECOY_ITEM_ID) {
        if (held.amount <= 1) eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
        else {
          held.amount -= 1;
          eq!.setEquipment(EquipmentSlot.Mainhand, held);
        }
      }
    }

    const id = `${player.dimension.id}:${pos.x},${pos.y},${pos.z}`;
    this.decoys.set(id, {
      id,
      dimensionId: player.dimension.id,
      location: { x: pos.x + 0.5, y: pos.y + 0.5, z: pos.z + 0.5 },
      radius: 20,
      remainingSeconds: DECOY_DURATION_SECONDS,
    });

    try {
      player.playSound("note.bell", { volume: 0.7, pitch: 1.5 });
    } catch {
      // Ignorar
    }
    player.sendMessage("§b[SEÑUELO]§r Señuelo de Criaturas activo (45 s) — atrayendo fauna hostil.");
  }

  private tickDecoys(dtSeconds: number): void {
    for (const [id, decoy] of this.decoys) {
      decoy.remainingSeconds -= dtSeconds;
      let dim;
      try {
        dim = world.getDimension(decoy.dimensionId);
      } catch {
        continue;
      }

      if (decoy.remainingSeconds <= 0) {
        const blk = tryGetBlock(dim, decoy.location);
        if (blk?.typeId === CREATURE_DECOY_BLOCK_ID) {
          try {
            blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
          } catch {
            // Ignorar
          }
        }
        this.decoys.delete(id);
        continue;
      }

      try {
        dim.spawnParticle("minecraft:endrod", decoy.location);
        const nearby = dim.getEntities({
          location: decoy.location,
          maxDistance: decoy.radius,
        });
        for (const ent of nearby) {
          if (ent.typeId !== CRASHFISH_ENTITY_ID && ent.typeId !== STALKER_ENTITY_ID) continue;
          const dist = distance3D(ent.location, decoy.location);
          if (dist < 1.5) continue;
          const dir = normalizeVector3({
            x: decoy.location.x - ent.location.x,
            y: decoy.location.y - ent.location.y,
            z: decoy.location.z - ent.location.z,
          });
          ent.applyImpulse({ x: dir.x * 0.25, y: dir.y * 0.15, z: dir.z * 0.25 });
        }
      } catch {
        // Ignorar
      }
    }
  }
}
