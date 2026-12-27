import {
  type BlockCustomComponent,
  EntityComponentTypes,
  EquipmentSlot,
  type ItemCustomComponent,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { GRAV_TRAP_ITEM_ID, PATHFINDER_DISC_BLOCK_ID } from "../config/gear.js";
import { distance3D, normalizeVector3 } from "../core/mathUtils.js";
import { isSurvivalLikeGameMode, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";

export const GRAV_TRAP_COMPONENT_ID = "pelagos:grav_trap_behavior";
export const GRAV_TRAP_BLOCK_ID = "pelagos:grav_trap_node";
export const GRAV_TRAP_BLOCK_COMPONENT_ID = "pelagos:grav_trap_node_behavior";
export const PATHFINDER_COMPONENT_ID = "pelagos:pathfinder_behavior";
export const PATHFINDER_DISC_COMPONENT_ID = "pelagos:pathfinder_disc_behavior";

const GRAV_TRAPS_SHARD_PREFIX = "pelagos:grav_traps_v1";
const PATHFINDER_CHAINS_SHARD_PREFIX = "pelagos:pathfinder_chains_v1";
const GRAV_TRAP_PULL_RADIUS = 14;
const PATHFINDER_MAX_DISCS = 20;

const GRAV_TRAP_ATTRACTED_TYPES: ReadonlySet<string> = new Set<string>([
  "minecraft:item",
  "minecraft:cod",
  "minecraft:salmon",
  "minecraft:tropical_fish",
  "minecraft:pufferfish",
  "minecraft:squid",
  "minecraft:glow_squid",
]);

interface GravTrapRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
}

interface PathfinderDiscRecord {
  readonly dimensionId: string;
  readonly location: Vector3;
}

/**
 * Herramientas Directas (Parte 2 §2.2):
 *  - Trampa Gravitatoria (`pelagos:grav_trap`): esfera flotante (0 E/s) que atrae peces y objetos chicos.
 *  - Pathfinder (`pelagos:pathfinder`): cadena de hasta 20 discos holográficos direccionales.
 */
export class DirectToolsSystem {
  private readonly gravTraps = new Map<string, GravTrapRecord>();
  private readonly pathfinderChains = new Map<string, PathfinderDiscRecord[]>();
  private runHandle: number | undefined;
  private loaded = false;

  public registerComponents(startupEvent: StartupEvent): void {
    const gravItemComp: ItemCustomComponent = {
      onUse: (event) => {
        this.deployGravTrap(event.source);
      },
    };

    const gravBlockComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.pickupGravTrap(event.player, event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        const id = `${event.block.dimension.id}:${event.block.x},${event.block.y},${event.block.z}`;
        this.gravTraps.delete(id);
        this.saveAll();
      },
    };

    const pathfinderComp: ItemCustomComponent = {
      onUse: (event) => {
        this.handlePathfinderUse(event.source);
      },
    };

    const discComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.showDirectionFromDisc(event.player, event.block.dimension.id, event.block.location);
      },
    };

    startupEvent.itemComponentRegistry.registerCustomComponent(GRAV_TRAP_COMPONENT_ID, gravItemComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(
      GRAV_TRAP_BLOCK_COMPONENT_ID,
      gravBlockComp
    );
    startupEvent.itemComponentRegistry.registerCustomComponent(
      PATHFINDER_COMPONENT_ID,
      pathfinderComp
    );
    startupEvent.blockComponentRegistry.registerCustomComponent(
      PATHFINDER_DISC_COMPONENT_ID,
      discComp
    );
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    this.runHandle = system.runInterval(() => {
      this.tick();
    }, 10);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveAll();
  }

  private deployGravTrap(player: Player): void {
    const dir = player.getViewDirection();
    const targetLoc: Vector3 = {
      x: Math.floor(player.location.x + dir.x * 2.2),
      y: Math.floor(player.location.y + 1.0 + dir.y * 1.5),
      z: Math.floor(player.location.z + dir.z * 2.2),
    };

    const blk = tryGetBlock(player.dimension, targetLoc);
    if (!blk || (blk.typeId !== "minecraft:water" && blk.typeId !== "minecraft:air")) {
      player.sendMessage("§e[Trampa Gravitatoria]§r Despliégala en un espacio libre de agua.");
      return;
    }

    const wasWater = blk.typeId === "minecraft:water";
    try {
      blk.setType(GRAV_TRAP_BLOCK_ID);
      if (wasWater) blk.setWaterlogged(true);
    } catch {
      return;
    }

    // Consumir el ítem de la mano en Survival
    if (isSurvivalLikeGameMode(player)) {
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId === GRAV_TRAP_ITEM_ID) {
        if (held.amount <= 1) {
          eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
        } else {
          held.amount -= 1;
          eq!.setEquipment(EquipmentSlot.Mainhand, held);
        }
      }
    }

    const id = `${player.dimension.id}:${targetLoc.x},${targetLoc.y},${targetLoc.z}`;
    this.gravTraps.set(id, { id, dimensionId: player.dimension.id, location: targetLoc });
    this.saveAll();

    player.sendMessage(
      "§b[Trampa Gravitatoria]§r Desplegada (0 E/s). Atrayendo peces y objetos pequeños; tócala para recogerla."
    );
    try {
      player.playSound("beacon.activate", { volume: 0.45, pitch: 1.4 });
    } catch {
      // Ignorar
    }
  }

  private pickupGravTrap(player: Player, dimensionId: string, loc: Vector3): void {
    const id = `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
    this.gravTraps.delete(id);
    this.saveAll();

    const blk = tryGetBlock(player.dimension, loc);
    if (blk) {
      try {
        blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
      } catch {
        // Ignorar
      }
    }

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const stack = new ItemStack(GRAV_TRAP_ITEM_ID, 1);
    const leftover = inv ? inv.addItem(stack) : stack;
    if (leftover) player.dimension.spawnItem(leftover, player.location);

    player.sendMessage("§b[Trampa Gravitatoria]§r Recogida.");
  }

  private handlePathfinderUse(player: Player): void {
    const chain = this.pathfinderChains.get(player.id) ?? [];

    // Agachado + usar: limpia la cadena completa de discos
    if (player.isSneaking) {
      for (const disc of chain) {
        try {
          const dim = world.getDimension(disc.dimensionId);
          const blk = tryGetBlock(dim, disc.location);
          if (blk?.typeId === PATHFINDER_DISC_BLOCK_ID) {
            blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
          }
        } catch {
          // Ignorar
        }
      }
      this.pathfinderChains.set(player.id, []);
      this.saveAll();
      player.sendMessage(`§b[Pathfinder]§r Cadena reiniciada (${chain.length} discos recogidos).`);
      return;
    }

    const dir = player.getViewDirection();
    const targetLoc: Vector3 = {
      x: Math.floor(player.location.x + dir.x * 1.5),
      y: Math.floor(player.location.y + 1.0),
      z: Math.floor(player.location.z + dir.z * 1.5),
    };

    const blk = tryGetBlock(player.dimension, targetLoc);
    if (!blk || (blk.typeId !== "minecraft:water" && blk.typeId !== "minecraft:air")) {
      player.sendMessage("§e[Pathfinder]§r Apunta a agua o aire libre para soltar el disco.");
      return;
    }

    // Límite estricto de 20 discos holográficos: reciclar el más antiguo si se alcanza 20
    if (chain.length >= PATHFINDER_MAX_DISCS) {
      const oldest = chain.shift();
      if (oldest) {
        try {
          const oldDim = world.getDimension(oldest.dimensionId);
          const oldBlk = tryGetBlock(oldDim, oldest.location);
          if (oldBlk?.typeId === PATHFINDER_DISC_BLOCK_ID) {
            oldBlk.setType(oldBlk.isWaterlogged ? "minecraft:water" : "minecraft:air");
          }
        } catch {
          // Ignorar
        }
      }
    }

    const wasWater = blk.typeId === "minecraft:water";
    try {
      blk.setType(PATHFINDER_DISC_BLOCK_ID);
      if (wasWater) blk.setWaterlogged(true);
    } catch {
      return;
    }

    chain.push({ dimensionId: player.dimension.id, location: targetLoc });
    this.pathfinderChains.set(player.id, chain);
    this.saveAll();

    try {
      player.playSound("note.chime", { volume: 0.45, pitch: 1.35 });
    } catch {
      // Ignorar
    }

    player.sendMessage(
      `§b[Pathfinder]§r Disco §f#${chain.length}/${PATHFINDER_MAX_DISCS}§r desplegado. (Agachado + usar para reiniciar cadena).`
    );
  }

  private showDirectionFromDisc(player: Player, dimensionId: string, loc: Vector3): void {
    const chain = this.pathfinderChains.get(player.id);
    if (!chain || chain.length < 2) {
      player.sendMessage("§b[Pathfinder]§r Primer disco de la ruta (punto de salida).");
      return;
    }

    const fx = Math.floor(loc.x);
    const fy = Math.floor(loc.y);
    const fz = Math.floor(loc.z);
    const idx = chain.findIndex(
      (d) => d.dimensionId === dimensionId && d.location.x === fx && d.location.y === fy && d.location.z === fz
    );

    if (idx <= 0) {
      player.sendMessage("§a[Pathfinder]§r Disco #1 — ¡Llegaste al inicio de la ruta!");
      return;
    }

    const prev = chain[idx - 1]!;
    const dist = Math.round(distance3D(loc, prev.location));
    const dx = prev.location.x - fx;
    const dy = prev.location.y - fy;
    const dz = prev.location.z - fz;
    const cardinal =
      Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? "Este (+X)" : "Oeste (-X)") : dz > 0 ? "Sur (+Z)" : "Norte (-Z)";
    const vertical = dy > 1 ? " · Subir" : dy < -1 ? " · Bajar" : "";
    player.sendMessage(
      `§b[Pathfinder]§r Disco #${idx + 1} → Siguiente hacia salida (#${idx}): §e${cardinal}${vertical} §7(${dist} m)`
    );
  }

  private tick(): void {
    // 1. Trampas Gravitatorias: atraer peces y objetos pequeños sin gastar energía (0 E/s)
    for (const trap of this.gravTraps.values()) {
      let dim;
      try {
        dim = world.getDimension(trap.dimensionId);
      } catch {
        continue;
      }

      const center: Vector3 = {
        x: trap.location.x + 0.5,
        y: trap.location.y + 0.5,
        z: trap.location.z + 0.5,
      };

      try {
        dim.spawnParticle("minecraft:endrod", center);
        const entities = dim.getEntities({
          location: center,
          maxDistance: GRAV_TRAP_PULL_RADIUS,
        });

        for (const ent of entities) {
          if (!ent.isValid || !GRAV_TRAP_ATTRACTED_TYPES.has(ent.typeId)) continue;
          const dist = distance3D(ent.location, center);
          if (dist < 1.6) continue;
          const pullDir = normalizeVector3({
            x: center.x - ent.location.x,
            y: center.y - ent.location.y,
            z: center.z - ent.location.z,
          });
          try {
            ent.applyImpulse({
              x: pullDir.x * 0.16,
              y: pullDir.y * 0.14,
              z: pullDir.z * 0.16,
            });
          } catch {
            // Ignorar si la entidad no soporta impulso
          }
        }
      } catch {
        // Chunk descargado
      }
    }

    // 2. Discos Pathfinder: emitir pulso direccional hacia el disco anterior (salida)
    if (system.currentTick % 20 === 0) {
      for (const chain of this.pathfinderChains.values()) {
        for (let i = 1; i < chain.length; i++) {
          const curr = chain[i]!;
          const prev = chain[i - 1]!;
          if (curr.dimensionId !== prev.dimensionId) continue;
          try {
            const dim = world.getDimension(curr.dimensionId);
            const dir = normalizeVector3({
              x: prev.location.x - curr.location.x,
              y: prev.location.y - curr.location.y,
              z: prev.location.z - curr.location.z,
            });
            // Partícula guía desplazada 0.7 bloques hacia el disco anterior
            dim.spawnParticle("minecraft:endrod", {
              x: curr.location.x + 0.5 + dir.x * 0.7,
              y: curr.location.y + 0.5 + dir.y * 0.7,
              z: curr.location.z + 0.5 + dir.z * 0.7,
            });
          } catch {
            // Chunk descargado
          }
        }
      }
    }
  }

  private loadAll(): void {
    try {
      const rawT = loadShardedWorldString(GRAV_TRAPS_SHARD_PREFIX);
      if (rawT.length > 0) {
        const list = JSON.parse(rawT) as GravTrapRecord[];
        if (Array.isArray(list)) {
          for (const t of list) if (t?.id) this.gravTraps.set(t.id, t);
        }
      }
    } catch {
      // Ignorar
    }

    try {
      const rawP = loadShardedWorldString(PATHFINDER_CHAINS_SHARD_PREFIX);
      if (rawP.length > 0) {
        const obj = JSON.parse(rawP) as Record<string, PathfinderDiscRecord[]>;
        if (obj && typeof obj === "object") {
          for (const [pid, chain] of Object.entries(obj)) {
            if (Array.isArray(chain)) this.pathfinderChains.set(pid, chain);
          }
        }
      }
    } catch {
      // Ignorar
    }
  }

  private saveAll(): void {
    saveShardedWorldString(
      GRAV_TRAPS_SHARD_PREFIX,
      JSON.stringify(Array.from(this.gravTraps.values()))
    );
    const chainsObj: Record<string, PathfinderDiscRecord[]> = {};
    for (const [pid, chain] of this.pathfinderChains.entries()) {
      chainsObj[pid] = chain;
    }
    saveShardedWorldString(PATHFINDER_CHAINS_SHARD_PREFIX, JSON.stringify(chainsObj));
  }
}
