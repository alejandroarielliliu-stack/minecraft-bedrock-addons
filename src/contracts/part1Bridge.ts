import type { Dimension, Player, Vector3 } from "@minecraft/server";

/**
 * ============================================================================
 * CONTRATOS DE INTEGRACIÓN PARTE 1 <-> PARTE 2 (PELAGOS)
 * ============================================================================
 * Este módulo define todas las interfaces limpias para acoplar los sistemas de
 * Parte 1 (Bases con Grafo/Integridad/Inundación/Red FIFO, Seamoth, P.R.A.W.N.,
 * Cyclops, Crabsquid/Warper/Sea Treader/Leviatanes) con los sistemas de Parte 2
 * (Supervivencia, Vitales, Checkpoint, Hidrodinámica, Peligros, Generadores,
 * Herramientas, Shuffle-Bag y Eventos Globales) sin acoplamiento circular.
 */

export type PelagosGameMode = "survival" | "freedom" | "hardcore" | "creative";

export type KharaaStage = 1 | 2 | 3 | 4 | 5 | "cured";

export type HabitatKind = "lifepod" | "base" | "cyclops";

export interface HabitatSafeContext {
  readonly kind: HabitatKind;
  readonly id: string;
  readonly dimensionId: string;
  readonly respawnLocation: Vector3;
  readonly hasPower: boolean;
  readonly isFlooded: boolean;
  readonly isAboveWater: boolean;
  /** "multipurpose" (cap 10 ACU) | "large_room" (cap 20 ACU). */
  readonly roomClass?: "multipurpose" | "large_room";
}

export type VehicleKind = "seamoth" | "prawn" | "cyclops";

export interface VehicleContext {
  readonly kind: VehicleKind;
  readonly entityId: string;
  readonly isImmuneToBrine: boolean;
  readonly isImmuneToHeat: boolean;
  readonly isImmuneToRadiation: boolean;
  readonly providesOxygen: boolean;
  /** Cyclops sí guarda inventario al entrar; Seamoth NO guarda. */
  readonly isValidCheckpoint: boolean;
  readonly respawnLocation?: Vector3;
}

export interface IPart1HabitatProvider {
  getPlayerHabitat(player: Player): HabitatSafeContext | undefined;
  findHabitatAtLocation?(dimensionId: string, location: Vector3): HabitatSafeContext | undefined;
  getHabitatById?(habitatId: string): HabitatSafeContext | undefined;
}

export interface IPart1VehicleProvider {
  getPlayerVehicle(player: Player): VehicleContext | undefined;
}

export type PowerGeneratorKind = "solar" | "thermal" | "bioreactor" | "nuclear";

export interface IPowerGeneratorNode {
  readonly id: string;
  readonly kind: PowerGeneratorKind;
  readonly baseId: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  readonly createdAtTick: number;
  readonly capacity: number;
  currentEnergy: number;
  currentEpm: number;
  isActive: boolean;
  empDisabledUntilTick?: number;
}

export interface BasePowerStats {
  readonly baseId: string;
  readonly stored: number;
  readonly capacity: number;
  readonly netEpm: number;
  readonly hasPower: boolean;
  readonly generatorCount: number;
}

/**
 * Interfaz genérica de Red Eléctrica FIFO expuesta para Parte 1 y consumida por Parte 2.
 *  - Drenaje FIFO: el generador más antiguo construido se vacía primero.
 *  - Recarga inversa: la energía producida recarga en orden inverso (último en drenarse primero).
 */
export interface IPowerGridAdapter {
  registerGenerator(node: IPowerGeneratorNode): void;
  unregisterGenerator(generatorId: string): void;
  getGenerator(generatorId: string): IPowerGeneratorNode | undefined;
  getGeneratorsForBase(baseId: string): readonly IPowerGeneratorNode[];
  /** Añade energía producida por un generador concreto (con recarga inversa si desborda a la red). */
  produceEnergy(generatorId: string, amount: number, epm: number): void;
  /** Consume energía de una base en estricto orden FIFO. Retorna true si se satisfizo por completo. */
  consumeEnergy(baseId: string, amount: number, consumerEpm?: number): boolean;
  /** Deshabilita temporalmente generadores/máquinas en radio (ej. pulso EMP de Crabsquid). */
  applyEmpPulse(dimensionId: string, center: Vector3, radius: number, durationTicks: number, nowTick: number): number;
  getBasePowerStats(baseId: string): BasePowerStats;
}

