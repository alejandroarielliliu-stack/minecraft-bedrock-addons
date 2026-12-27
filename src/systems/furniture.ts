import {
  type BlockCustomComponent,
  EntityComponentTypes,
  EquipmentSlot,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { EDIBLE_FISH_SPECS } from "../config/consumables.js";
import {
  BATTERY_ITEM_ID,
  ION_BATTERY_ITEM_ID,
  ION_POWER_CELL_ITEM_ID,
  POWER_CELL_ITEM_ID,
} from "../config/resources.js";
import { PelagosBridge, type IPowerGridAdapter } from "../contracts/part1Bridge.js";
import { clamp, distance3D } from "../core/mathUtils.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { BaseBuilderSystem } from "./baseBuilder.js";
import type { GameModeManager } from "./gameModes.js";
import type { SolarCycleSystem } from "./solarCycle.js";
import type { VitalsSystem } from "./vitals.js";

// ── Block & Custom Component IDs ──────────────────────────────────────────────
export const CHAIR_BLOCK_ID = "pelagos:chair";
export const BENCH_BLOCK_ID = "pelagos:bench";
export const BED_BLOCK_ID = "pelagos:bed";
export const BATTERY_CHARGER_BLOCK_ID = "pelagos:battery_charger";
export const POWER_CELL_CHARGER_BLOCK_ID = "pelagos:power_cell_charger";
export const COFFEE_MACHINE_BLOCK_ID = "pelagos:coffee_machine";
export const VENDING_MACHINE_BLOCK_ID = "pelagos:vending_machine";
export const STANDING_LOCKER_BLOCK_ID = "pelagos:standing_locker";
export const WALL_LOCKER_BLOCK_ID = "pelagos:wall_locker";
export const WATERPROOF_LOCKER_BLOCK_ID = "pelagos:waterproof_locker";
export const SMALL_AQUARIUM_BLOCK_ID = "pelagos:small_aquarium";
export const FLOODLIGHT_BLOCK_ID = "pelagos:floodlight";
export const WALL_SIGN_BLOCK_ID = "pelagos:wall_sign";

export const SEAT_COMPONENT_ID = "pelagos:seat_behavior";
export const BED_COMPONENT_ID = "pelagos:bed_behavior";
export const CHARGER_COMPONENT_ID = "pelagos:charger_behavior";
export const COFFEE_COMPONENT_ID = "pelagos:coffee_machine_behavior";
export const VENDING_COMPONENT_ID = "pelagos:vending_machine_behavior";
export const LOCKER_COMPONENT_ID = "pelagos:locker_behavior";
export const AQUARIUM_COMPONENT_ID = "pelagos:aquarium_behavior";
export const FLOODLIGHT_COMPONENT_ID = "pelagos:floodlight_behavior";
export const WALL_SIGN_COMPONENT_ID = "pelagos:wall_sign_behavior";

const CHARGERS_SHARD_PREFIX = "pelagos:chargers_v1";
const LOCKERS_SHARD_PREFIX = "pelagos:lockers_v1";
const AQUARIUMS_SHARD_PREFIX = "pelagos:aquariums_v1";
const SIGNS_SHARD_PREFIX = "pelagos:signs_v1";
const FLOODLIGHTS_SHARD_PREFIX = "pelagos:floodlights_v1";

export const ITEM_ENERGY_PROP = "pelagos:energy_v1";

/** Capacidades de energía de Baterías y Celdas (para transferencia 1:1 en Cargadores). */
export const ENERGY_CELL_CAPACITIES: Readonly<Record<string, number>> = {
  [BATTERY_ITEM_ID]: 100,
  [ION_BATTERY_ITEM_ID]: 500,
  [POWER_CELL_ITEM_ID]: 200,
  [ION_POWER_CELL_ITEM_ID]: 1000,
};

/** Capacidades exactas de Taquillas (Bloque 3 §4.1). */
export const LOCKER_SLOT_CAPACITIES: Readonly<Record<string, number>> = {
  [STANDING_LOCKER_BLOCK_ID]: 48, // 6x8
  [WALL_LOCKER_BLOCK_ID]: 30, // 5x6
  [WATERPROOF_LOCKER_BLOCK_ID]: 16, // desplegable en agua
};

const LIVE_FISH_ITEM_IDS = new Set<string>([
  ...EDIBLE_FISH_SPECS.map((f) => `pelagos:live_${f.slug}`),
  "pelagos:enzyme_peeper",
]);

export interface ChargerSlotEntry {
  readonly itemId: string;
  currentEnergy: number;
  readonly maxEnergy: number;
}

interface ChargerRecord {
  readonly id: string;
  readonly kind: "battery" | "power_cell";
  readonly maxSlots: number;
  readonly dimensionId: string;
  readonly location: Vector3;
  readonly baseId: string;
  slots: ChargerSlotEntry[];
}

interface LockerStackEntry {
  readonly itemId: string;
  amount: number;
}

interface LockerRecord {
  readonly id: string;
  readonly blockTypeId: string;
  readonly maxSlots: number;
  readonly dimensionId: string;
  readonly location: Vector3;
  stacks: LockerStackEntry[];
}

interface AquariumRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  fishIds: string[];
}

