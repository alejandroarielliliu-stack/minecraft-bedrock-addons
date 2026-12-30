import {
  type BlockCustomComponent,
  type Dimension,
  EntityComponentTypes,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { FIRST_AID_KIT_ITEM_ID, FLARE_ITEM_ID } from "../config/gear.js";
import { SEA_LEVEL_Y } from "../config/zones.js";
import {
  PelagosBridge,
  type HabitatSafeContext,
  type IPart1HabitatProvider,
} from "../contracts/part1Bridge.js";
import { clamp, distance3D } from "../core/mathUtils.js";
import { tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { BeaconSystem } from "./beacons.js";
import { RADIO_CONSOLE_BLOCK_ID } from "./radio.js";

export const FABRICATOR_BLOCK_ID = "pelagos:fabricator";
export const MEDKIT_FABRICATOR_BLOCK_ID = "pelagos:medkit_fabricator";
export const MEDKIT_FABRICATOR_COMPONENT_ID = "pelagos:medkit_fabricator_behavior";
export const LIFEPOD_LOCKER_BLOCK_ID = "pelagos:lifepod_locker";
export const LIFEPOD_LOCKER_COMPONENT_ID = "pelagos:lifepod_locker_behavior";
export const LIFEPOD_VISUAL_ENTITY_ID = "pelagos:lifepod_5";

const LIFEPOD_SHARD_PREFIX = "pelagos:lifepod5_v1";
const MEDKITS_SHARD_PREFIX = "pelagos:medkit_fabs_v1";

/** Parte 3 §1.1: genera 1 Botiquín cada 10 a 30 minutos reales (600..1800 s). */
export const MEDKIT_MIN_INTERVAL_SECONDS = 10 * 60;
export const MEDKIT_MAX_INTERVAL_SECONDS = 30 * 60;

/** Inventario inicial exacto de la taquilla de Cápsula Salvavidas 5 (§1.1). */
export const LIFEPOD_STARTER_SUPPLIES: readonly { itemId: string; count: number; label: string }[] = [
  { itemId: "pelagos:filtered_water", count: 2, label: "Agua Filtrada" },
  { itemId: "pelagos:nutrient_block", count: 2, label: "Bloque de Nutrientes" },
  { itemId: FLARE_ITEM_ID, count: 2, label: "Bengala" },
];

export interface MedkitFabricatorState {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  hasMedkit: boolean;
  elapsedSeconds: number;
  targetSeconds: number;
}

interface LifepodRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly origin: Vector3;
  readonly size: { x: number; y: number; z: number };
  starterItems: { itemId: string; count: number; label: string }[];
  visualEntityId?: string;
}

export function rollMedkitIntervalSeconds(random: () => number = Math.random): number {
  return Math.round(
    MEDKIT_MIN_INTERVAL_SECONDS +
      clamp(random(), 0, 1) * (MEDKIT_MAX_INTERVAL_SECONDS - MEDKIT_MIN_INTERVAL_SECONDS)
  );
}

/**
 * Función pura de avance del Fabricador de Botiquines (Bloque 3 §1.1):
 *  - Almacena 1 Botiquín a la vez (`hasMedkit`).
 *  - Cuando está lleno no acumula tiempo extra; al retirarlo reinicia contador entre 10 y 30 min.
 */
export function stepMedkitFabricator(
  state: MedkitFabricatorState,
  dtSeconds: number
): MedkitFabricatorState {
  if (state.hasMedkit) {
    return state;
  }
  const nextElapsed = state.elapsedSeconds + Math.max(0, dtSeconds);
  if (nextElapsed >= state.targetSeconds) {
    return {
      ...state,
      hasMedkit: true,
      elapsedSeconds: state.targetSeconds,
    };
  }
  return {
    ...state,
    elapsedSeconds: nextElapsed,
  };
}

/**
 * Cápsula Salvavidas 5 (Lifepod 5), Taquilla Inicial y Fabricador de Botiquines (Bloque 3 §1.1).
 * Se registra como hábitat `kind: "lifepod"` en `PelagosBridge` (punto seguro de O2 y Checkpoint).
 */
export class LifepodSystem {
  private lifepod: LifepodRecord | undefined;
  private readonly medkitFabs = new Map<string, MedkitFabricatorState>();
  private runHandle: number | undefined;
  private persistCounter = 0;
  private loaded = false;

  constructor(private readonly beacons: BeaconSystem) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const medkitComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.getOrCreateMedkitFab(event.block.dimension.id, event.block.location, false);
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        const id = this.blockKey(event.block.dimension.id, event.block.location);
        this.medkitFabs.delete(id);
        this.saveAll();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const fab = this.getOrCreateMedkitFab(event.block.dimension.id, event.block.location, true);
        this.handleMedkitWithdraw(event.player, fab);
      },
    };

    const lockerComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        void this.openStarterLockerUi(event.player);
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(
      MEDKIT_FABRICATOR_COMPONENT_ID,
      medkitComp
    );
    startupEvent.blockComponentRegistry.registerCustomComponent(
      LIFEPOD_LOCKER_COMPONENT_ID,
      lockerComp
    );
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    // Registrar Cápsula Salvavidas 5 como hábitat válido (O2 + Checkpoint) en PelagosBridge
    const provider: IPart1HabitatProvider = {
      getPlayerHabitat: (player) => this.getHabitatIfInside(player.dimension.id, player.location),
      findHabitatAtLocation: (dimId, loc) => this.getHabitatIfInside(dimId, loc),
      getHabitatById: (id) => (this.lifepod && id === this.lifepod.id ? this.toHabitatContext(this.lifepod) : undefined),
    };
    PelagosBridge.registerHabitatProvider(provider, false);

    this.runHandle = system.runInterval(() => {
      this.tick(5);
    }, 100);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveAll();
  }

  public hasLifepod(): boolean {
    return this.lifepod !== undefined;
  }

  /**
   * Despliega la Cápsula Salvavidas 5 flotando en la superficie (Y=SEA_LEVEL_Y) con:
   *  - Fabricador (`pelagos:fabricator`)
   *  - Fabricador de Botiquines (`pelagos:medkit_fabricator`, empieza con 1 botiquín listo)
   *  - Radio averiada (`pelagos:radio_console`)
   *  - Taquilla inicial (2 Aguas Filtradas, 2 Bloques Nutritivos, 2 Bengalas)
   */
  public spawnLifepod5(dimension: Dimension, centerX: number, centerZ: number): Vector3 | undefined {
    // Revisar el volumen antes de colocar o renovar suministros.
    if (this.lifepod || dimension.id !== "minecraft:overworld") return undefined;
    let water = 0;
    for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
      for (let y = 0; y < 4; y++) {
        const cell = tryGetBlock(dimension, {
          x: Math.floor(centerX) + x, y: SEA_LEVEL_Y + y, z: Math.floor(centerZ) + z,
        });
        if (!cell || (!cell.isAir && cell.typeId !== "minecraft:water")) return undefined;
        if (!y && cell.typeId === "minecraft:water") water++;
      }
    }
    if (!water) return undefined;
    const ox = Math.floor(centerX) - 2;
    const oy = SEA_LEVEL_Y;
    const oz = Math.floor(centerZ) - 2;
    const w = 5;
    const h = 4;
    const l = 5;

    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        for (let dz = 0; dz < l; dz++) {
          const blk = tryGetBlock(dimension, { x: ox + dx, y: oy + dy, z: oz + dz });
          if (!blk) continue;

          const edgeX = dx === 0 || dx === w - 1;
          const edgeY = dy === 0 || dy === h - 1;
          const edgeZ = dz === 0 || dz === l - 1;

          if (!edgeX && !edgeY && !edgeZ) {
            blk.setType("minecraft:air");
            continue;
          }

          // Escotilla superior abierta/trampilla para entrar desde superficie
          if (dy === h - 1 && dx === 2 && dz === 2) {
            blk.setType("minecraft:copper_trapdoor");
            continue;
          }
          // Escotilla inferior submarina (abierta al fondo para sumergirse)
          if (dy === 0 && dx === 2 && dz === 2) {
            blk.setType("minecraft:copper_trapdoor");
            continue;
          }

          if (dy === h - 1) {
            blk.setType(edgeX || edgeZ ? "minecraft:waxed_cut_copper" : "minecraft:glass");
          } else if (dy === 0) {
            blk.setType(edgeX && edgeZ ? "minecraft:oxidized_cut_copper" : "minecraft:waxed_cut_copper");
          } else if (edgeX && edgeZ) {
            blk.setType("minecraft:oxidized_cut_copper");
          } else if (dy === 2 && (dx === 2 || dz === 2)) {
            blk.setType("minecraft:glass");
          } else {
            blk.setType("minecraft:white_concrete");
          }
        }
      }
    }

    // Estaciones interiores de la Cápsula 5
    const fabLoc: Vector3 = { x: ox + 1, y: oy + 1, z: oz + 1 };
    const medLoc: Vector3 = { x: ox + 3, y: oy + 1, z: oz + 1 };
    const radLoc: Vector3 = { x: ox + 1, y: oy + 1, z: oz + 3 };
    const locLoc: Vector3 = { x: ox + 3, y: oy + 1, z: oz + 3 };
    const lightLoc: Vector3 = { x: ox + 2, y: oy + 2, z: oz + 1 };

    tryGetBlock(dimension, fabLoc)?.setType(FABRICATOR_BLOCK_ID);
    tryGetBlock(dimension, medLoc)?.setType(MEDKIT_FABRICATOR_BLOCK_ID);
    tryGetBlock(dimension, radLoc)?.setType(RADIO_CONSOLE_BLOCK_ID);
    tryGetBlock(dimension, locLoc)?.setType(LIFEPOD_LOCKER_BLOCK_ID);
    tryGetBlock(dimension, lightLoc)?.setType("minecraft:sea_lantern");

    this.getOrCreateMedkitFab(dimension.id, medLoc, true);

    this.lifepod = {
      id: "lifepod_5",
      dimensionId: dimension.id,
      origin: { x: ox, y: oy, z: oz },
      size: { x: w, y: h, z: l },
      starterItems: LIFEPOD_STARTER_SUPPLIES.map((s) => ({ ...s })),
    };

    this.beacons.registerCustomPing(
      "poi:lifepod_5",
      "Cápsula Salvavidas 5",
      dimension.id,
      { x: ox + 2, y: oy + 1, z: oz + 2 },
      "§a",
      "lifepod"
    );

    this.ensureVisualEntity(dimension);
    this.saveAll();
    return { x: ox + 2.5, y: oy + 1.0, z: oz + 2.5 };
  }

  /**
   * Asegura que la entidad visual 3D anclada `pelagos:lifepod_5` (sin gravedad, invulnerable,
   * sin colisión bloqueante) esté sincronizada sobre la Cápsula Salvavidas 5.
   */
  public ensureVisualEntity(dimension?: Dimension): boolean {
    if (!this.lifepod) return false;
    const lp = this.lifepod;
    const anchor: Vector3 = {
      x: lp.origin.x + lp.size.x * 0.5,
      y: lp.origin.y + 0.1,
      z: lp.origin.z + lp.size.z * 0.5,
    };

    if (lp.visualEntityId) {
      try {
        const existing = world.getEntity(lp.visualEntityId);
        if (existing?.isValid) return true;
      } catch {
        // Re-buscar o re-spawnear
      }
    }

    let dim: Dimension;
    try {
      dim = dimension ?? world.getDimension(lp.dimensionId);
    } catch {
      return false;
    }

    try {
      const nearby = dim.getEntities({
        type: LIFEPOD_VISUAL_ENTITY_ID,
        location: anchor,
        maxDistance: 6,
      });
      if (nearby.length > 0 && nearby[0]?.isValid) {
        lp.visualEntityId = nearby[0].id;
        return true;
      }
      const spawned = dim.spawnEntity(LIFEPOD_VISUAL_ENTITY_ID, anchor);
      spawned.addTag("pelagos_lifepod_visual");
      lp.visualEntityId = spawned.id;
      return true;
    } catch {
      return false;
    }
  }

  private getHabitatIfInside(dimensionId: string, loc: Vector3): HabitatSafeContext | undefined {
    if (!this.lifepod || this.lifepod.dimensionId !== dimensionId) return undefined;
    const lp = this.lifepod;
    const inside =
      loc.x >= lp.origin.x + 0.5 &&
      loc.x <= lp.origin.x + lp.size.x - 0.5 &&
      loc.y >= lp.origin.y + 0.5 &&
      loc.y <= lp.origin.y + lp.size.y - 0.5 &&
      loc.z >= lp.origin.z + 0.5 &&
      loc.z <= lp.origin.z + lp.size.z - 0.5;
    return inside ? this.toHabitatContext(lp) : undefined;
  }

  private toHabitatContext(lp: LifepodRecord): HabitatSafeContext {
    return {
      kind: "lifepod",
      id: lp.id,
      dimensionId: lp.dimensionId,
      respawnLocation: {
        x: lp.origin.x + lp.size.x * 0.5,
        y: lp.origin.y + 1.0,
        z: lp.origin.z + lp.size.z * 0.5,
      },
      hasPower: true,
      isFlooded: false,
      isAboveWater: true,
    };
  }

  private getOrCreateMedkitFab(
    dimensionId: string,
    loc: Vector3,
    startFull: boolean
  ): MedkitFabricatorState {
    const id = this.blockKey(dimensionId, loc);
    let fab = this.medkitFabs.get(id);
    if (!fab) {
      const target = rollMedkitIntervalSeconds();
      fab = {
        id,
        dimensionId,
        location: { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) },
        hasMedkit: startFull,
        elapsedSeconds: startFull ? target : 0,
        targetSeconds: target,
      };
      this.medkitFabs.set(id, fab);
    }
    return fab;
  }

  private handleMedkitWithdraw(player: Player, fab: MedkitFabricatorState): void {
    if (!fab.hasMedkit) {
      const remSec = Math.max(1, fab.targetSeconds - fab.elapsedSeconds);
      const mins = Math.floor(remSec / 60);
      const secs = Math.floor(remSec % 60);
      player.sendMessage(
        `§e[BOTIQUINES]§r Fabricando próximo Botiquín — tiempo restante: §f${mins}m ${secs}s§r.`
      );
      return;
    }

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const stack = new ItemStack(FIRST_AID_KIT_ITEM_ID, 1);
    const left = inv ? inv.addItem(stack) : stack;
    if (left) player.dimension.spawnItem(left, player.location);

    fab.hasMedkit = false;
    fab.elapsedSeconds = 0;
    fab.targetSeconds = rollMedkitIntervalSeconds();
    this.saveAll();

    try {
      player.playSound("random.pop", { volume: 0.7, pitch: 1.25 });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      `§a[BOTIQUINES]§r Botiquín (+50 HP) retirado. Próxima unidad lista en ~${Math.round(fab.targetSeconds / 60)} min.`
    );
  }

  private async openStarterLockerUi(player: Player): Promise<void> {
    if (!this.lifepod) {
      this.lifepod = {
        id: "lifepod_5",
        dimensionId: player.dimension.id,
        origin: { x: Math.floor(player.location.x) - 2, y: SEA_LEVEL_Y, z: Math.floor(player.location.z) - 2 },
        size: { x: 5, y: 4, z: 5 },
        starterItems: LIFEPOD_STARTER_SUPPLIES.map((s) => ({ ...s })),
      };
    }

    const items = this.lifepod.starterItems.filter((i) => i.count > 0);
    if (items.length === 0) {
      player.sendMessage("§7[CÁPSULA 5]§r La taquilla de suministros iniciales está vacía.");
      return;
    }

    const form = new ActionFormData()
      .title("Taquilla — Cápsula Salvavidas 5")
      .body("Suministros de emergencia incluidos en la Cápsula 5:");

    form.button("Retirar TODOS los suministros");
    for (const entry of items) {
      form.button(`${entry.count}× ${entry.label}`);
    }

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const give = (itemId: string, count: number) => {
      const stack = new ItemStack(itemId, count);
      const left = inv ? inv.addItem(stack) : stack;
      if (left) player.dimension.spawnItem(left, player.location);
    };

    if (resp.selection === 0) {
      for (const entry of items) {
        give(entry.itemId, entry.count);
        entry.count = 0;
      }
      this.saveAll();
      player.sendMessage("§a[CÁPSULA 5]§r Todos los suministros iniciales retirados.");
      return;
    }

    const chosen = items[resp.selection - 1];
    if (!chosen || chosen.count <= 0) return;
    give(chosen.itemId, chosen.count);
    chosen.count = 0;
    this.saveAll();
    player.sendMessage(`§a[CÁPSULA 5]§r Retiraste ${chosen.label}.`);
  }

  private tick(dtSeconds: number): void {
    let changed = false;
    for (const [id, fab] of this.medkitFabs) {
      const next = stepMedkitFabricator(fab, dtSeconds);
      if (next !== fab) {
        this.medkitFabs.set(id, next);
        changed = true;
      }
    }

    if (this.lifepod) {
      const center: Vector3 = {
        x: this.lifepod.origin.x + this.lifepod.size.x * 0.5,
        y: this.lifepod.origin.y + 1,
        z: this.lifepod.origin.z + this.lifepod.size.z * 0.5,
      };
      const near = world
        .getAllPlayers()
        .some((p) => p.isValid && p.dimension.id === this.lifepod!.dimensionId && distance3D(p.location, center) <= 48);
      if (near) {
        const prevId = this.lifepod.visualEntityId;
        this.ensureVisualEntity();
        if (this.lifepod.visualEntityId !== prevId) {
          changed = true;
        }
      }
    }

    this.persistCounter++;
    if (changed && this.persistCounter >= 6) {
      this.persistCounter = 0;
      this.saveAll();
    }
  }

  private blockKey(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadAll(): void {
    const lpRaw = loadShardedWorldString(LIFEPOD_SHARD_PREFIX);
    if (lpRaw.length > 0) {
      try {
        this.lifepod = JSON.parse(lpRaw) as LifepodRecord;
      } catch {
        // Ignorar
      }
    }

    const medRaw = loadShardedWorldString(MEDKITS_SHARD_PREFIX);
    if (medRaw.length > 0) {
      try {
        const list = JSON.parse(medRaw) as MedkitFabricatorState[];
        if (Array.isArray(list)) {
          for (const f of list) if (f?.id) this.medkitFabs.set(f.id, f);
        }
      } catch {
        // Ignorar
      }
    }
  }

  private saveAll(): void {
    if (this.lifepod) {
      saveShardedWorldString(LIFEPOD_SHARD_PREFIX, JSON.stringify(this.lifepod));
    }
    saveShardedWorldString(
      MEDKITS_SHARD_PREFIX,
      JSON.stringify(Array.from(this.medkitFabs.values()))
    );
  }
}
