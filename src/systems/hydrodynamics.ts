import {
  EntityComponentTypes,
  EquipmentSlot,
  ItemComponentTypes,
  type Player,
  system,
  world,
} from "@minecraft/server";
import {
  OXYGEN_TANK_UHC_ITEM_ID,
  RECHARGEABLE_TOOL_IDS,
} from "../config/gear.js";
import { clamp } from "../core/mathUtils.js";
import {
  type PlayerPelagosGear,
  type PlayerSubmersionInfo,
  getPlayerPelagosGear,
  getPlayerSubmersionInfo,
} from "../core/playerContext.js";

/**
 * Constantes exactas de Hidrodinámica (Parte 2 §1.4).
 */
export const HYDRO_SPEED = {
  SWIM_BASE_MPS: 5.75,
  SURFACE_BASE_MPS: 6.15,
  WALK_BASE_MPS: 3.5,
  SPRINT_BASE_MPS: 7.0,
  MIN_FLOOR_MPS: 1.9,
  HELD_TOOL_PENALTY_MPS: -0.75,
  REINFORCED_SUIT_PENALTY_MPS: -0.75,
  EXTRA_UHC_INVENTORY_PENALTY_MPS: -0.95,
  SEAGLIDE_BASE_MPS: 11.0,
  SEAGLIDE_UHC_PENALTY_MPS: -0.2, // 11.00 -> 10.80 m/s con UHC equipado
  SEAGLIDE_REINFORCED_PENALTY_MPS: -0.45, // 11.00 -> 10.55 m/s con Traje Reforzado
  SWIM_CHARGE_MIN_SPEED_MPS: 2.0,
} as const;

export interface HydroSpeedInput {
  readonly inWater: boolean;
  readonly atSurface: boolean;
  readonly isSprinting: boolean;
  readonly finsDeltaMps: number;
  readonly equippedTankId?: string;
  readonly equippedTankDeltaMps: number;
  readonly extraUhcInInventory: number;
  readonly holdingSeaglide: boolean;
  readonly holdingPenaltyTool: boolean;
  readonly hasReinforcedSuit: boolean;
}

/**
 * Fórmula pura y determinista de velocidades compuestas (Parte 2 §1.4).
 * Exportada para uso en runtime y pruebas unitarias.
 */
export function computeCompositeSpeedMps(input: HydroSpeedInput): number {
  if (!input.inWater) {
    // En tierra: caminar 3.50 m/s | correr 7.00 m/s
    let landSpeed = input.isSprinting ? HYDRO_SPEED.SPRINT_BASE_MPS : HYDRO_SPEED.WALK_BASE_MPS;
    if (input.hasReinforcedSuit) {
      landSpeed += HYDRO_SPEED.REINFORCED_SUIT_PENALTY_MPS * 0.5;
    }
    return Math.max(HYDRO_SPEED.MIN_FLOOR_MPS, Math.round(landSpeed * 100) / 100);
  }

  // Seaglide sobrescribe a 11.00 m/s base (10.80 con UHC; 10.55 con Reforzado)
  if (input.holdingSeaglide) {
    let glideSpeed: number = HYDRO_SPEED.SEAGLIDE_BASE_MPS;
    if (input.equippedTankId === OXYGEN_TANK_UHC_ITEM_ID) {
      glideSpeed += HYDRO_SPEED.SEAGLIDE_UHC_PENALTY_MPS;
    }
    if (input.hasReinforcedSuit) {
      glideSpeed += HYDRO_SPEED.SEAGLIDE_REINFORCED_PENALTY_MPS;
    }
    if (input.extraUhcInInventory > 0) {
      glideSpeed += input.extraUhcInInventory * HYDRO_SPEED.EXTRA_UHC_INVENTORY_PENALTY_MPS;
    }
    return Math.max(HYDRO_SPEED.MIN_FLOOR_MPS, Math.round(glideSpeed * 100) / 100);
  }

  let speed = input.atSurface ? HYDRO_SPEED.SURFACE_BASE_MPS : HYDRO_SPEED.SWIM_BASE_MPS;
  speed += input.finsDeltaMps;
  speed += input.equippedTankDeltaMps;

  if (input.holdingPenaltyTool) {
    speed += HYDRO_SPEED.HELD_TOOL_PENALTY_MPS;
  }
  if (input.hasReinforcedSuit) {
    speed += HYDRO_SPEED.REINFORCED_SUIT_PENALTY_MPS;
  }
  if (input.extraUhcInInventory > 0) {
    speed += input.extraUhcInInventory * HYDRO_SPEED.EXTRA_UHC_INVENTORY_PENALTY_MPS;
  }

  return Math.max(HYDRO_SPEED.MIN_FLOOR_MPS, Math.round(speed * 100) / 100);
}

export interface PlayerHydroState {
  readonly targetSpeedMps: number;
  readonly actualSpeedMps: number;
  readonly swimChargeActive: boolean;
}

/**
 * Sistema de Hidrodinámica y Aletas de Carga (Parte 2 §1.4).
 * Ajusta `minecraft:underwater_movement` proporcionalmente a la velocidad compuesta en m/s
 * y recarga la herramienta en mano cuando se usan Aletas de Carga a >= 2.0 m/s.
 */
export class HydrodynamicsSystem {
  private readonly states = new Map<string, PlayerHydroState>();
  private readonly chargeAccumulator = new Map<string, number>();
  private runHandle: number | undefined;

