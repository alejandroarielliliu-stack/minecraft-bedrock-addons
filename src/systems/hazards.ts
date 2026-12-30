import {
  BlockVolume,
  type Dimension,
  EntityComponentTypes,
  EntityDamageCause,
  type Player,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import {
  getBiomeAmbientTemperatureC,
  resolveBiomeAt,
} from "../config/biomes.js";
import { getEffectiveDepthMeters } from "../config/zones.js";
import {
  AURORA_RADIATION_DAMAGE_SUBNAUTICA,
  AURORA_RADIATION_INTERVAL_SECONDS,
} from "../config/worldConstants.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { clamp, distance3D, subnauticaHpToEntityHp } from "../core/mathUtils.js";
import { getPlayerPelagosGear, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { GameModeManager } from "./gameModes.js";

export const THERMAL_VENT_BLOCK_ID = "pelagos:thermal_vent";
export const ACID_BRINE_BLOCK_ID = "pelagos:acid_brine";

export const HEAT_DAMAGE_BASE_C = 50;
export const HEAT_DAMAGE_REINFORCED_C = 70;

const SAFE_ZONES_SHARD_PREFIX = "pelagos:tree_cove_zones_v1";

export interface SphereZone {
  readonly id: string;
  readonly dimensionId: string;
  readonly center: Vector3;
  readonly radius: number;
}

export interface PlayerHazardSnapshot {
  readonly temperatureC: number;
  readonly inHeatDanger: boolean;
  readonly inRadiation: boolean;
  readonly inAcidBrine: boolean;
}

export interface IRadiationStateProvider {
  getActiveRadiationSphere(): { dimensionId: string; center: Vector3; radius: number } | undefined;
}

/**
 * Calcula temperatura ambiental (°C) cerca de bloques térmicos (`pelagos:thermal_vent`, `lava`, `magma`).
 * Usado tanto por Peligros Ambientales (§1.5) como por Plantas Térmicas (§2.1).
 */
export function sampleAmbientTemperatureC(
  dimension: Dimension,
  location: Vector3,
  playerId?: string
): number {
  const cx = Math.floor(location.x);
  const cy = Math.floor(location.y);
  const cz = Math.floor(location.z);

  // Temperatura ambiental base según los 22 biomas (ej. Crash Zone ~27 °C, ILZ 49.5-51 °C, ALZ 60-70.5 °C)
  const depthM = getEffectiveDepthMeters(location.y);
  const biome = resolveBiomeAt(location, depthM, playerId);
  let maxTemp = getBiomeAmbientTemperatureC(biome, depthM);
  const ventPeak = biome.id === "underwater_islands" ? 110 : 92;

  // Una consulta nativa encuentra también las fuentes a distancias impares.
  const radius = 6;
  const measure = (pos: Vector3) => {
    const id = tryGetBlock(dimension, pos)?.typeId;
    const peak = id === THERMAL_VENT_BLOCK_ID ? ventPeak
      : id === "minecraft:lava" || id === "minecraft:flowing_lava" ? 100
      : id === "minecraft:magma" ? 68 : 0;
    if (!peak) return;
    const distance = Math.hypot(pos.x - cx, pos.y - cy, pos.z - cz);
    const falloff = clamp(1 - distance / (radius + 2), 0, 1);
    maxTemp = Math.max(maxTemp, 22 + (peak - 22) * falloff);
  };
  try {
    const box = new BlockVolume({x: cx - radius, y: cy - 4, z: cz - radius},
      {x: cx + radius, y: cy + 4, z: cz + radius});
    const sources = dimension.getBlocks(box, {
      includeTypes: [THERMAL_VENT_BLOCK_ID, "minecraft:lava", "minecraft:flowing_lava", "minecraft:magma"],
    }, true);
    for (const pos of sources.getBlockLocationIterator()) measure(pos);
  } catch {
    // En el límite de altura o con una zona sin cargar, cubrir el radio de daño.
    for (let dx = -5; dx <= 5; dx++) for (let dy = -4; dy <= 4; dy++) {
      for (let dz = -5; dz <= 5; dz++) {
        if (dx*dx + dy*dy + dz*dz <= 25) measure({x: cx + dx, y: cy + dy, z: cz + dz});
      }
    }
  }

  // Verificación exacta en bloque actual e inmediato inferior (para fumarolas justo debajo)
  for (let dy = 0; dy >= -2; dy--) {
    const under = tryGetBlock(dimension, { x: cx, y: cy + dy, z: cz });
    if (!under) continue;
    if (under.typeId === THERMAL_VENT_BLOCK_ID) {
      maxTemp = Math.max(maxTemp, 95 - Math.abs(dy) * 5);
    } else if (under.typeId === "minecraft:lava" || under.typeId === "minecraft:flowing_lava") {
      maxTemp = Math.max(maxTemp, 100);
    } else if (under.typeId === "minecraft:magma") {
      maxTemp = Math.max(maxTemp, 72 - Math.abs(dy) * 6);
    }
  }

  return Math.round(maxTemp * 10) / 10;
}

/**
 * Sistema de Peligros Ambientales (Parte 2 §1.5):
 *  - Daño térmico: > 50 °C base (> 70 °C con Traje Reforzado).
 *  - Radiación Aurora: esfera de radio 940 m; 4 daño cada 3 s salvo con las 3 piezas del Traje de Radiación.
 *  - Salmuera Río Perdido: capa ácida en el fondo (P.R.A.W.N. inmune; zonas Tree Cove seguras).
 */
export class EnvironmentalHazardsSystem {
  private readonly treeCoveSafeZones: SphereZone[] = [];
  private readonly snapshots = new Map<string, PlayerHazardSnapshot>();
  private readonly radTickCounter = new Map<string, number>();
  private readonly damageRemainder = new Map<string, number>();
  private radiationProvider: IRadiationStateProvider | undefined;
  private runHandle: number | undefined;
  private loaded = false;

  constructor(private readonly gameModes: GameModeManager) {}

  public setRadiationProvider(provider: IRadiationStateProvider): void {
    this.radiationProvider = provider;
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadTreeCoveZones();

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, 20);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.snapshots.clear();
  }

  public registerTreeCoveSafeZone(dimensionId: string, center: Vector3, radius = 48): void {
    const id = `treecove_${Math.floor(center.x)}_${Math.floor(center.y)}_${Math.floor(center.z)}`;
    if (this.treeCoveSafeZones.some((z) => z.id === id)) return;
    this.treeCoveSafeZones.push({ id, dimensionId, center, radius });
    saveShardedWorldString(SAFE_ZONES_SHARD_PREFIX, JSON.stringify(this.treeCoveSafeZones));
  }

  public isInTreeCoveSafeZone(dimensionId: string, location: Vector3): boolean {
    for (const zone of this.treeCoveSafeZones) {
      if (zone.dimensionId !== dimensionId) continue;
      if (distance3D(location, zone.center) <= zone.radius) {
        return true;
      }
    }
    return false;
  }

  public isLocationIrradiated(dimensionId: string, location: Vector3): boolean {
    const sphere = this.radiationProvider?.getActiveRadiationSphere();
    if (!sphere || sphere.radius <= 0 || sphere.dimensionId !== dimensionId) {
      return false;
    }
    return distance3D(location, sphere.center) <= sphere.radius;
  }

  public getPlayerSnapshot(playerId: string): PlayerHazardSnapshot | undefined {
    return this.snapshots.get(playerId);
  }

  public removePlayerById(playerId: string): void {
    this.snapshots.delete(playerId);
    this.radTickCounter.delete(playerId);
    this.damageRemainder.delete(playerId);
  }

  private tick(): void {
    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;

      const isCreative = this.gameModes.isCreative(player);
      const gear = getPlayerPelagosGear(player);
      const vehicle = PelagosBridge.getPlayerVehicle(player);
      const habitat = PelagosBridge.getPlayerHabitat(player);

      // 1. Temperatura y daño térmico (>50 °C base, >70 °C con Traje Reforzado)
      const tempC = sampleAmbientTemperatureC(player.dimension, player.location, player.id);
      const heatThreshold = gear.hasReinforcedDiveSuit
        ? HEAT_DAMAGE_REINFORCED_C
        : HEAT_DAMAGE_BASE_C;
      const heatImmune = isCreative || habitat !== undefined || vehicle?.isImmuneToHeat === true;
      const inHeatDanger = !heatImmune && tempC > heatThreshold;

      if (inHeatDanger) {
        const excess = tempC - heatThreshold;
        const subnauticaHeatDmg = clamp(2 + excess * 0.25, 2, 12);
        this.applyScaledDamage(player, subnauticaHeatDmg, EntityDamageCause.fire);
        try {
          player.playSound("random.fizz", { volume: 0.45, pitch: 1.2 });
        } catch {
          // Ignorar
        }
      }

      // 2. Radiación Aurora (esfera 940 m; 4 daño cada 3 s salvo con las 3 piezas del Traje de Radiación)
      const irradiated = this.isLocationIrradiated(player.dimension.id, player.location);
      const radProtected =
        isCreative ||
        gear.hasFullRadiationSuit ||
        vehicle?.isImmuneToRadiation === true;
      const inRadiation = irradiated && !radProtected;

      if (inRadiation) {
        const nextTick = (this.radTickCounter.get(player.id) ?? 0) + 1;
        if (nextTick >= AURORA_RADIATION_INTERVAL_SECONDS) {
          this.radTickCounter.set(player.id, 0);
          this.applyScaledDamage(
            player,
            AURORA_RADIATION_DAMAGE_SUBNAUTICA,
            EntityDamageCause.magic
          );
          try {
            player.playSound("note.hat", { volume: 0.5, pitch: 1.8 });
            player.onScreenDisplay.setTitle(" ", {
              subtitle: `§e☢ RADIACIÓN DETECTADA §7(${gear.radiationPiecesEquipped}/3 piezas de traje)`,
              fadeInDuration: 2,
              stayDuration: 25,
              fadeOutDuration: 8,
            });
          } catch {
            // Ignorar
          }
        } else {
          this.radTickCounter.set(player.id, nextTick);
        }
      } else {
        this.radTickCounter.set(player.id, 0);
      }

      // 3. Salmuera Río Perdido (capa ácida; P.R.A.W.N. inmune; Tree Cove segura)
      const feetBlock = tryGetBlock(player.dimension, player.location);
      const headBlock = tryGetBlock(player.dimension, player.getHeadLocation());
      const touchingBrine =
        feetBlock?.typeId === ACID_BRINE_BLOCK_ID || headBlock?.typeId === ACID_BRINE_BLOCK_ID;
      const inSafeTreeCove = this.isInTreeCoveSafeZone(player.dimension.id, player.location);
      const brineImmune =
        isCreative ||
        inSafeTreeCove ||
        habitat !== undefined ||
        vehicle?.isImmuneToBrine === true;
      const inAcidBrine = touchingBrine && !brineImmune;

      if (inAcidBrine) {
        this.applyScaledDamage(player, 6, EntityDamageCause.contact);
        try {
          player.playSound("random.fizz", { volume: 0.55, pitch: 0.75 });
        } catch {
          // Ignorar
        }
      }

      this.snapshots.set(player.id, {
        temperatureC: tempC,
        inHeatDanger,
        inRadiation,
        inAcidBrine,
      });
    }
  }

  private applyScaledDamage(player: Player, subnauticaDmg: number, cause: EntityDamageCause): void {
    const health = player.getComponent(EntityComponentTypes.Health);
    if (!health || health.currentValue <= 0) return;

    const prevRem = this.damageRemainder.get(player.id) ?? 0;
    const exactMc = subnauticaHpToEntityHp(subnauticaDmg, health.effectiveMax) + prevRem;
    const whole = Math.floor(exactMc);
    this.damageRemainder.set(player.id, exactMc - whole);

    if (whole > 0) {
      try {
        player.applyDamage(whole, { cause });
      } catch {
        // Ignorar
      }
    }
  }

  private loadTreeCoveZones(): void {
    const raw = loadShardedWorldString(SAFE_ZONES_SHARD_PREFIX);
    if (raw.length === 0) return;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const z of parsed) {
          if (z && typeof z.id === "string" && z.center && typeof z.radius === "number") {
            this.treeCoveSafeZones.push(z as SphereZone);
          }
        }
      }
    } catch {
      // Ignorar
    }
  }
}
