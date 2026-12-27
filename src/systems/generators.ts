import {
  type BlockCustomComponent,
  EntityComponentTypes,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { getBioreactorEnergyForItem } from "../config/consumables.js";
import {
  DEPLETED_REACTOR_ROD_ITEM_ID,
  REACTOR_ROD_ITEM_ID,
  SALT_DEPOSIT_ITEM_ID,
} from "../config/resources.js";
import { getEffectiveDepthMeters } from "../config/zones.js";
import {
  PelagosBridge,
  type IPowerGeneratorNode,
  type PowerGeneratorKind,
} from "../contracts/part1Bridge.js";
import { clamp, distance3D, piecewiseLinear } from "../core/mathUtils.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { BaseBuilderSystem } from "./baseBuilder.js";
import type { GameModeManager } from "./gameModes.js";
import { sampleAmbientTemperatureC } from "./hazards.js";
import type { SolarCycleSystem } from "./solarCycle.js";

// ── Block & Custom Component IDs ──────────────────────────────────────────────
export const SOLAR_PANEL_BLOCK_ID = "pelagos:solar_panel";
export const THERMAL_PLANT_BLOCK_ID = "pelagos:thermal_plant";
export const BIOREACTOR_BLOCK_ID = "pelagos:bioreactor";
export const NUCLEAR_REACTOR_BLOCK_ID = "pelagos:nuclear_reactor";
export const NUCLEAR_WASTE_DISPOSAL_BLOCK_ID = "pelagos:nuclear_waste_disposal";
export const WATER_FILTRATION_BLOCK_ID = "pelagos:water_filtration_machine";
export const GENERATOR_BLOCK_COMPONENT_ID = "pelagos:generator_block";
export const WATER_FILTER_BLOCK_COMPONENT_ID = "pelagos:water_filter_block";
export const WASTE_DISPOSAL_BLOCK_COMPONENT_ID = "pelagos:waste_disposal_block";

const GENERATORS_SHARD_PREFIX = "pelagos:generators_v1";
const FILTERS_SHARD_PREFIX = "pelagos:water_filters_v1";
const WASTE_DISPOSALS_SHARD_PREFIX = "pelagos:waste_disposals_v1";

/** Constantes exactas Parte 2 §2.1 */
export const GENERATOR_SPECS = {
  SOLAR_CAPACITY: 75,
  SOLAR_MAX_DEPTH_M: 200,
  THERMAL_CAPACITY: 250,
  THERMAL_MIN_TEMP_C: 25,
  THERMAL_MAX_EPM: 99,
  BIOREACTOR_CAPACITY: 500,
  BIOREACTOR_EPM: 50,
  BIOREACTOR_SLOTS: 16, // inventario 4x4 sin extracción
  NUCLEAR_CAPACITY: 2500,
  NUCLEAR_EPM: 250,
  NUCLEAR_ROD_SLOTS: 4,
  NUCLEAR_ENERGY_PER_ROD: 20000, // 4 x 20,000 = 80,000 E
  WATER_FILTER_EPM: 51,
  WATER_FILTER_WATER_SECONDS: 15 * 60 + 20, // 15m 20s = 920 s
  WATER_FILTER_SALT_SECONDS: 7 * 60 + 20, // 7m 20s = 440 s
  WATER_FILTER_MAX_WATER: 2,
  WATER_FILTER_MAX_SALT: 2,
} as const;

const SOLAR_DEPTH_CURVE = [
  { x: 0, y: 15.3 },
  { x: 45, y: 12.0 },
  { x: 100, y: 9.0 },
  { x: 150, y: 6.0 },
  { x: 200, y: 3.0 },
] as const;

/**
 * Fórmula exacta Parte 2 §2.1 — Panel Solar:
 *   0 m = 15.3 | 45 m = 12 | 100 m = 9 | 150 m = 6 | 200 m = 3 EPM | >200 m = 0 EPM
 * multiplicado por el factor día/noche/eclipse [0..1].
 */
export function computeSolarPanelEpm(depthMeters: number, solarIntensity: number): number {
  if (depthMeters > GENERATOR_SPECS.SOLAR_MAX_DEPTH_M || solarIntensity <= 0) {
    return 0;
  }
  const peak = piecewiseLinear(Math.max(0, depthMeters), SOLAR_DEPTH_CURVE);
  return Math.round(peak * clamp(solarIntensity, 0, 1) * 100) / 100;
}

/**
 * Fórmula exacta Parte 2 §2.1 — Planta Térmica:
 *   min 25 °C; EPM = (°C * 1.32) - 33 (tope 99 EPM).
 */
export function computeThermalPlantEpm(tempC: number): number {
  if (tempC < GENERATOR_SPECS.THERMAL_MIN_TEMP_C) {
    return 0;
  }
  const raw = tempC * 1.32 - 33;
  return Math.round(clamp(raw, 0, GENERATOR_SPECS.THERMAL_MAX_EPM) * 100) / 100;
}

interface BioSlotEntry {
  readonly itemId: string;
  remainingEnergy: number;
}

interface NuclearRodSlot {
  /** "empty" | "active" | "depleted" */
  state: "empty" | "active" | "depleted";
  remainingEnergy: number;
}

interface PersistedGeneratorRecord {
  readonly id: string;
  readonly kind: PowerGeneratorKind;
  readonly baseId: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  readonly createdAtTick: number;
  currentEnergy: number;
  /** Solo para Biorreactor (hasta 16 ranuras 4x4 sin extracción). */
  bioSlots?: BioSlotEntry[];
  /** Solo para Reactor Nuclear (4 barras x 20,000 E). */
  nuclearRods?: NuclearRodSlot[];
  /** Última temperatura muestreada (solo Planta Térmica). */
  lastTempC?: number;
}

interface WaterFilterRecord {
  readonly id: string;
  readonly baseId: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  waterProgressSeconds: number;
  saltProgressSeconds: number;
  storedWater: number;
  storedSalt: number;
  paused: boolean;
  empDisabledUntilTick?: number;
}

interface WasteDisposalRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  disposedCount: number;
}

