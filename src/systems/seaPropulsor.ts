import {
  EntityComponentTypes,
  EquipmentSlot,
  ItemComponentTypes,
  type ItemCustomComponent,
  type Player,
  type StartupEvent,
  system,
  world,
} from "@minecraft/server";
import { SEA_PROPULSOR_ITEM_ID } from "../config/gear.js";
import { SEA_LEVEL_Y } from "../config/zones.js";
import { clamp } from "../core/mathUtils.js";
import {
  isSurvivalLikeGameMode,
  isWaterLikeBlock,
  tryGetBlock,
} from "../core/playerContext.js";
import { HYDRO_SPEED, type HydrodynamicsSystem } from "./hydrodynamics.js";

export const SEA_PROPULSOR_COMPONENT_ID = "pelagos:sea_propulsor_behavior";

const PULSE_INTERVAL_TICKS = 4;
const PULSES_PER_ACTIVATION = 5; // 5 pulsos * 4 ticks = 1.0s de planeo fluido por activación
const HORIZONTAL_THRUST = 0.62;
const VERTICAL_THRUST_FACTOR = 0.44;
const MAX_VERTICAL_THRUST = 0.4;
const SURFACE_MAX_UPWARD_THRUST = 0.08;

interface ActivePropulsionState {
  remainingPulses: number;
  pulseIndex: number;
}

/**
 * Sistema del Impulsor Manual Submarino (`pelagos:sea_propulsor`).
 * Ofrece propulsión 3D suave bajo el agua (sin empujes bruscos al rozar la superficie),
 * estela ligera de burbujas, sonido de turbina y desgaste moderado de durabilidad.
 */
export class SeaPropulsorSystem {
  private readonly activePlayers = new Map<string, ActivePropulsionState>();
  private runHandle: number | undefined;

  constructor(private readonly hydro?: HydrodynamicsSystem) {}

  public registerComponent(startupEvent: StartupEvent): void {
    const component: ItemCustomComponent = {
      onUse: (event) => {
        this.handleUse(event.source);
      },
    };

    startupEvent.itemComponentRegistry.registerCustomComponent(
      SEA_PROPULSOR_COMPONENT_ID,
      component
    );
  }