interface SignRecord {
  readonly id: string;
  text: string;
  color: string;
}

interface FloodlightRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  enabled: boolean;
}

interface SeatedPlayerState {
  readonly dimensionId: string;
  readonly seatLocation: Vector3;
}

/**
 * Función pura de transferencia 1:1 neta entre la Red Eléctrica FIFO de la base
 * y una Batería / Celda dentro del Cargador (Bloque 3 §4.1).
 * Retorna la energía exacta transferida (consume exactamente `delta` de la red y suma `delta` a la celda).
 */
export function transferChargerEnergyOneToOne(
  grid: IPowerGridAdapter,
  baseId: string,
  slot: ChargerSlotEntry,
  maxTransferAmount: number,
  infinitePower = false
): number {
  const needed = Math.max(0, slot.maxEnergy - slot.currentEnergy);
  if (needed <= 0 || maxTransferAmount <= 0) return 0;

  let desired = Math.min(needed, maxTransferAmount);
  if (!infinitePower) {
    const stats = grid.getBasePowerStats(baseId);
    if (stats.stored <= 0) return 0;
    desired = Math.min(desired, stats.stored);
    if (desired <= 0) return 0;
    const paid = grid.consumeEnergy(baseId, desired, 10);
    if (!paid) return 0;
  }

  slot.currentEnergy = clamp(slot.currentEnergy + desired, 0, slot.maxEnergy);
  return desired;
}

/**
 * Mobiliario Funcional y Contenedores (Bloque 3 §4.1):
 *  - Silla & Banco: congelan el drenaje de Comida y Agua mientras el jugador está sentado.
 *  - Cama: salta la noche sincronizada con `SolarCycleSystem` (20 min).
 *  - Cargador de Baterías (4 slots) & Cargador de Celdas (2 slots): transferencia 1:1 con `PelagosBridge.getPowerGrid()`.
 *  - Cafetera (+4 Agua gratis) & Máquina de Snacks (+3 Comida, -2 Agua gratis).
 *  - Taquilla Grande (48 slots), Taquilla de Pared (30 slots), Taquilla Impermeable (16 slots).
 *  - Acuario pequeño, Foco submarino y Cartel editable.
 */
export class FurnitureSystem {
  private readonly seated = new Map<string, SeatedPlayerState>();
  private readonly chargers = new Map<string, ChargerRecord>();
  private readonly lockers = new Map<string, LockerRecord>();
  private readonly aquariums = new Map<string, AquariumRecord>();
  private readonly signs = new Map<string, SignRecord>();
  private readonly floodlights = new Map<string, FloodlightRecord>();
  private readonly dispenseCooldown = new Map<string, number>();

  private seatHandle: number | undefined;
  private machineHandle: number | undefined;
  private persistCounter = 0;
  private loaded = false;