function makeLocId(dimensionId: string, loc: Vector3): string {
  return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
}

function capacityForKind(kind: PowerGeneratorKind): number {
  switch (kind) {
    case "solar":
      return GENERATOR_SPECS.SOLAR_CAPACITY;
    case "thermal":
      return GENERATOR_SPECS.THERMAL_CAPACITY;
    case "bioreactor":
      return GENERATOR_SPECS.BIOREACTOR_CAPACITY;
    case "nuclear":
      return GENERATOR_SPECS.NUCLEAR_CAPACITY;
  }
}

function blockIdToGeneratorKind(blockId: string): PowerGeneratorKind | undefined {
  switch (blockId) {
    case SOLAR_PANEL_BLOCK_ID:
      return "solar";
    case THERMAL_PLANT_BLOCK_ID:
      return "thermal";
    case BIOREACTOR_BLOCK_ID:
      return "bioreactor";
    case NUCLEAR_REACTOR_BLOCK_ID:
      return "nuclear";
    default:
      return undefined;
  }
}

/**
 * Sistema de Generadores Individuales (Solar, Térmica, Biorreactor, Nuclear)
 * y Filtradora de Agua conectados a la Red Eléctrica FIFO (`PelagosBridge.getPowerGrid()`).
 */
export class GeneratorsSystem {
  private readonly records = new Map<string, PersistedGeneratorRecord>();
  private readonly filters = new Map<string, WaterFilterRecord>();
  private readonly wasteDisposals = new Map<string, WasteDisposalRecord>();
  private runHandle: number | undefined;
  private persistCounter = 0;
  private loaded = false;