  public init(): void {
    if (this.runHandle !== undefined) {
      return;
    }

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, PULSE_INTERVAL_TICKS);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.activePlayers.clear();
  }

  public removePlayerById(playerId: string): void {
    this.activePlayers.delete(playerId);
  }

  private handleUse(player: Player): void {
    if (!player.isValid) {
      return;
    }

    if (!player.isInWater) {
      try {
        player.playSound("random.click", { volume: 0.35, pitch: 0.7 });
        player.onScreenDisplay.setActionBar("§eImpulsor Manual: úsalo sumergido bajo el agua");
      } catch {
        // Ignorar
      }
      return;
    }

    const worn = this.consumeDurability(player);
    if (!worn) {
      return;
    }

    // Activar o extender el flujo de propulsión continua sin tirones
    this.activePlayers.set(player.id, {
      remainingPulses: PULSES_PER_ACTIVATION - 1,
      pulseIndex: 1,
    });

    this.applyPropulsionPulse(player, true);
  }

  private tick(): void {
    if (this.activePlayers.size === 0) {
      return;
    }

    for (const [playerId, state] of this.activePlayers) {
      const player = world.getEntity(playerId);
      if (!player || !player.isValid || !("getViewDirection" in player)) {
        this.activePlayers.delete(playerId);
        continue;
      }

      const typedPlayer = player as Player;
      if (!typedPlayer.isInWater || !this.isHoldingPropulsor(typedPlayer)) {
        this.activePlayers.delete(playerId);
        continue;
      }

      this.applyPropulsionPulse(typedPlayer, state.pulseIndex % 2 === 0);
      state.pulseIndex++;
      state.remainingPulses--;

      if (state.remainingPulses <= 0) {
        this.activePlayers.delete(playerId);
      }
    }
  }

  private applyPropulsionPulse(player: Player, playAudio: boolean): void {
    const dir = player.getViewDirection();
    const headLoc = player.getHeadLocation();
    const aboveHead = tryGetBlock(player.dimension, {
      x: headLoc.x,
      y: headLoc.y + 0.9,
      z: headLoc.z,
    });

    // Evitar catapultar al jugador fuera del agua al acercarse a la superficie
    const nearSurface =
      headLoc.y >= SEA_LEVEL_Y - 0.6 || !isWaterLikeBlock(aboveHead);

    const speedRatio = this.hydro
      ? clamp(
          this.hydro.computeForPlayer(player) / HYDRO_SPEED.SEAGLIDE_BASE_MPS,
          0.5,
          1.15
        )
      : 1;

    let horizontalScale = HORIZONTAL_THRUST * speedRatio;
    let verticalStrength = Math.max(
      -MAX_VERTICAL_THRUST,
      Math.min(MAX_VERTICAL_THRUST, dir.y * VERTICAL_THRUST_FACTOR)
    );

    if (nearSurface && dir.y > 0) {
      horizontalScale = 0.48;
      verticalStrength = Math.min(verticalStrength, SURFACE_MAX_UPWARD_THRUST);
    }

    try {
      player.applyKnockback(
        {
          x: dir.x * horizontalScale,
          z: dir.z * horizontalScale,
        },
        verticalStrength
      );
    } catch {
      // Ignorar si la entidad cambió de estado
    }

    // Estela ligera de burbujas detrás del jugador
    const trailPos = {
      x: player.location.x - dir.x * 0.65,
      y: player.location.y + 0.75 - dir.y * 0.4,
      z: player.location.z - dir.z * 0.65,
    };

    try {
      player.dimension.spawnParticle("minecraft:bubble_column_up_particle", trailPos);
      player.dimension.spawnParticle("minecraft:water_splash_particle", {
        x: trailPos.x + (Math.random() - 0.5) * 0.25,
        y: trailPos.y + (Math.random() - 0.5) * 0.2,
        z: trailPos.z + (Math.random() - 0.5) * 0.25,
      });
    } catch {
      // Ignorar en bordes de chunk
    }

    if (playAudio) {
      try {
        player.playSound("bubble.pop", { volume: 0.42, pitch: 0.85 });
        player.playSound("ambient.underwater.enter", { volume: 0.22, pitch: 1.55 });
      } catch {
        // Ignorar si falla audio
      }
    }
  }

  private isHoldingPropulsor(player: Player): boolean {
    const equippable = player.getComponent(EntityComponentTypes.Equippable);
    if (!equippable) {
      return false;
    }
    const main = equippable.getEquipment(EquipmentSlot.Mainhand);
    if (main?.typeId === SEA_PROPULSOR_ITEM_ID) {
      return true;
    }
    const off = equippable.getEquipment(EquipmentSlot.Offhand);
    return off?.typeId === SEA_PROPULSOR_ITEM_ID;
  }

  private consumeDurability(player: Player): boolean {
    if (!isSurvivalLikeGameMode(player)) {
      return true;
    }

    const equippable = player.getComponent(EntityComponentTypes.Equippable);
    if (!equippable) {
      return false;
    }

    let targetSlot: EquipmentSlot | undefined;
    let stack = equippable.getEquipment(EquipmentSlot.Mainhand);
    if (stack?.typeId === SEA_PROPULSOR_ITEM_ID) {
      targetSlot = EquipmentSlot.Mainhand;
    } else {
      stack = equippable.getEquipment(EquipmentSlot.Offhand);
      if (stack?.typeId === SEA_PROPULSOR_ITEM_ID) {
        targetSlot = EquipmentSlot.Offhand;
      }
    }

    if (!stack || !targetSlot) {
      return false;
    }

    const durability = stack.getComponent(ItemComponentTypes.Durability);
    if (!durability) {
      return true;
    }

    const nextDamage = durability.damage + 1;
    if (nextDamage >= durability.maxDurability) {
      equippable.setEquipment(targetSlot, undefined);
      this.activePlayers.delete(player.id);
      try {
        player.playSound("random.break", { volume: 0.75, pitch: 0.95 });
        player.sendMessage(
          "§e[PELAGOS]§r Tu §bImpulsor Manual§r se agotó y se rompió (repáralo antes con cobre o plata)."
        );
      } catch {
        // Ignorar
      }
      return false;
    }

    durability.damage = nextDamage;
    equippable.setEquipment(targetSlot, stack);
    return true;
  }
}