/**
 * API que Parte 2 expone a Parte 1 (Warpers, Sea Treader, Taladro P.R.A.W.N.,
 * Paneles Solares en vehículos, Carga Solar Seamoth, Crabsquid EMP, QEP).
 */
export interface IPart2WorldApi {
  getGameMode(): PelagosGameMode;
  getKharaaStage(): KharaaStage;
  isKharaaCured(): boolean;
  getSolarIntensity(): number;
  isEclipseActive(): boolean;
  getEffectiveDepthMeters(y: number): number;
  getAmbientTemperatureC(dimension: Dimension, location: Vector3): number;
  isLocationIrradiated(dimensionId: string, location: Vector3): boolean;
  isQepActive(): boolean;
  isBlueprintUnlocked(player: Player, blueprintId: string): boolean;
  rollLargeDepositKyanite(random?: () => number): number;
  spawnSeaTreaderShale(dimension: Dimension, location: Vector3): boolean;
  applyEmpDisable(dimensionId: string, center: Vector3, radius: number, durationTicks: number): number;
}

/**
 * Implementación FIFO autónoma de respaldo para que los Generadores y la Filtradora
 * de Parte 2 funcionen 100% desde el día 1 hasta que Parte 1 inyecte su red con Transmisores.
 */
export class DefaultFifoPowerGrid implements IPowerGridAdapter {
  private readonly generators = new Map<string, IPowerGeneratorNode>();
  private readonly consumerLoadByBase = new Map<string, number>();

  public registerGenerator(node: IPowerGeneratorNode): void {
    this.generators.set(node.id, node);
  }

  public unregisterGenerator(generatorId: string): void {
    this.generators.delete(generatorId);
  }

  public getGenerator(generatorId: string): IPowerGeneratorNode | undefined {
    return this.generators.get(generatorId);
  }

  public getGeneratorsForBase(baseId: string): readonly IPowerGeneratorNode[] {
    const list: IPowerGeneratorNode[] = [];
    for (const node of this.generators.values()) {
      if (node.baseId === baseId) {
        list.push(node);
      }
    }
    list.sort((a, b) => a.createdAtTick - b.createdAtTick);
    return list;
  }

  public produceEnergy(generatorId: string, amount: number, epm: number): void {
    const gen = this.generators.get(generatorId);
    if (!gen) return;
    gen.currentEpm = epm;
    if (amount <= 0) return;

    // Primero llena el propio generador; si sobra, recarga en orden inverso al drenaje FIFO
    const selfSpace = Math.max(0, gen.capacity - gen.currentEnergy);
    const toSelf = Math.min(selfSpace, amount);
    gen.currentEnergy += toSelf;
    let remaining = amount - toSelf;

    if (remaining <= 0) return;

    const orderedReverse = [...this.getGeneratorsForBase(gen.baseId)].reverse();
    for (const other of orderedReverse) {
      if (remaining <= 0) break;
      if (other.id === gen.id) continue;
      const space = Math.max(0, other.capacity - other.currentEnergy);
      if (space <= 0) continue;
      const add = Math.min(space, remaining);
      other.currentEnergy += add;
      remaining -= add;
    }
  }

  public consumeEnergy(baseId: string, amount: number, consumerEpm = 0): boolean {
    if (consumerEpm > 0) {
      this.consumerLoadByBase.set(baseId, consumerEpm);
    }
    if (amount <= 0) return true;

    const ordered = this.getGeneratorsForBase(baseId);
    let totalAvailable = 0;
    for (const node of ordered) {
      totalAvailable += node.currentEnergy;
    }
    if (totalAvailable < amount) {
      return false;
    }

    // Drenaje estricto FIFO: el primero construido se vacía primero
    let remaining = amount;
    for (const node of ordered) {
      if (remaining <= 0) break;
      if (node.currentEnergy <= 0) continue;
      const take = Math.min(node.currentEnergy, remaining);
      node.currentEnergy -= take;
      remaining -= take;
    }
    return true;
  }

  public applyEmpPulse(
    dimensionId: string,
    center: Vector3,
    radius: number,
    durationTicks: number,
    nowTick: number
  ): number {
    const rSq = radius * radius;
    let affected = 0;
    for (const node of this.generators.values()) {
      if (node.dimensionId !== dimensionId) continue;
      const dx = node.location.x - center.x;
      const dy = node.location.y - center.y;
      const dz = node.location.z - center.z;
      if (dx * dx + dy * dy + dz * dz <= rSq) {
        node.empDisabledUntilTick = Math.max(node.empDisabledUntilTick ?? 0, nowTick + durationTicks);
        node.currentEpm = 0;
        affected++;
      }
    }
    return affected;
  }