  constructor(
    private readonly solarCycle: SolarCycleSystem,
    private readonly baseBuilder: BaseBuilderSystem,
    private readonly gameModes: GameModeManager
  ) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const genComp: BlockCustomComponent = {
      onPlace: (event) => {
        const kind = blockIdToGeneratorKind(event.block.typeId);
        if (!kind) return;
        this.registerPlacedGenerator(kind, event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        const id = makeLocId(event.block.dimension.id, event.block.location);
        this.removeGenerator(id);
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const id = makeLocId(event.block.dimension.id, event.block.location);
        let rec = this.records.get(id);
        if (!rec) {
          const kind = blockIdToGeneratorKind(event.block.typeId);
          if (kind) {
            rec = this.registerPlacedGenerator(kind, event.block.dimension.id, event.block.location);
          }
        }
        if (rec) {
          void this.openGeneratorUi(event.player, rec);
        }
      },
    };

    const filterComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.registerPlacedFilter(event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        this.filters.delete(makeLocId(event.block.dimension.id, event.block.location));
        this.saveAll();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const id = makeLocId(event.block.dimension.id, event.block.location);
        let rec = this.filters.get(id);
        if (!rec) {
          rec = this.registerPlacedFilter(event.block.dimension.id, event.block.location);
        }
        void this.openWaterFilterUi(event.player, rec);
      },
    };