  constructor(
    private readonly vitals: VitalsSystem,
    private readonly solarCycle: SolarCycleSystem,
    private readonly baseBuilder: BaseBuilderSystem,
    private readonly gameModes: GameModeManager
  ) {}

  public registerComponents(startupEvent: StartupEvent): void {
    // 1. Silla & Banco
    const seatComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.toggleSeat(event.player, event.block.dimension.id, event.block.location);
      },
    };

    // 2. Cama
    const bedComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handleBedSleep(event.player);
      },
    };

    // 3. Cargador de Baterías & Cargador de Celdas
    const chargerComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.getOrCreateCharger(event.block.typeId, event.block.dimension.id, event.block.location);
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        const id = this.key(event.block.dimension.id, event.block.location);
        this.chargers.delete(id);
        this.saveAll();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const c = this.getOrCreateCharger(
          event.block.typeId,
          event.block.dimension.id,
          event.block.location
        );
        void this.openChargerUi(event.player, c);
      },
    };

    // 4. Cafetera & Máquina de Snacks
    const coffeeComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.dispenseFreeItem(event.player, "pelagos:coffee", "Café (+4 Agua)", "random.fizz");
      },
    };
    const vendingComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.dispenseFreeItem(
          event.player,
          "pelagos:snacks",
          "Snacks (+3 Comida, -2 Agua)",
          "random.pop"
        );
      },
    };

    // 5. Taquillas (48 / 30 / 16 slots)
    const lockerComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.getOrCreateLocker(event.block.typeId, event.block.dimension.id, event.block.location);
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        const id = this.key(event.block.dimension.id, event.block.location);
        const rec = this.lockers.get(id);
        if (rec) {
          for (const st of rec.stacks) {
            try {
              event.block.dimension.spawnItem(
                new ItemStack(st.itemId, st.amount),
                event.block.center()
              );
            } catch {
              // Ignorar
            }
          }
          this.lockers.delete(id);
          this.saveAll();
        }
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const locker = this.getOrCreateLocker(
          event.block.typeId,
          event.block.dimension.id,
          event.block.location
        );
        void this.openLockerUi(event.player, locker);
      },
    };

    // 6. Acuario pequeño
    const aquariumComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const aq = this.getOrCreateAquarium(event.block.dimension.id, event.block.location);
        void this.openAquariumUi(event.player, aq);
      },
      onPlayerBreak: (event) => {
        this.aquariums.delete(this.key(event.block.dimension.id, event.block.location));
        this.saveAll();
      },
    };

    // 7. Foco submarino
    const floodComp: BlockCustomComponent = {
      onPlace: (event) => {
        const id = this.key(event.block.dimension.id, event.block.location);
        this.floodlights.set(id, {
          id,
          dimensionId: event.block.dimension.id,
          location: { x: event.block.x, y: event.block.y, z: event.block.z },
          enabled: true,
        });
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        this.floodlights.delete(this.key(event.block.dimension.id, event.block.location));
        this.saveAll();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const id = this.key(event.block.dimension.id, event.block.location);
        const existing = this.floodlights.get(id) ?? {
          id,
          dimensionId: event.block.dimension.id,
          location: { x: event.block.x, y: event.block.y, z: event.block.z },
          enabled: true,
        };
        existing.enabled = !existing.enabled;
        this.floodlights.set(id, existing);
        this.saveAll();
        event.player.sendMessage(
          `§b[FOCO]§r Foco submarino ${existing.enabled ? "§aENCENDIDO" : "§8APAGADO"}§r.`
        );
      },
    };

    // 8. Cartel editable
    const signComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const id = this.key(event.block.dimension.id, event.block.location);
        void this.openSignUi(event.player, id);
      },
      onPlayerBreak: (event) => {
        this.signs.delete(this.key(event.block.dimension.id, event.block.location));
        this.saveAll();
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(SEAT_COMPONENT_ID, seatComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(BED_COMPONENT_ID, bedComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(CHARGER_COMPONENT_ID, chargerComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(COFFEE_COMPONENT_ID, coffeeComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(VENDING_COMPONENT_ID, vendingComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(LOCKER_COMPONENT_ID, lockerComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(AQUARIUM_COMPONENT_ID, aquariumComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(FLOODLIGHT_COMPONENT_ID, floodComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(WALL_SIGN_COMPONENT_ID, signComp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    PelagosBridge.registerLightSourceProvider(() =>
      Array.from(this.floodlights.values())
        .filter((f) => f.enabled)
        .map((f) => ({
          id: f.id,
          dimensionId: f.dimensionId,
          location: f.location,
          radius: 20,
        }))
    );

    // Exponer comprobación de taquillas/acuarios con objetos para bloquear desconstrucción (Parte 1A §1.4)
    PelagosBridge.setContainerOccupancyChecker((dimensionId, min, max) => {
      for (const locker of this.lockers.values()) {
        if (locker.dimensionId !== dimensionId || locker.stacks.length === 0) continue;
        const l = locker.location;
        if (
          l.x >= min.x && l.x <= max.x &&
          l.y >= min.y && l.y <= max.y &&
          l.z >= min.z && l.z <= max.z
        ) {
          return true;
        }
      }
      for (const aq of this.aquariums.values()) {
        if (aq.dimensionId !== dimensionId || aq.fishIds.length === 0) continue;
        const l = aq.location;
        if (
          l.x >= min.x && l.x <= max.x &&
          l.y >= min.y && l.y <= max.y &&
          l.z >= min.z && l.z <= max.z
        ) {
          return true;
        }
      }
      for (const c of this.chargers.values()) {
        if (c.dimensionId !== dimensionId || c.slots.length === 0) continue;
        const l = c.location;
        if (
          l.x >= min.x && l.x <= max.x &&
          l.y >= min.y && l.y <= max.y &&
          l.z >= min.z && l.z <= max.z
        ) {
          return true;
        }
      }
      return false;
    });

    this.seatHandle = system.runInterval(() => {
      this.tickSeatedPlayers();
    }, 10);

    this.machineHandle = system.runInterval(() => {
      this.tickMachines(2);
    }, 40);
  }

  public dispose(): void {
    if (this.seatHandle !== undefined) system.clearRun(this.seatHandle);
    if (this.machineHandle !== undefined) system.clearRun(this.machineHandle);
    this.seatHandle = undefined;
    this.machineHandle = undefined;
    this.seated.clear();
    this.saveAll();
  }

  public removePlayerById(playerId: string): void {
    this.seated.delete(playerId);
    this.vitals.setPlayerSeated(playerId, false);
  }

  // ── Silla / Banco: congela Comida y Agua ───────────────────────────────────
  private toggleSeat(player: Player, dimensionId: string, loc: Vector3): void {
    if (this.seated.has(player.id)) {
      this.seated.delete(player.id);
      this.vitals.setPlayerSeated(player.id, false);
      player.sendMessage("§7[ASIENTO]§r Te levantaste. Drenaje de Comida y Agua reanudado.");
      return;
    }

    const seatPos: Vector3 = { x: Math.floor(loc.x) + 0.5, y: Math.floor(loc.y) + 0.65, z: Math.floor(loc.z) + 0.5 };
    this.seated.set(player.id, { dimensionId, seatLocation: seatPos });
    this.vitals.setPlayerSeated(player.id, true);
    try {
      player.teleport(seatPos, { dimension: player.dimension });
      player.playSound("step.wood", { volume: 0.5, pitch: 0.9 });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      "§a[ASIENTO]§r Sentado — §bComida y Agua congeladas§r mientras permanezcas aquí (agáchate o muévete para levantarte)."
    );
  }

  private tickSeatedPlayers(): void {
    for (const [playerId, state] of this.seated) {
      const ent = world.getEntity(playerId);
      if (!ent || !ent.isValid) {
        this.seated.delete(playerId);
        this.vitals.setPlayerSeated(playerId, false);
        continue;
      }
      const p = ent as Player;
      const movedAway =
        p.dimension.id !== state.dimensionId ||
        distance3D(p.location, state.seatLocation) > 1.85 ||
        p.isSneaking;

      if (movedAway) {
        this.seated.delete(playerId);
        this.vitals.setPlayerSeated(playerId, false);
        p.sendMessage("§7[ASIENTO]§r Te levantaste. Drenaje de Comida y Agua reanudado.");
      }
    }
  }

  // ── Cama: salta noche sincronizada con SolarCycleSystem ────────────────────
  private handleBedSleep(player: Player): void {
    const advanced = this.solarCycle.skipToNextDawn(true);
    if (advanced <= 0) {
      player.sendMessage("§e[CAMA]§r Ya es de día en el ciclo solar de 20 min. Solo puedes dormir de noche.");
      return;
    }

    try {
      player.camera.fade({
        fadeColor: { red: 0.02, green: 0.04, blue: 0.1 },
        fadeTime: { fadeInTime: 0.4, holdTime: 0.5, fadeOutTime: 0.6 },
      });
      player.playSound("note.chime", { volume: 0.6, pitch: 1.1 });
    } catch {
      // Ignorar
    }
    world.sendMessage(
      `§b[CAMA]§r ${player.name} descansó hasta el amanecer (+${Math.round(advanced / 60)} min saltados en el ciclo solar).`
    );
  }

  // ── Cargadores 1:1 conectados a PelagosBridge.getPowerGrid() ───────────────
  private getOrCreateCharger(
    blockTypeId: string,
    dimensionId: string,
    loc: Vector3
  ): ChargerRecord {
    const id = this.key(dimensionId, loc);
    let rec = this.chargers.get(id);
    if (!rec) {
      const pos = { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) };
      const kind = blockTypeId === POWER_CELL_CHARGER_BLOCK_ID ? "power_cell" : "battery";
      const habitat = PelagosBridge.findHabitatAtLocation(dimensionId, pos);
      const nearestBase = this.baseBuilder.findNearestBase(dimensionId, pos, 24);
      rec = {
        id,
        kind,
        maxSlots: kind === "battery" ? 4 : 2,
        dimensionId,
        location: pos,
        baseId: habitat?.id ?? nearestBase?.id ?? "standalone",
        slots: [],
      };
      this.chargers.set(id, rec);
    }
    return rec;
  }

  private async openChargerUi(player: Player, charger: ChargerRecord): Promise<void> {
    const stats = PelagosBridge.getPowerGrid().getBasePowerStats(charger.baseId);
    const title =
      charger.kind === "battery" ? "Cargador de Baterías (1:1)" : "Cargador de Celdas (1:1)";
    const slotLines =
      charger.slots.length > 0
        ? charger.slots.map((s, idx) => {
            const pct = Math.round((s.currentEnergy / s.maxEnergy) * 100);
            return `${idx + 1}. ${s.itemId.replace("pelagos:", "")}: §e${Math.round(s.currentEnergy)}/${s.maxEnergy} E §7(${pct}%)`;
          })
        : ["§8Sin baterías/celdas insertadas"];

    const form = new ActionFormData()
      .title(title)
      .body(
        [
          `§7Base: §f${charger.baseId} §7(Red: §e${Math.round(stats.stored)}/${Math.round(stats.capacity)} E§7)`,
          `§7Espacios: §f${charger.slots.length}/${charger.maxSlots} §7| Transferencia neta: §a1:1`,
          "",
          ...slotLines,
        ].join("\n")
      )
      .button("Insertar Batería / Celda del inventario")
      .button("Retirar todas las unidades")
      .button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !player.isValid) return;

    if (resp.selection === 0) {
      this.insertCellIntoCharger(player, charger);
    } else if (resp.selection === 1) {
      this.withdrawAllFromCharger(player, charger);
    }
  }

  private insertCellIntoCharger(player: Player, charger: ChargerRecord): void {
    if (charger.slots.length >= charger.maxSlots) {
      player.sendMessage(`§e[CARGADOR]§r Todos los espacios están ocupados (${charger.maxSlots}).`);
      return;
    }

    const allowedIds =
      charger.kind === "battery"
        ? new Set([BATTERY_ITEM_ID, ION_BATTERY_ITEM_ID])
        : new Set([POWER_CELL_ITEM_ID, ION_POWER_CELL_ITEM_ID]);

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv) return;

    for (let i = 0; i < inv.size; i++) {
      const stack = inv.getItem(i);
      if (!stack || !allowedIds.has(stack.typeId)) continue;

      const maxE = ENERGY_CELL_CAPACITIES[stack.typeId] ?? 100;
      const savedE = stack.getDynamicProperty(ITEM_ENERGY_PROP);
      // Si es nueva sin propiedad, simular 50% para que el jugador pueda probar la recarga inmediatamente
      const currentE = typeof savedE === "number" ? clamp(savedE, 0, maxE) : Math.round(maxE * 0.5);

      if (stack.amount <= 1) inv.setItem(i, undefined);
      else {
        stack.amount -= 1;
        inv.setItem(i, stack);
      }

      charger.slots.push({ itemId: stack.typeId, currentEnergy: currentE, maxEnergy: maxE });
      this.saveAll();
      player.sendMessage(
        `§a[CARGADOR]§r Insertado (${Math.round(currentE)}/${maxE} E). Cargando 1:1 desde la base.`
      );
      return;
    }

    player.sendMessage(
      charger.kind === "battery"
        ? "§e[CARGADOR]§r Lleva una Batería (`pelagos:battery` o `pelagos:ion_battery`) en tu inventario."
        : "§e[CARGADOR]§r Lleva una Celda (`pelagos:power_cell` o `pelagos:ion_power_cell`) en tu inventario."
    );
  }

  private withdrawAllFromCharger(player: Player, charger: ChargerRecord): void {
    if (charger.slots.length === 0) {
      player.sendMessage("§7[CARGADOR]§r El cargador está vacío.");
      return;
    }
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    while (charger.slots.length > 0) {
      const entry = charger.slots.pop()!;
      const stack = new ItemStack(entry.itemId, 1);
      const pct = Math.round((entry.currentEnergy / entry.maxEnergy) * 100);
      stack.setDynamicProperty(ITEM_ENERGY_PROP, Math.round(entry.currentEnergy));
      stack.setLore([`§aCarga: ${pct}% (${Math.round(entry.currentEnergy)}/${entry.maxEnergy} E)`]);
      const left = inv ? inv.addItem(stack) : stack;
      if (left) player.dimension.spawnItem(left, player.location);
    }
    this.saveAll();
    player.sendMessage("§a[CARGADOR]§r Unidades retiradas al inventario.");
  }

  private tickMachines(dtSeconds: number): void {
    const grid = PelagosBridge.getPowerGrid();
    const infinite = this.gameModes.hasInfinitePowerAndBlueprints();
    let changed = false;

    // 1. Cargadores 1:1 (velocidad ~5 E/s para baterías, ~10 E/s para celdas)
    for (const c of this.chargers.values()) {
      const ratePerSec = c.kind === "power_cell" ? 10 : 5;
      for (const slot of c.slots) {
        if (slot.currentEnergy >= slot.maxEnergy) continue;
        const moved = transferChargerEnergyOneToOne(
          grid,
          c.baseId,
          slot,
          ratePerSec * dtSeconds,
          infinite
        );
        if (moved > 0) changed = true;
      }
    }

    // 2. Focos submarinos y Acuarios (partículas ligeras)
    for (const fl of this.floodlights.values()) {
      if (!fl.enabled) continue;
      try {
        const dim = world.getDimension(fl.dimensionId);
        dim.spawnParticle("minecraft:endrod", {
          x: fl.location.x + 0.5,
          y: fl.location.y + 0.65,
          z: fl.location.z + 0.5,
        });
      } catch {
        // Ignorar
      }
    }

    this.persistCounter++;
    if (changed && this.persistCounter >= 5) {
      this.persistCounter = 0;
      this.saveAll();
    }
  }

  // ── Cafetera & Máquina de Snacks ───────────────────────────────────────────
  private dispenseFreeItem(player: Player, itemId: string, label: string, soundId: string): void {
    const now = system.currentTick;
    const prev = this.dispenseCooldown.get(player.id) ?? -100;
    if (now - prev < 40) {
      player.sendMessage("§e[ESTACIÓN]§r Preparando siguiente unidad...");
      return;
    }
    this.dispenseCooldown.set(player.id, now);

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const stack = new ItemStack(itemId, 1);
    const left = inv ? inv.addItem(stack) : stack;
    if (left) player.dimension.spawnItem(left, player.location);
    try {
      player.playSound(soundId, { volume: 0.55, pitch: 1.15 });
    } catch {
      // Ignorar
    }
    player.sendMessage(`§a[ESTACIÓN]§r Recibiste: §b${label}§r.`);
  }

  // ── Taquillas (48 / 30 / 16 slots) ─────────────────────────────────────────
  private getOrCreateLocker(
    blockTypeId: string,
    dimensionId: string,
    loc: Vector3
  ): LockerRecord {
    const id = this.key(dimensionId, loc);
    let rec = this.lockers.get(id);
    if (!rec) {
      rec = {
        id,
        blockTypeId,
        maxSlots: LOCKER_SLOT_CAPACITIES[blockTypeId] ?? 16,
        dimensionId,
        location: { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) },
        stacks: [],
      };
      this.lockers.set(id, rec);
    }
    return rec;
  }

  private async openLockerUi(player: Player, locker: LockerRecord): Promise<void> {
    const title =
      locker.maxSlots === 48
        ? "Taquilla Grande (6×8 · 48 slots)"
        : locker.maxSlots === 30
          ? "Taquilla de Pared (5×6 · 30 slots)"
          : "Taquilla Impermeable (16 slots)";

    const form = new ActionFormData()
      .title(title)
      .body(`§7Espacios ocupados: §b${locker.stacks.length}/${locker.maxSlots}§7. Pulsa un objeto para retirarlo:`)
      .button("§a+ Guardar objeto en mano principal");

    for (const s of locker.stacks) {
      form.button(`${s.amount}× ${s.itemId.replace("pelagos:", "").replace("minecraft:", "")}`);
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (resp.selection === 0) {
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (!held) {
        player.sendMessage("§e[TAQUILLA]§r Sostén el objeto que deseas guardar en tu mano principal.");
        return;
      }
      if (locker.stacks.length >= locker.maxSlots) {
        player.sendMessage(`§e[TAQUILLA]§r Capacidad máxima alcanzada (${locker.maxSlots}/${locker.maxSlots}).`);
        return;
      }
      locker.stacks.push({ itemId: held.typeId, amount: held.amount });
      eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
      this.saveAll();
      player.sendMessage(`§a[TAQUILLA]§r Guardado (${locker.stacks.length}/${locker.maxSlots}).`);
      return;
    }

    const idx = resp.selection - 1;
    if (idx < 0 || idx >= locker.stacks.length) return;
    const entry = locker.stacks.splice(idx, 1)[0]!;
    this.saveAll();

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const stack = new ItemStack(entry.itemId, entry.amount);
    const left = inv ? inv.addItem(stack) : stack;
    if (left) player.dimension.spawnItem(left, player.location);
    player.sendMessage(`§b[TAQUILLA]§r Retirado ${entry.amount}× ${entry.itemId}.`);
  }

  // ── Acuario pequeño ────────────────────────────────────────────────────────
  private getOrCreateAquarium(dimensionId: string, loc: Vector3): AquariumRecord {
    const id = this.key(dimensionId, loc);
    let rec = this.aquariums.get(id);
    if (!rec) {
      rec = {
        id,
        dimensionId,
        location: { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) },
        fishIds: [],
      };
      this.aquariums.set(id, rec);
    }
    return rec;
  }

  private async openAquariumUi(player: Player, aq: AquariumRecord): Promise<void> {
    const form = new ActionFormData()
      .title("Acuario Pequeño (8 peces)")
      .body(
        aq.fishIds.length > 0
          ? `§7Peces en exhibición (${aq.fishIds.length}/8):\n` +
              aq.fishIds.map((id) => `• ${id.replace("pelagos:live_", "")}`).join("\n")
          : "§8Acuario vacío (0/8)."
      )
      .button("Añadir pez vivo en mano")
      .button("Retirar último pez")
      .button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !player.isValid) return;

    if (resp.selection === 0) {
      if (aq.fishIds.length >= 8) {
        player.sendMessage("§e[ACUARIO]§r Acuario lleno (8/8).");
        return;
      }
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (!held || !LIVE_FISH_ITEM_IDS.has(held.typeId)) {
        player.sendMessage("§e[ACUARIO]§r Sostén un pez vivo (`pelagos:live_*`) en la mano.");
        return;
      }
      aq.fishIds.push(held.typeId);
      if (held.amount <= 1) eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
      else {
        held.amount -= 1;
        eq!.setEquipment(EquipmentSlot.Mainhand, held);
      }
      this.saveAll();
      player.sendMessage(`§b[ACUARIO]§r Pez añadido (${aq.fishIds.length}/8).`);
    } else if (resp.selection === 1) {
      const fish = aq.fishIds.pop();
      if (!fish) return;
      this.saveAll();
      const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
      const stack = new ItemStack(fish, 1);
      const left = inv ? inv.addItem(stack) : stack;
      if (left) player.dimension.spawnItem(left, player.location);
    }
  }

  // ── Cartel editable ────────────────────────────────────────────────────────
  private async openSignUi(player: Player, id: string): Promise<void> {
    const rec = this.signs.get(id) ?? { id, text: "PELAGOS — Base", color: "§b" };
    if (!player.isSneaking && this.signs.has(id)) {
      player.sendMessage(`${rec.color}[CARTEL]§r ${rec.text} §8(agáchate + toca para editar)`);
      return;
    }

    const modal = new ModalFormData()
      .title("Editar Cartel")
      .textField("Texto del cartel", "Ej. Bahía de Carga", { defaultValue: rec.text });

    const resp = await modal.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !resp.formValues) return;
    const text = String(resp.formValues[0] ?? "").trim().slice(0, 64);
    if (text.length === 0) return;

    this.signs.set(id, { id, text, color: "§b" });
    this.saveAll();
    player.sendMessage(`§b[CARTEL]§r Actualizado: "${text}"`);
  }

  private key(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadAll(): void {
    const parse = <T>(prefix: string): T[] => {
      const raw = loadShardedWorldString(prefix);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? (parsed as T[]) : [];
      } catch {
        return [];
      }
    };
    for (const c of parse<ChargerRecord>(CHARGERS_SHARD_PREFIX)) if (c?.id) this.chargers.set(c.id, c);
    for (const l of parse<LockerRecord>(LOCKERS_SHARD_PREFIX)) if (l?.id) this.lockers.set(l.id, l);
    for (const a of parse<AquariumRecord>(AQUARIUMS_SHARD_PREFIX)) if (a?.id) this.aquariums.set(a.id, a);
    for (const s of parse<SignRecord>(SIGNS_SHARD_PREFIX)) if (s?.id) this.signs.set(s.id, s);
    for (const f of parse<FloodlightRecord>(FLOODLIGHTS_SHARD_PREFIX)) if (f?.id) this.floodlights.set(f.id, f);
  }

  private saveAll(): void {
    saveShardedWorldString(CHARGERS_SHARD_PREFIX, JSON.stringify(Array.from(this.chargers.values())));
    saveShardedWorldString(LOCKERS_SHARD_PREFIX, JSON.stringify(Array.from(this.lockers.values())));
    saveShardedWorldString(AQUARIUMS_SHARD_PREFIX, JSON.stringify(Array.from(this.aquariums.values())));
    saveShardedWorldString(SIGNS_SHARD_PREFIX, JSON.stringify(Array.from(this.signs.values())));
    saveShardedWorldString(FLOODLIGHTS_SHARD_PREFIX, JSON.stringify(Array.from(this.floodlights.values())));
  }
}
