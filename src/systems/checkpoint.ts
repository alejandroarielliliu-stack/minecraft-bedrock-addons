import {
  type BlockCustomComponent,
  type Dimension,
  EntityComponentTypes,
  EquipmentSlot,
  ItemStack,
  Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import {
  ALWAYS_KEPT_STORY_IDS,
  ALWAYS_KEPT_TOOL_IDS,
  DEATH_CACHE_BLOCK_ID,
} from "../config/gear.js";
import { PelagosBridge, type HabitatKind } from "../contracts/part1Bridge.js";
import { isSurvivalLikeGameMode, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { GameModeManager } from "./gameModes.js";

export const DEATH_CACHE_COMPONENT_ID = "pelagos:death_cache_behavior";

const CHECKPOINT_PLAYER_PROP = "pelagos:checkpoint_v1";
const DEATH_CACHES_SHARD_PREFIX = "pelagos:death_caches_v1";

interface SerializedItemEntry {
  readonly typeId: string;
  readonly amount: number;
}

interface PlayerCheckpointRecord {
  readonly habitatId: string;
  readonly habitatKind: HabitatKind;
  readonly dimensionId: string;
  readonly respawnLocation: Vector3;
  /** Mapa `itemId -> cantidad` asegurada en la última visita a un hábitat válido. */
  readonly securedCounts: Record<string, number>;
}

interface PendingRespawnPayload {
  readonly respawnDimensionId: string;
  readonly respawnLocation: Vector3;
  readonly keptItems: SerializedItemEntry[];
  readonly keptArmor: Partial<Record<EquipmentSlot, string>>;
  readonly lostCount: number;
  readonly deathLocation: Vector3;
}

interface DeathCacheRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly ownerName: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  readonly items: SerializedItemEntry[];
}

export interface DeathPartitionResult {
  readonly kept: SerializedItemEntry[];
  readonly lost: SerializedItemEntry[];
  readonly bonusKeptItemId?: string;
}

/**
 * Función pura de partición de inventario al morir (Parte 2 §1.3):
 *  - Siempre conserva herramientas (`ALWAYS_KEPT_TOOL_IDS`) y objetos de historia (`ALWAYS_KEPT_STORY_IDS`).
 *  - Conserva hasta las cantidades aseguradas en la última visita a un hábitat válido.
 *  - De los objetos nuevos adquiridos desde la última visita, conserva 1 objeto aleatorio nuevo.
 *  - El resto pasa a `lost` para depositarse sin despawn en el lugar de muerte.
 */
export function partitionDeathInventory(
  currentItems: readonly SerializedItemEntry[],
  securedCounts: Readonly<Record<string, number>>,
  random: () => number = Math.random
): DeathPartitionResult {
  const remainingSecured: Record<string, number> = { ...securedCounts };
  const kept: SerializedItemEntry[] = [];
  const newlyAcquiredUnits: string[] = [];

  for (const entry of currentItems) {
    if (entry.amount <= 0) continue;

    if (ALWAYS_KEPT_TOOL_IDS.has(entry.typeId) || ALWAYS_KEPT_STORY_IDS.has(entry.typeId)) {
      kept.push({ typeId: entry.typeId, amount: entry.amount });
      continue;
    }

    const sec = remainingSecured[entry.typeId] ?? 0;
    const keptFromSecured = Math.min(entry.amount, sec);
    if (keptFromSecured > 0) {
      kept.push({ typeId: entry.typeId, amount: keptFromSecured });
      remainingSecured[entry.typeId] = sec - keptFromSecured;
    }

    const extraNew = entry.amount - keptFromSecured;
    for (let i = 0; i < extraNew; i++) {
      newlyAcquiredUnits.push(entry.typeId);
    }
  }

  let bonusKeptItemId: string | undefined;
  if (newlyAcquiredUnits.length > 0) {
    const idx = Math.floor(random() * newlyAcquiredUnits.length);
    bonusKeptItemId = newlyAcquiredUnits.splice(idx, 1)[0];
    if (bonusKeptItemId) {
      kept.push({ typeId: bonusKeptItemId, amount: 1 });
    }
  }

  // Agrupar conservados y perdidos por typeId (evita pilas divididas innecesarias)
  const keptMap = new Map<string, number>();
  for (const entry of kept) {
    keptMap.set(entry.typeId, (keptMap.get(entry.typeId) ?? 0) + entry.amount);
  }
  const mergedKept: SerializedItemEntry[] = [];
  for (const [typeId, amount] of keptMap.entries()) {
    mergedKept.push({ typeId, amount });
  }

  const lostMap = new Map<string, number>();
  for (const id of newlyAcquiredUnits) {
    lostMap.set(id, (lostMap.get(id) ?? 0) + 1);
  }
  const lost: SerializedItemEntry[] = [];
  for (const [typeId, amount] of lostMap.entries()) {
    lost.push({ typeId, amount });
  }

  return { kept: mergedKept, lost, bonusKeptItemId };
}

/**
 * Sistema de Checkpoint de Inventario al Morir (Parte 2 §1.3).
 *  - Entrar a Cápsula Salvavidas, Base (incluso sin energía) o Cyclops guarda inventario.
 *  - Seamoth explícitamente NO guarda inventario.
 *  - Los objetos perdidos al morir quedan guardados en una Baliza/Caja de Recuperación
 *    persistente (`pelagos:death_cache`) en el punto de muerte sin despawn.
 */
export class CheckpointSystem {
  private readonly checkpoints = new Map<string, PlayerCheckpointRecord>();
  private readonly lastSnapshots = new Map<
    string,
    { items: SerializedItemEntry[]; armor: Partial<Record<EquipmentSlot, string>> }
  >();
  private readonly pendingRespawns = new Map<string, PendingRespawnPayload>();
  private readonly deathCaches = new Map<string, DeathCacheRecord>();
  private readonly lastVisitedHabitatId = new Map<string, string>();
  private runHandle: number | undefined;
  private loaded = false;

  constructor(private readonly gameModes: GameModeManager) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const cacheComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handleDeathCacheInteract(event.player, event.block.dimension, event.block.location);
      },
      onPlayerBreak: (event) => {
        if (!event.player) return;
        this.handleDeathCacheInteract(event.player, event.block.dimension, event.block.location, true);
      },
    };
    startupEvent.blockComponentRegistry.registerCustomComponent(
      DEATH_CACHE_COMPONENT_ID,
      cacheComp
    );
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadDeathCaches();

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, 20);

    world.afterEvents.entityDie.subscribe((event) => {
      if (event.deadEntity instanceof Player) {
        this.handlePlayerDeath(event.deadEntity);
      }
    });

    world.afterEvents.playerSpawn.subscribe((event) => {
      if (!event.initialSpawn) {
        this.handlePlayerRespawn(event.player);
      } else {
        this.loadPlayerCheckpoint(event.player);
        // En Hardcore, si murió previamente en esta partida, mantener Spectator
        if (this.gameModes.isHardcore() && this.gameModes.isHardcoreDead(event.player)) {
          this.gameModes.enforceHardcoreDeath(event.player);
        }
      }
    });
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
  }

  public getCheckpoint(playerId: string): PlayerCheckpointRecord | undefined {
    return this.checkpoints.get(playerId);
  }

  public getDeathCacheCount(): number {
    return this.deathCaches.size;
  }

  public removePlayerById(playerId: string): void {
    this.lastSnapshots.delete(playerId);
    this.lastVisitedHabitatId.delete(playerId);
  }

  /** Registra manualmente un checkpoint (útil al construir/entrar en la Cápsula Salvavidas). */
  public saveCheckpointForPlayer(
    player: Player,
    habitatId: string,
    habitatKind: HabitatKind,
    respawnLocation: Vector3
  ): void {
    const snapshot = this.capturePlayerInventory(player);
    const counts: Record<string, number> = {};
    for (const item of snapshot.items) {
      counts[item.typeId] = (counts[item.typeId] ?? 0) + item.amount;
    }

    const record: PlayerCheckpointRecord = {
      habitatId,
      habitatKind,
      dimensionId: player.dimension.id,
      respawnLocation: {
        x: Math.round(respawnLocation.x * 10) / 10,
        y: Math.round(respawnLocation.y * 10) / 10,
        z: Math.round(respawnLocation.z * 10) / 10,
      },
      securedCounts: counts,
    };

    this.checkpoints.set(player.id, record);
    try {
      player.setDynamicProperty(CHECKPOINT_PLAYER_PROP, JSON.stringify(record));
    } catch {
      // Ignorar si excede o desconectó
    }
  }

  private tick(): void {
    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;

      if (!this.checkpoints.has(player.id)) {
        this.loadPlayerCheckpoint(player);
      }

      // Actualizar snapshot en vivo para poder restaurar inventario exacto tras morir
      if (isSurvivalLikeGameMode(player)) {
        this.lastSnapshots.set(player.id, this.capturePlayerInventory(player));
      }

      // Comprobar entrada a hábitat válido (Cápsula, Base incluso sin energía, Cyclops; Seamoth NO)
      const habitat = PelagosBridge.getPlayerHabitat(player);
      const vehicle = PelagosBridge.getPlayerVehicle(player);

      let validId: string | undefined;
      let validKind: HabitatKind | undefined;
      let respawnLoc: Vector3 | undefined;

      if (habitat) {
        validId = habitat.id;
        validKind = habitat.kind;
        respawnLoc = habitat.respawnLocation;
      } else if (vehicle && vehicle.isValidCheckpoint && vehicle.kind === "cyclops") {
        validId = vehicle.entityId;
        validKind = "cyclops";
        respawnLoc = vehicle.respawnLocation ?? player.location;
      }

      if (validId && validKind && respawnLoc) {
        const prevVisited = this.lastVisitedHabitatId.get(player.id);
        if (prevVisited !== validId) {
          this.lastVisitedHabitatId.set(player.id, validId);
          this.saveCheckpointForPlayer(player, validId, validKind, respawnLoc);
          player.sendMessage("§3[PELAGOS]§r Inventario asegurado en el hábitat actual.");
        }
      } else {
        this.lastVisitedHabitatId.delete(player.id);
      }
    }
  }

  private handlePlayerDeath(player: Player): void {
    // En modo Extremo: 1 sola vida
    if (this.gameModes.enforceHardcoreDeath(player)) {
      return;
    }

    if (this.gameModes.isCreative(player)) {
      return;
    }

    const checkpoint = this.checkpoints.get(player.id);
    const snapshot = this.lastSnapshots.get(player.id) ?? this.capturePlayerInventory(player);
    const deathLoc: Vector3 = {
      x: Math.floor(player.location.x),
      y: Math.floor(player.location.y),
      z: Math.floor(player.location.z),
    };
    const deathDim = player.dimension;

    const partition = partitionDeathInventory(
      snapshot.items,
      checkpoint?.securedCounts ?? {}
    );

    // Retirar drops vanilla cercanos para que no haya duplicación ni despawn a los 5 min
    system.run(() => {
      try {
        const nearbyDrops = deathDim.getEntities({
          type: "minecraft:item",
          location: deathLoc,
          maxDistance: 5,
        });
        for (const drop of nearbyDrops) {
          if (drop.isValid) {
            drop.remove();
          }
        }
      } catch {
        // Ignorar
      }
    });

    // Depositar objetos perdidos en una Caja de Recuperación persistente (sin despawn)
    if (partition.lost.length > 0) {
      this.createDeathCache(player, deathDim, deathLoc, partition.lost);
    }

    if (checkpoint) {
      this.pendingRespawns.set(player.id, {
        respawnDimensionId: checkpoint.dimensionId,
        respawnLocation: checkpoint.respawnLocation,
        keptItems: partition.kept,
        keptArmor: snapshot.armor,
        lostCount: partition.lost.reduce((acc, e) => acc + e.amount, 0),
        deathLocation: deathLoc,
      });
    } else {
      this.pendingRespawns.set(player.id, {
        respawnDimensionId: deathDim.id,
        respawnLocation: player.location,
        keptItems: partition.kept,
        keptArmor: snapshot.armor,
        lostCount: partition.lost.reduce((acc, e) => acc + e.amount, 0),
        deathLocation: deathLoc,
      });
    }
  }

  private handlePlayerRespawn(player: Player): void {
    const pending = this.pendingRespawns.get(player.id);
    if (!pending) return;
    this.pendingRespawns.delete(player.id);

    system.run(() => {
      if (!player.isValid) return;

      // Limpiar inventario y restaurar exactamente lo conservado (herramientas, historia, asegurado + 1 nuevo)
      const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
      if (inv) {
        inv.clearAll();
        for (const entry of pending.keptItems) {
          let remaining = entry.amount;
          while (remaining > 0) {
            const batch = Math.min(64, remaining);
            try {
              const leftover = inv.addItem(new ItemStack(entry.typeId, batch));
              if (leftover) {
                player.dimension.spawnItem(leftover, player.location);
              }
            } catch {
              break;
            }
            remaining -= batch;
          }
        }
      }

      const eq = player.getComponent(EntityComponentTypes.Equippable);
      if (eq) {
        for (const [slot, itemId] of Object.entries(pending.keptArmor)) {
          if (!itemId) continue;
          try {
            eq.setEquipment(slot as EquipmentSlot, new ItemStack(itemId, 1));
          } catch {
            // Ignorar
          }
        }
      }

      // Teletransportar al último hábitat válido si existe
      const checkpoint = this.checkpoints.get(player.id);
      if (checkpoint) {
        try {
          const targetDim = world.getDimension(checkpoint.dimensionId);
          player.teleport(checkpoint.respawnLocation, { dimension: targetDim });
        } catch {
          // Ignorar si dimensión inválida
        }
      }

      if (pending.lostCount > 0) {
        player.sendMessage(
          `§e[PELAGOS]§r Reapareciste en tu último hábitat conservando herramientas, historia, inventario asegurado y 1 objeto nuevo. Tus §c${pending.lostCount}§r objetos perdidos están seguros (sin despawn) en §bX=${pending.deathLocation.x} Y=${pending.deathLocation.y} Z=${pending.deathLocation.z}§r.`
        );
      } else {
        player.sendMessage(
          "§3[PELAGOS]§r Reapareciste en tu último hábitat con tu equipo asegurado."
        );
      }
    });
  }

  private createDeathCache(
    player: Player,
    dimension: Dimension,
    location: Vector3,
    items: SerializedItemEntry[]
  ): void {
    const loc = { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) };
    const key = `${dimension.id}:${loc.x},${loc.y},${loc.z}`;

    const existing = this.deathCaches.get(key);
    const merged = existing ? [...existing.items, ...items] : [...items];

    this.deathCaches.set(key, {
      id: key,
      ownerId: player.id,
      ownerName: player.name,
      dimensionId: dimension.id,
      location: loc,
      items: merged,
    });
    this.saveDeathCaches();

    system.run(() => {
      const block = tryGetBlock(dimension, loc);
      if (!block) return;
      try {
        const isWater = block.typeId === "minecraft:water" || block.typeId === "minecraft:flowing_water";
        block.setType(DEATH_CACHE_BLOCK_ID);
        if (isWater) {
          block.setWaterlogged(true);
        }
      } catch {
        // Ignorar si el chunk no es editable
      }
    });
  }

  private handleDeathCacheInteract(
    player: Player,
    dimension: Dimension,
    location: Vector3,
    alreadyBroken = false
  ): void {
    const key = `${dimension.id}:${Math.floor(location.x)},${Math.floor(location.y)},${Math.floor(location.z)}`;
    const record = this.deathCaches.get(key);
    if (!record) return;

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    for (const entry of record.items) {
      let remaining = entry.amount;
      while (remaining > 0) {
        const batch = Math.min(64, remaining);
        try {
          const stack = new ItemStack(entry.typeId, batch);
          const leftover = inv ? inv.addItem(stack) : stack;
          if (leftover) {
            dimension.spawnItem(leftover, player.location);
          }
        } catch {
          break;
        }
        remaining -= batch;
      }
    }

    this.deathCaches.delete(key);
    this.saveDeathCaches();

    if (!alreadyBroken) {
      const block = tryGetBlock(dimension, location);
      if (block) {
        try {
          block.setType(block.isWaterlogged ? "minecraft:water" : "minecraft:air");
        } catch {
          // Ignorar
        }
      }
    }

    try {
      player.playSound("random.orb", { volume: 0.7, pitch: 1.2 });
    } catch {
      // Ignorar
    }
    player.sendMessage("§a[PELAGOS]§r Recuperaste tus objetos perdidos del lugar de muerte.");
  }

  private capturePlayerInventory(player: Player): {
    items: SerializedItemEntry[];
    armor: Partial<Record<EquipmentSlot, string>>;
  } {
    const items: SerializedItemEntry[] = [];
    const armor: Partial<Record<EquipmentSlot, string>> = {};

    const container = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (container) {
      for (let slot = 0; slot < container.size; slot++) {
        const stack = container.getItem(slot);
        if (stack) {
          items.push({ typeId: stack.typeId, amount: stack.amount });
        }
      }
    }

    const eq = player.getComponent(EntityComponentTypes.Equippable);
    if (eq) {
      for (const slot of [
        EquipmentSlot.Head,
        EquipmentSlot.Chest,
        EquipmentSlot.Legs,
        EquipmentSlot.Feet,
        EquipmentSlot.Offhand,
      ]) {
        const equipped = eq.getEquipment(slot);
        if (equipped) {
          armor[slot] = equipped.typeId;
        }
      }
    }

    return { items, armor };
  }

  private loadPlayerCheckpoint(player: Player): void {
    try {
      const raw = player.getDynamicProperty(CHECKPOINT_PLAYER_PROP);
      if (typeof raw !== "string" || raw.length === 0) return;
      const parsed = JSON.parse(raw) as PlayerCheckpointRecord;
      if (parsed && parsed.habitatId && parsed.respawnLocation) {
        this.checkpoints.set(player.id, parsed);
      }
    } catch {
      // Ignorar datos dañados
    }
  }

  private loadDeathCaches(): void {
    const raw = loadShardedWorldString(DEATH_CACHES_SHARD_PREFIX);
    if (raw.length === 0) return;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const rec of parsed) {
          if (rec && typeof rec.id === "string" && Array.isArray(rec.items)) {
            this.deathCaches.set(rec.id, rec as DeathCacheRecord);
          }
        }
      }
    } catch {
      // Ignorar
    }
  }

  private saveDeathCaches(): void {
    const arr = Array.from(this.deathCaches.values());
    saveShardedWorldString(DEATH_CACHES_SHARD_PREFIX, JSON.stringify(arr));
  }
}