    const wasteComp: BlockCustomComponent = {
      onPlace: (event) => {
        const id = makeLocId(event.block.dimension.id, event.block.location);
        this.wasteDisposals.set(id, {
          id,
          dimensionId: event.block.dimension.id,
          location: {
            x: Math.floor(event.block.location.x),
            y: Math.floor(event.block.location.y),
            z: Math.floor(event.block.location.z),
          },
          disposedCount: 0,
        });
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        this.wasteDisposals.delete(makeLocId(event.block.dimension.id, event.block.location));
        this.saveAll();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handleWasteDisposalInteract(event.player, event.block.dimension.id, event.block.location);
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(GENERATOR_BLOCK_COMPONENT_ID, genComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(WATER_FILTER_BLOCK_COMPONENT_ID, filterComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(WASTE_DISPOSAL_BLOCK_COMPONENT_ID, wasteComp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    // Escuchar pulsos EMP (Crabsquid Parte 1) para pausar filtradoras en radio
    PelagosBridge.registerEmpListener((dimensionId, center, radius, durationTicks) => {
      const nowTick = system.currentTick;
      let hit = 0;
      for (const f of this.filters.values()) {
        if (f.dimensionId !== dimensionId) continue;
        if (distance3D(f.location, center) <= radius) {
          f.empDisabledUntilTick = Math.max(f.empDisabledUntilTick ?? 0, nowTick + durationTicks);
          hit++;
        }
      }
      return hit;
    });

    this.runHandle = system.runInterval(() => {
      this.tick(1);
    }, 20);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveAll();
  }

  public getGeneratorCount(): number {
    return this.records.size;
  }

  public getWaterFilterCount(): number {
    return this.filters.size;
  }

  private resolveNearestBaseId(dimensionId: string, location: Vector3): string {
    const bridgeHab = PelagosBridge.findHabitatAtLocation(dimensionId, location);
    if (bridgeHab) return bridgeHab.id;
    const nearBase = this.baseBuilder.findNearestBase(dimensionId, location, 32);
    if (nearBase) return nearBase.id;
    return `standalone_${Math.floor(location.x / 32)}_${Math.floor(location.z / 32)}`;
  }

  private registerPlacedGenerator(
    kind: PowerGeneratorKind,
    dimensionId: string,
    location: Vector3
  ): PersistedGeneratorRecord {
    const loc = { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) };
    const id = makeLocId(dimensionId, loc);
    const baseId = this.resolveNearestBaseId(dimensionId, loc);

    const record: PersistedGeneratorRecord = {
      id,
      kind,
      baseId,
      dimensionId,
      location: loc,
      createdAtTick: system.currentTick,
      currentEnergy: 0,
      bioSlots: kind === "bioreactor" ? [] : undefined,
      nuclearRods:
        kind === "nuclear"
          ? [
              { state: "empty", remainingEnergy: 0 },
              { state: "empty", remainingEnergy: 0 },
              { state: "empty", remainingEnergy: 0 },
              { state: "empty", remainingEnergy: 0 },
            ]
          : undefined,
    };

    this.records.set(id, record);
    this.syncToPowerGrid(record);
    this.saveAll();
    return record;
  }

  private syncToPowerGrid(rec: PersistedGeneratorRecord): void {
    const node: IPowerGeneratorNode = {
      id: rec.id,
      kind: rec.kind,
      baseId: rec.baseId,
      dimensionId: rec.dimensionId,
      location: rec.location,
      createdAtTick: rec.createdAtTick,
      capacity: capacityForKind(rec.kind),
      currentEnergy: rec.currentEnergy,
      currentEpm: 0,
      isActive: true,
    };
    PelagosBridge.getPowerGrid().registerGenerator(node);
  }

  private removeGenerator(id: string): void {
    this.records.delete(id);
    PelagosBridge.getPowerGrid().unregisterGenerator(id);
    this.saveAll();
  }

  private registerPlacedFilter(dimensionId: string, location: Vector3): WaterFilterRecord {
    const loc = { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) };
    const id = makeLocId(dimensionId, loc);
    const rec: WaterFilterRecord = {
      id,
      baseId: this.resolveNearestBaseId(dimensionId, loc),
      dimensionId,
      location: loc,
      waterProgressSeconds: 0,
      saltProgressSeconds: 0,
      storedWater: 0,
      storedSalt: 0,
      paused: false,
    };
    this.filters.set(id, rec);
    this.saveAll();
    return rec;
  }

  private tick(dtSeconds: number): void {
    const grid = PelagosBridge.getPowerGrid();
    const nowTick = system.currentTick;
    const solarIntensity = this.solarCycle.getSolarIntensity();
    const creativeInfinite = this.gameModes.getMode() === "creative";

    // 1. Actualizar todos los generadores (Solar, Térmica, Biorreactor, Nuclear)
    for (const rec of this.records.values()) {
      const node = grid.getGenerator(rec.id);
      if (!node) {
        this.syncToPowerGrid(rec);
        continue;
      }

      if (node.empDisabledUntilTick && nowTick < node.empDisabledUntilTick) {
        node.currentEpm = 0;
        rec.currentEnergy = node.currentEnergy;
        continue;
      }

      if (creativeInfinite) {
        node.currentEnergy = node.capacity;
        rec.currentEnergy = node.capacity;
        node.currentEpm = 999;
        continue;
      }

      let epm = 0;
      let energyProduced = 0;

      if (rec.kind === "solar") {
        const depthM = getEffectiveDepthMeters(rec.location.y);
        epm = computeSolarPanelEpm(depthM, solarIntensity);
        energyProduced = (epm / 60) * dtSeconds;
      } else if (rec.kind === "thermal") {
        // Muestrear temperatura ambiental cada 5 segundos para rendimiento óptimo
        if (rec.lastTempC === undefined || nowTick % 100 === 0) {
          try {
            const dim = world.getDimension(rec.dimensionId);
            rec.lastTempC = sampleAmbientTemperatureC(dim, rec.location);
          } catch {
            rec.lastTempC = 20;
          }
        }
        epm = computeThermalPlantEpm(rec.lastTempC ?? 20);
        energyProduced = (epm / 60) * dtSeconds;
      } else if (rec.kind === "bioreactor") {
        const stats = grid.getBasePowerStats(rec.baseId);
        const needsPower = stats.stored < stats.capacity - 0.01;
        const slots = rec.bioSlots ?? [];
        if (needsPower && slots.length > 0) {
          epm = GENERATOR_SPECS.BIOREACTOR_EPM;
          let want = (epm / 60) * dtSeconds;
          while (want > 0 && slots.length > 0) {
            const front = slots[0]!;
            const burn = Math.min(front.remainingEnergy, want);
            front.remainingEnergy -= burn;
            energyProduced += burn;
            want -= burn;
            if (front.remainingEnergy <= 0.001) {
              slots.shift();
            }
          }
        }
      } else if (rec.kind === "nuclear") {
        const stats = grid.getBasePowerStats(rec.baseId);
        const needsPower = stats.stored < stats.capacity - 0.01;
        const rods = rec.nuclearRods ?? [];
        const activeRod = rods.find((r) => r.state === "active" && r.remainingEnergy > 0);
        if (needsPower && activeRod) {
          epm = GENERATOR_SPECS.NUCLEAR_EPM;
          const burn = Math.min(activeRod.remainingEnergy, (epm / 60) * dtSeconds);
          activeRod.remainingEnergy -= burn;
          energyProduced = burn;
          if (activeRod.remainingEnergy <= 0.001) {
            activeRod.remainingEnergy = 0;
            activeRod.state = "depleted";
          }
        }
      }

      grid.produceEnergy(rec.id, energyProduced, epm);
      rec.currentEnergy = node.currentEnergy;
    }

    // 2. Actualizar Filtradoras de Agua (51 EPM continuos; pausa al llenarse)
    for (const f of this.filters.values()) {
      if (f.empDisabledUntilTick && nowTick < f.empDisabledUntilTick) {
        f.paused = true;
        continue;
      }

      const waterFull = f.storedWater >= GENERATOR_SPECS.WATER_FILTER_MAX_WATER;
      const saltFull = f.storedSalt >= GENERATOR_SPECS.WATER_FILTER_MAX_SALT;

      if (waterFull && saltFull) {
        f.paused = true;
        continue;
      }

      const energyCost = (GENERATOR_SPECS.WATER_FILTER_EPM / 60) * dtSeconds;
      const hasPower =
        creativeInfinite ||
        grid.consumeEnergy(f.baseId, energyCost, GENERATOR_SPECS.WATER_FILTER_EPM);

      if (!hasPower) {
        f.paused = true;
        continue;
      }

      f.paused = false;

      if (!waterFull) {
        f.waterProgressSeconds += dtSeconds;
        if (f.waterProgressSeconds >= GENERATOR_SPECS.WATER_FILTER_WATER_SECONDS) {
          f.waterProgressSeconds = 0;
          f.storedWater++;
        }
      }

      if (!saltFull) {
        f.saltProgressSeconds += dtSeconds;
        if (f.saltProgressSeconds >= GENERATOR_SPECS.WATER_FILTER_SALT_SECONDS) {
          f.saltProgressSeconds = 0;
          f.storedSalt++;
        }
      }
    }

    this.persistCounter++;
    if (this.persistCounter >= 10) {
      this.persistCounter = 0;
      this.saveAll();
    }
  }

  private async openGeneratorUi(player: Player, rec: PersistedGeneratorRecord): Promise<void> {
    const grid = PelagosBridge.getPowerGrid();
    const node = grid.getGenerator(rec.id);
    const baseStats = grid.getBasePowerStats(rec.baseId);

    const energyNow = Math.round(node?.currentEnergy ?? rec.currentEnergy);
    const cap = capacityForKind(rec.kind);
    const epmNow = (node?.currentEpm ?? 0).toFixed(1);

    if (rec.kind === "solar") {
      const depthM = Math.round(getEffectiveDepthMeters(rec.location.y));
      const solarPct = Math.round(this.solarCycle.getSolarIntensity() * 100);
      const eclipseNote = this.solarCycle.isEclipseActive() ? " §5(ECLIPSE ACTIVO)" : "";
      const form = new ActionFormData()
        .title("Panel Solar")
        .body(
          [
            `§7Energía local: §b${energyNow}/${cap} E §7(${epmNow} EPM)`,
            `§7Profundidad: §f${depthM} m §7| Luz solar: §e${solarPct}%${eclipseNote}`,
            `§7Red FIFO de base: §a${Math.round(baseStats.stored)}/${Math.round(baseStats.capacity)} E §7(${baseStats.generatorCount} generadores)`,
          ].join("\n")
        )
        .button("Cerrar");
      await form.show(player).catch(() => undefined);
      return;
    }

    if (rec.kind === "thermal") {
      const temp = (rec.lastTempC ?? 20).toFixed(1);
      const form = new ActionFormData()
        .title("Planta Térmica")
        .body(
          [
            `§7Energía local: §b${energyNow}/${cap} E §7(${epmNow} EPM / máx. 99 EPM)`,
            `§7Temperatura ambiental: §6${temp} °C §8(mínimo 25 °C)`,
            `§7Red FIFO de base: §a${Math.round(baseStats.stored)}/${Math.round(baseStats.capacity)} E`,
          ].join("\n")
        )
        .button("Cerrar");
      await form.show(player).catch(() => undefined);
      return;
    }

    if (rec.kind === "bioreactor") {
      const slots = rec.bioSlots ?? [];
      const totalFuelE = Math.round(slots.reduce((sum, s) => sum + s.remainingEnergy, 0));
      const form = new ActionFormData()
        .title("Biorreactor (4×4)")
        .body(
          [
            `§7Energía local: §b${energyNow}/${cap} E §7(${epmNow} EPM)`,
            `§7Ranuras orgánicas (sin extracción): §e${slots.length}/${GENERATOR_SPECS.BIOREACTOR_SLOTS}`,
            `§7Reserva orgánica: §a${totalFuelE} E`,
            `§7Red FIFO de base: §a${Math.round(baseStats.stored)}/${Math.round(baseStats.capacity)} E`,
          ].join("\n")
        )
        .button("Insertar materia orgánica del inventario")
        .button("Cerrar");

      const resp = await form.show(player).catch(() => undefined);
      if (!resp || resp.canceled || resp.selection !== 0 || !player.isValid) return;

      this.insertOrganicFuelIntoBioreactor(player, rec);
      return;
    }

    if (rec.kind === "nuclear") {
      const rods = rec.nuclearRods ?? [];
      const activeCount = rods.filter((r) => r.state === "active").length;
      const depletedCount = rods.filter((r) => r.state === "depleted").length;
      const emptyCount = rods.filter((r) => r.state === "empty").length;
      const totalRodE = Math.round(rods.reduce((sum, r) => sum + r.remainingEnergy, 0));

      const form = new ActionFormData()
        .title("Reactor Nuclear")
        .body(
          [
            `§7Energía local: §b${energyNow}/${cap} E §7(${epmNow} EPM)`,
            `§7Barras: §a${activeCount} activas §7| §c${depletedCount} agotadas §7| §8${emptyCount} vacías`,
            `§7Reserva nuclear: §b${totalRodE}/80000 E`,
            `§7Red FIFO de base: §a${Math.round(baseStats.stored)}/${Math.round(baseStats.capacity)} E`,
          ].join("\n")
        )
        .button("Insertar Barra de Combustible (20,000 E)")
        .button("Extraer Barra Agotada (requiere Contenedor de Residuos)")
        .button("Cerrar");

      const resp = await form.show(player).catch(() => undefined);
      if (!resp || resp.canceled || !player.isValid) return;

      if (resp.selection === 0) {
        this.insertNuclearRod(player, rec);
      } else if (resp.selection === 1) {
        this.extractDepletedRod(player, rec);
      }
    }
  }

  private insertOrganicFuelIntoBioreactor(player: Player, rec: PersistedGeneratorRecord): void {
    const slots = (rec.bioSlots ??= []);
    if (slots.length >= GENERATOR_SPECS.BIOREACTOR_SLOTS) {
      player.sendMessage("§e[Biorreactor]§r Las 16 ranuras (4×4) están llenas.");
      return;
    }

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv) return;

    let inserted = 0;
    for (let i = 0; i < inv.size && slots.length < GENERATOR_SPECS.BIOREACTOR_SLOTS; i++) {
      const stack = inv.getItem(i);
      if (!stack) continue;
      const energy = getBioreactorEnergyForItem(stack.typeId);
      if (energy <= 0) continue;

      slots.push({ itemId: stack.typeId, remainingEnergy: energy });
      inserted++;
      if (stack.amount <= 1) {
        inv.setItem(i, undefined);
      } else {
        stack.amount -= 1;
        inv.setItem(i, stack);
      }
      // Inserta 1 pieza por pulsación para control fino (sin extracción posterior)
      break;
    }

    if (inserted > 0) {
      this.saveAll();
      player.sendMessage(
        `§a[Biorreactor]§r Materia orgánica cargada (${slots.length}/16 ranuras ocupadas; sin extracción).`
      );
      try {
        player.playSound("random.pop", { volume: 0.6, pitch: 0.9 });
      } catch {
        // Ignorar
      }
    } else {
      player.sendMessage(
        "§e[Biorreactor]§r No llevas materia orgánica válida (peces, plantas, algas o huevos)."
      );
    }
  }

  private insertNuclearRod(player: Player, rec: PersistedGeneratorRecord): void {
    const rods = (rec.nuclearRods ??= [
      { state: "empty", remainingEnergy: 0 },
      { state: "empty", remainingEnergy: 0 },
      { state: "empty", remainingEnergy: 0 },
      { state: "empty", remainingEnergy: 0 },
    ]);
    const emptySlot = rods.find((r) => r.state === "empty");
    if (!emptySlot) {
      player.sendMessage("§e[Reactor Nuclear]§r No hay ranuras vacías (desecha primero las barras agotadas).");
      return;
    }

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv) return;

    for (let i = 0; i < inv.size; i++) {
      const stack = inv.getItem(i);
      if (stack?.typeId !== REACTOR_ROD_ITEM_ID) continue;

      if (stack.amount <= 1) {
        inv.setItem(i, undefined);
      } else {
        stack.amount -= 1;
        inv.setItem(i, stack);
      }
      emptySlot.state = "active";
      emptySlot.remainingEnergy = GENERATOR_SPECS.NUCLEAR_ENERGY_PER_ROD;
      this.saveAll();
      player.sendMessage("§a[Reactor Nuclear]§r Barra de combustible insertada (+20,000 E, 250 EPM).");
      try {
        player.playSound("random.anvil_use", { volume: 0.5, pitch: 1.4 });
      } catch {
        // Ignorar
      }
      return;
    }

    player.sendMessage("§e[Reactor Nuclear]§r Necesitas una §bBarra de Combustible Nuclear§r en tu inventario.");
  }