  public getBasePowerStats(baseId: string): BasePowerStats {
    const list = this.getGeneratorsForBase(baseId);
    let stored = 0;
    let capacity = 0;
    let grossEpm = 0;
    for (const node of list) {
      stored += node.currentEnergy;
      capacity += node.capacity;
      grossEpm += node.currentEpm;
    }
    const load = this.consumerLoadByBase.get(baseId) ?? 0;
    return {
      baseId,
      stored,
      capacity,
      netEpm: grossEpm - load,
      hasPower: stored > 0.01,
      generatorCount: list.length,
    };
  }
}

export type DepthResolver = (y: number) => number;

/**
 * Registro central de puentes entre Parte 1 y Parte 2.
 * Permite registrar adaptadores externos en cualquier orden durante `startup` o `worldLoad`.
 */
export class PelagosBridgeRegistry {
  private readonly habitatProviders: IPart1HabitatProvider[] = [];
  private readonly vehicleProviders: IPart1VehicleProvider[] = [];
  private powerGrid: IPowerGridAdapter = new DefaultFifoPowerGrid();
  private depthResolver: DepthResolver | undefined;
  private part2Api: IPart2WorldApi | undefined;
  private readonly empListeners: ((dimensionId: string, center: Vector3, radius: number, durationTicks: number) => number)[] = [];

  public registerHabitatProvider(provider: IPart1HabitatProvider, priorityFront = false): void {
    if (priorityFront) {
      this.habitatProviders.unshift(provider);
    } else {
      this.habitatProviders.push(provider);
    }
  }

  public registerVehicleProvider(provider: IPart1VehicleProvider): void {
    this.vehicleProviders.push(provider);
  }

  public setPowerGridAdapter(adapter: IPowerGridAdapter): void {
    this.powerGrid = adapter;
  }

  public getPowerGrid(): IPowerGridAdapter {
    return this.powerGrid;
  }

  public setDepthResolver(resolver: DepthResolver | undefined): void {
    this.depthResolver = resolver;
  }

  public getDepthResolver(): DepthResolver | undefined {
    return this.depthResolver;
  }

  public setPart2Api(api: IPart2WorldApi): void {
    this.part2Api = api;
  }

  public getPart2Api(): IPart2WorldApi | undefined {
    return this.part2Api;
  }

  public registerEmpListener(
    listener: (dimensionId: string, center: Vector3, radius: number, durationTicks: number) => number
  ): void {
    this.empListeners.push(listener);
  }

  public broadcastEmp(
    dimensionId: string,
    center: Vector3,
    radius: number,
    durationTicks: number,
    nowTick: number
  ): number {
    let total = this.powerGrid.applyEmpPulse(dimensionId, center, radius, durationTicks, nowTick);
    for (const listener of this.empListeners) {
      total += listener(dimensionId, center, radius, durationTicks);
    }
    return total;
  }

  public getPlayerHabitat(player: Player): HabitatSafeContext | undefined {
    for (const provider of this.habitatProviders) {
      const ctx = provider.getPlayerHabitat(player);
      if (ctx) return ctx;
    }
    return undefined;
  }

  public findHabitatAtLocation(dimensionId: string, location: Vector3): HabitatSafeContext | undefined {
    for (const provider of this.habitatProviders) {
      const ctx = provider.findHabitatAtLocation?.(dimensionId, location);
      if (ctx) return ctx;
    }
    return undefined;
  }

  public getHabitatById(habitatId: string): HabitatSafeContext | undefined {
    for (const provider of this.habitatProviders) {
      const ctx = provider.getHabitatById?.(habitatId);
      if (ctx) return ctx;
    }
    return undefined;
  }

  public getPlayerVehicle(player: Player): VehicleContext | undefined {
    for (const provider of this.vehicleProviders) {
      const ctx = provider.getPlayerVehicle(player);
      if (ctx) return ctx;
    }
    return undefined;
  }
}

export const PelagosBridge = new PelagosBridgeRegistry();

// Exposición global tipada para facilitar acoplamiento directo si Parte 1 se inicializa aparte
(globalThis as Record<string, unknown>).__PELAGOS_BRIDGE__ = PelagosBridge;