  public init(): void {
    if (this.runHandle !== undefined) return;
    this.runHandle = system.runInterval(() => {
      this.tick();
    }, 10);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.states.clear();
    this.chargeAccumulator.clear();
  }

  public getPlayerState(playerId: string): PlayerHydroState | undefined {
    return this.states.get(playerId);
  }

  public resetPlayer(player: Player): void {
    this.states.delete(player.id);
    this.chargeAccumulator.delete(player.id);
    try {
      player.getComponent(EntityComponentTypes.UnderwaterMovement)?.resetToDefaultValue();
    } catch {
      // Ignorar
    }
  }

  public removePlayerById(playerId: string): void {
    this.states.delete(playerId);
    this.chargeAccumulator.delete(playerId);
  }

  public computeForPlayer(
    player: Player,
    submersion?: PlayerSubmersionInfo,
    gear?: PlayerPelagosGear
  ): number {
    const sub = submersion ?? getPlayerSubmersionInfo(player);
    const g = gear ?? getPlayerPelagosGear(player);
    return computeCompositeSpeedMps({
      inWater: sub.isInWater,
      atSurface: sub.isAtWaterSurface,
      isSprinting: player.isSprinting,
      finsDeltaMps: g.equippedFins?.swimSpeedDeltaMps ?? 0,
      equippedTankId: g.equippedTank?.itemId,
      equippedTankDeltaMps: g.equippedTank?.swimSpeedDeltaMps ?? 0,
      extraUhcInInventory: g.extraUhcTanksInInventory,
      holdingSeaglide: g.holdingSeaglide,
      holdingPenaltyTool: g.holdingPenaltyTool,
      hasReinforcedSuit: g.hasReinforcedDiveSuit,
    });
  }

  private tick(): void {
    const dtSeconds = 0.5;

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;

      const submersion = getPlayerSubmersionInfo(player);
      const gear = getPlayerPelagosGear(player);
      const targetSpeedMps = this.computeForPlayer(player, submersion, gear);

      let actualSpeedMps = 0;
      try {
        const vel = player.getVelocity();
        actualSpeedMps = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z) * 20;
      } catch {
        actualSpeedMps = 0;
      }

      // Escalar atributo `minecraft:underwater_movement` desde la base 5.75 m/s
      try {
        const underwaterComp = player.getComponent(EntityComponentTypes.UnderwaterMovement);
        if (underwaterComp) {
          if (submersion.isInWater) {
            const ratio = targetSpeedMps / HYDRO_SPEED.SWIM_BASE_MPS;
            // Base vanilla ~0.02; amplificamos con techo cómodo para móvil/PC
            const desired = clamp(
              underwaterComp.defaultValue * ratio * 1.45,
              underwaterComp.effectiveMin,
              Math.min(underwaterComp.effectiveMax, 0.14)
            );
            underwaterComp.setCurrentValue(desired);
          } else {
            underwaterComp.resetToDefaultValue();
          }
        }
      } catch {
        // Ignorar si no es modificable
      }

      // Refuerzo suave con efecto speed cuando se llevan aletas rápidas bajo agua
      if (submersion.isInWater && (gear.equippedFins?.swimSpeedDeltaMps ?? 0) > 0) {
        const amplifier = (gear.equippedFins?.swimSpeedDeltaMps ?? 0) >= 2.0 ? 2 : 1;
        const currentSpeed = player.getEffect("speed");
        if (!currentSpeed || currentSpeed.duration <= 40) {
          try {
            player.addEffect("speed", 30, { amplifier, showParticles: false });
          } catch {
            // Ignorar
          }
        }
      }

      // Aletas de Carga (`pelagos:fins_swim_charge`): recargan herramienta en mano si vel >= 2.0 m/s
      let swimChargeActive = false;
      if (
        submersion.isInWater &&
        gear.equippedFins?.chargesHeldTool === true &&
        (actualSpeedMps >= HYDRO_SPEED.SWIM_CHARGE_MIN_SPEED_MPS || player.isSwimming) &&
        targetSpeedMps >= HYDRO_SPEED.SWIM_CHARGE_MIN_SPEED_MPS
      ) {
        swimChargeActive = this.tryRechargeHeldTool(player, dtSeconds);
      }

      this.states.set(player.id, {
        targetSpeedMps,
        actualSpeedMps: Math.round(actualSpeedMps * 100) / 100,
        swimChargeActive,
      });
    }
  }

  private tryRechargeHeldTool(player: Player, dtSeconds: number): boolean {
    const equippable = player.getComponent(EntityComponentTypes.Equippable);
    const held = equippable?.getEquipment(EquipmentSlot.Mainhand);
    if (!held || !RECHARGEABLE_TOOL_IDS.has(held.typeId)) {
      return false;
    }

    const durability = held.getComponent(ItemComponentTypes.Durability);
    if (!durability || durability.damage <= 0) {
      return false;
    }

    // Recarga ~1 punto de energía/durabilidad cada 1 s de nado activo
    const prev = this.chargeAccumulator.get(player.id) ?? 0;
    const next = prev + dtSeconds;
    if (next < 1.0) {
      this.chargeAccumulator.set(player.id, next);
      return true;
    }

    const points = Math.floor(next);
    this.chargeAccumulator.set(player.id, next - points);
    durability.damage = Math.max(0, durability.damage - points);
    equippable!.setEquipment(EquipmentSlot.Mainhand, held);
    return true;
  }
}