  private extractDepletedRod(player: Player, rec: PersistedGeneratorRecord): void {
    const rods = rec.nuclearRods ?? [];
    const depleted = rods.find((r) => r.state === "depleted");
    if (!depleted) {
      player.sendMessage("§7[Reactor Nuclear]§r No hay barras agotadas en este reactor.");
      return;
    }

    // Requisito §2.1: las barras agotadas requieren un Contenedor de Residuos Nucleares
    const hasNearbyDisposal = Array.from(this.wasteDisposals.values()).some(
      (d) => d.dimensionId === rec.dimensionId && distance3D(d.location, rec.location) <= 24
    );

    if (!hasNearbyDisposal) {
      player.sendMessage(
        "§c[Reactor Nuclear]§r Coloca un §eContenedor de Residuos Nucleares§r cerca (≤ 24 bloques) para poder desechar barras agotadas."
      );
      return;
    }

    depleted.state = "empty";
    depleted.remainingEnergy = 0;
    this.saveAll();

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const stack = new ItemStack(DEPLETED_REACTOR_ROD_ITEM_ID, 1);
    const leftover = inv ? inv.addItem(stack) : stack;
    if (leftover) {
      player.dimension.spawnItem(leftover, player.location);
    }

    player.sendMessage(
      "§e[Reactor Nuclear]§r Barra agotada retirada. Deposítala en el §bContenedor de Residuos Nucleares§r."
    );
  }

  private handleWasteDisposalInteract(player: Player, dimensionId: string, loc: Vector3): void {
    const id = makeLocId(dimensionId, loc);
    let disposal = this.wasteDisposals.get(id);
    if (!disposal) {
      disposal = {
        id,
        dimensionId,
        location: { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) },
        disposedCount: 0,
      };
      this.wasteDisposals.set(id, disposal);
    }

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv) return;

    let removed = 0;
    for (let i = 0; i < inv.size; i++) {
      const stack = inv.getItem(i);
      if (stack?.typeId === DEPLETED_REACTOR_ROD_ITEM_ID) {
        removed += stack.amount;
        inv.setItem(i, undefined);
      }
    }

    if (removed > 0) {
      disposal.disposedCount += removed;
      this.saveAll();
      player.sendMessage(
        `§a[Residuos Nucleares]§r ${removed} barra(s) agotada(s) confinada(s) de forma segura (total: ${disposal.disposedCount}).`
      );
      try {
        player.playSound("random.fizz", { volume: 0.5, pitch: 0.8 });
      } catch {
        // Ignorar
      }
    } else {
      player.sendMessage(
        `§7[Residuos Nucleares]§r Contenedor listo (barras confinadas: ${disposal.disposedCount}). Trae barras nucleares agotadas para eliminarlas.`
      );
    }
  }

  private async openWaterFilterUi(player: Player, rec: WaterFilterRecord): Promise<void> {
    const waterPct = Math.round(
      (rec.waterProgressSeconds / GENERATOR_SPECS.WATER_FILTER_WATER_SECONDS) * 100
    );
    const saltPct = Math.round(
      (rec.saltProgressSeconds / GENERATOR_SPECS.WATER_FILTER_SALT_SECONDS) * 100
    );
    const baseStats = PelagosBridge.getPowerGrid().getBasePowerStats(rec.baseId);

    const form = new ActionFormData()
      .title("Filtradora de Agua")
      .body(
        [
          `§7Estado: ${rec.paused ? "§eEn pausa (llena o sin energía)" : "§aActiva (51 EPM continuos)"}`,
          `§bAgua Filtrada (+50): §f${rec.storedWater}/${GENERATOR_SPECS.WATER_FILTER_MAX_WATER} §8(${waterPct}%)`,
          `§fSal: §f${rec.storedSalt}/${GENERATOR_SPECS.WATER_FILTER_MAX_SALT} §8(${saltPct}%)`,
          `§7Energía de base: §a${Math.round(baseStats.stored)}/${Math.round(baseStats.capacity)} E`,
        ].join("\n")
      )
      .button("Recoger Agua y Sal")
      .button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection !== 0 || !player.isValid) return;

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    let picked = 0;

    if (rec.storedWater > 0) {
      const stack = new ItemStack("pelagos:large_filtered_water", rec.storedWater);
      const leftover = inv ? inv.addItem(stack) : stack;
      if (leftover) player.dimension.spawnItem(leftover, player.location);
      picked += rec.storedWater;
      rec.storedWater = 0;
    }

    if (rec.storedSalt > 0) {
      const stack = new ItemStack(SALT_DEPOSIT_ITEM_ID, rec.storedSalt);
      const leftover = inv ? inv.addItem(stack) : stack;
      if (leftover) player.dimension.spawnItem(leftover, player.location);
      picked += rec.storedSalt;
      rec.storedSalt = 0;
    }

    if (picked > 0) {
      this.saveAll();
      player.sendMessage("§b[Filtradora]§r Recursos recogidos. La máquina reanuda el filtrado.");
      try {
        player.playSound("random.pop", { volume: 0.6, pitch: 1.2 });
      } catch {
        // Ignorar
      }
    } else {
      player.sendMessage("§7[Filtradora]§r Aún no hay botellas de agua ni sal listas.");
    }
  }

  private loadAll(): void {
    try {
      const rawGen = loadShardedWorldString(GENERATORS_SHARD_PREFIX);
      if (rawGen.length > 0) {
        const list = JSON.parse(rawGen);
        if (Array.isArray(list)) {
          for (const rec of list as PersistedGeneratorRecord[]) {
            if (rec && rec.id && rec.kind) {
              this.records.set(rec.id, rec);
              this.syncToPowerGrid(rec);
            }
          }
        }
      }
    } catch {
      // Ignorar
    }

    try {
      const rawFil = loadShardedWorldString(FILTERS_SHARD_PREFIX);
      if (rawFil.length > 0) {
        const list = JSON.parse(rawFil);
        if (Array.isArray(list)) {
          for (const rec of list as WaterFilterRecord[]) {
            if (rec && rec.id) this.filters.set(rec.id, rec);
          }
        }
      }
    } catch {
      // Ignorar
    }

    try {
      const rawWaste = loadShardedWorldString(WASTE_DISPOSALS_SHARD_PREFIX);
      if (rawWaste.length > 0) {
        const list = JSON.parse(rawWaste);
        if (Array.isArray(list)) {
          for (const rec of list as WasteDisposalRecord[]) {
            if (rec && rec.id) this.wasteDisposals.set(rec.id, rec);
          }
        }
      }
    } catch {
      // Ignorar
    }
  }

  private saveAll(): void {
    saveShardedWorldString(GENERATORS_SHARD_PREFIX, JSON.stringify(Array.from(this.records.values())));
    saveShardedWorldString(FILTERS_SHARD_PREFIX, JSON.stringify(Array.from(this.filters.values())));
    saveShardedWorldString(
      WASTE_DISPOSALS_SHARD_PREFIX,
      JSON.stringify(Array.from(this.wasteDisposals.values()))
    );
  }
}
