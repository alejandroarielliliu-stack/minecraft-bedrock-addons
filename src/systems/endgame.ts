import {
  type BlockCustomComponent,
  EntityComponentTypes,
  EquipmentSlot,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { ION_CUBE_ITEM_ID } from "../config/resources.js";
import { NEPTUNE_STAGES } from "../config/worldConstants.js";
import { isSurvivalLikeGameMode } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { GameModeManager } from "./gameModes.js";
import type { WorldEventsSystem } from "./worldEvents.js";

export const ALIEN_ARCH_BLOCK_ID = "pelagos:alien_arch";
export const ALIEN_ARCH_COMPONENT_ID = "pelagos:alien_arch_behavior";
export const NEPTUNE_PLATFORM_BLOCK_ID = "pelagos:neptune_platform";
export const NEPTUNE_PLATFORM_COMPONENT_ID = "pelagos:neptune_platform_behavior";

const ARCHES_SHARD_PREFIX = "pelagos:alien_arches_v1";
const NEPTUNE_WORLD_PROP = "pelagos:neptune_state_v1";

interface AlienArchRecord {
  readonly id: string;
  readonly pairId: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  active: boolean;
}

interface NeptuneState {
  stage: number; // 0..5 (5 etapas secuenciales)
  launched: boolean;
}

function countInInventory(player: Player, itemId: string): number {
  const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
  if (!inv) return 0;
  let total = 0;
  for (let i = 0; i < inv.size; i++) {
    const s = inv.getItem(i);
    if (s?.typeId === itemId) total += s.amount;
  }
  return total;
}

function consumeFromInventory(player: Player, itemId: string, amount: number): void {
  const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
  if (!inv) return;
  let rem = amount;
  for (let i = 0; i < inv.size && rem > 0; i++) {
    const s = inv.getItem(i);
    if (!s || s.typeId !== itemId) continue;
    if (s.amount <= rem) {
      rem -= s.amount;
      inv.setItem(i, undefined);
    } else {
      s.amount -= rem;
      rem = 0;
      inv.setItem(i, s);
    }
  }
}

/**
 * Endgame (Parte 2 §3.2):
 *  - Arcos Teletransportadores (`pelagos:alien_arch`): activación con 1 Cubo de Iones,
 *    portales bidireccionales enlazados por pareja.
 *  - Cohete Neptuno (`pelagos:neptune_platform`): construcción secuencial en 5 etapas
 *    y lanzamiento final (requiere QEP desactivada).
 */
export class EndgameSystem {
  private readonly arches = new Map<string, AlienArchRecord>();
  private neptune: NeptuneState = { stage: 0, launched: false };
  private readonly archDebounce = new Map<string, number>();
  private loaded = false;

  constructor(
    private readonly worldEvents: WorldEventsSystem,
    private readonly gameModes: GameModeManager
  ) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const archComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.registerArch(event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        const id = `${event.block.dimension.id}:${event.block.x},${event.block.y},${event.block.z}`;
        this.arches.delete(id);
        this.saveArches();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handleArchInteract(event.player, event.block.dimension.id, event.block.location);
      },
    };

    const neptuneComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        void this.openNeptuneUi(event.player, event.block.dimension.id, event.block.location);
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(ALIEN_ARCH_COMPONENT_ID, archComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(
      NEPTUNE_PLATFORM_COMPONENT_ID,
      neptuneComp
    );
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();
  }

  public getNeptuneState(): Readonly<NeptuneState> {
    return this.neptune;
  }

  private registerArch(dimensionId: string, loc: Vector3): AlienArchRecord {
    const pos = { x: Math.floor(loc.x), y: Math.floor(loc.y), z: Math.floor(loc.z) };
    const id = `${dimensionId}:${pos.x},${pos.y},${pos.z}`;
    const existing = this.arches.get(id);
    if (existing) return existing;

    // Emparejar automáticamente con el último arco sin pareja, o crear una pareja nueva
    const countsByPair = new Map<string, number>();
    for (const a of this.arches.values()) {
      countsByPair.set(a.pairId, (countsByPair.get(a.pairId) ?? 0) + 1);
    }
    let openPair: string | undefined;
    for (const [pid, count] of countsByPair.entries()) {
      if (count === 1) {
        openPair = pid;
        break;
      }
    }
    const pairId = openPair ?? `arch_pair_${countsByPair.size + 1}`;
    const rec: AlienArchRecord = { id, pairId, dimensionId, location: pos, active: false };
    this.arches.set(id, rec);
    this.saveArches();
    return rec;
  }

  private handleArchInteract(player: Player, dimensionId: string, loc: Vector3): void {
    const now = system.currentTick;
    if (now - (this.archDebounce.get(player.id) ?? -100) < 15) return;
    this.archDebounce.set(player.id, now);

    const arch = this.registerArch(dimensionId, loc);
    const partner = Array.from(this.arches.values()).find(
      (a) => a.pairId === arch.pairId && a.id !== arch.id
    );

    if (!arch.active) {
      // Requiere 1 Cubo de Iones para activar (y activa ambos extremos bidireccionalmente)
      const isCreative = this.gameModes.isCreative(player);
      if (!isCreative) {
        const eq = player.getComponent(EntityComponentTypes.Equippable);
        const held = eq?.getEquipment(EquipmentSlot.Mainhand);
        if (held?.typeId !== ION_CUBE_ITEM_ID && countInInventory(player, ION_CUBE_ITEM_ID) < 1) {
          player.sendMessage(
            "§2[Arco Alienígena]§r Inserta §a1× Cubo de Iones§r (`pelagos:ion_cube`) para activar este portal."
          );
          return;
        }
        consumeFromInventory(player, ION_CUBE_ITEM_ID, 1);
      }

      arch.active = true;
      if (partner) partner.active = true;
      this.saveArches();

      try {
        player.playSound("beacon.activate", { volume: 0.8, pitch: 0.9 });
        player.dimension.spawnParticle("minecraft:totem_particle", {
          x: arch.location.x + 0.5,
          y: arch.location.y + 1.0,
          z: arch.location.z + 0.5,
        });
      } catch {
        // Ignorar
      }
      player.sendMessage(
        partner
          ? `§a[Arco Alienígena]§r Portal bidireccional (${arch.pairId}) activado. Tócalo de nuevo para teletransportarte.`
          : `§a[Arco Alienígena]§r Arco activado (${arch.pairId}). Coloca un segundo Arco para enlazar el destino.`
      );
      return;
    }

    if (!partner) {
      player.sendMessage("§e[Arco Alienígena]§r Este portal aún no tiene un arco de destino emparejado.");
      return;
    }

    try {
      const targetDim = world.getDimension(partner.dimensionId);
      player.camera.fade({
        fadeColor: { red: 0.05, green: 0.35, blue: 0.25 },
        fadeTime: { fadeInTime: 0.12, holdTime: 0.08, fadeOutTime: 0.2 },
      });
      player.teleport(
        { x: partner.location.x + 0.5, y: partner.location.y + 1.0, z: partner.location.z + 0.5 },
        { dimension: targetDim }
      );
      player.playSound("portal.travel", { volume: 0.55, pitch: 1.25 });
    } catch {
      // Ignorar
    }
  }

  private async openNeptuneUi(player: Player, dimensionId: string, loc: Vector3): Promise<void> {
    const nextStage = NEPTUNE_STAGES[this.neptune.stage];
    const qepActive = this.worldEvents.isQepActive();

    const bodyLines = [
      `§7Progreso del Cohete Neptuno: §b${this.neptune.stage}/5 etapas`,
      `§7Estado QEP: ${qepActive ? "§cACTIVA (bloquea despegue)" : "§aDESACTIVADA (espacio aéreo libre)"}`,
    ];

    if (nextStage) {
      const costLine = nextStage.costs.map((c) => `${c.amount}× ${c.displayName}`).join(" · ");
      bodyLines.push(`§eSiguiente: §f${nextStage.name}`);
      bodyLines.push(`§7Materiales: §f${costLine}`);
    } else if (this.neptune.launched) {
      bodyLines.push("§a¡El Cohete Neptuno ya completó el despegue!");
    } else {
      bodyLines.push("§a¡Construcción completa (5/5)! Listo para iniciar secuencia de lanzamiento.");
    }

    const form = new ActionFormData()
      .title("Cohete de Escape Neptuno")
      .body(bodyLines.join("\n"));

    if (nextStage) {
      form.button(`Construir ${nextStage.name}`);
    } else {
      form.button(qepActive ? "Lanzar Neptuno (QEP bloqueando)" : "§a🚀 INICIAR LANZAMIENTO");
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection !== 0 || !player.isValid) return;

    if (nextStage) {
      const free = this.gameModes.isCreative(player) || !isSurvivalLikeGameMode(player);
      if (!free) {
        for (const cost of nextStage.costs) {
          const have = countInInventory(player, cost.itemId);
          if (have < cost.amount) {
            player.sendMessage(
              `§c[Neptuno]§r Faltan materiales para ${nextStage.name}: necesitas ${cost.amount}× ${cost.displayName} (tienes ${have}).`
            );
            return;
          }
        }
        for (const cost of nextStage.costs) {
          consumeFromInventory(player, cost.itemId, cost.amount);
        }
      }

      this.neptune.stage++;
      this.saveNeptune();

      // Construir representación visual vertical placeholder de cada etapa
      try {
        const dim = world.getDimension(dimensionId);
        const yBuild = Math.floor(loc.y) + this.neptune.stage;
        const blk = dim.getBlock({ x: Math.floor(loc.x), y: yBuild, z: Math.floor(loc.z) });
        if (blk) {
          blk.setType(this.neptune.stage === 5 ? "minecraft:sea_lantern" : "minecraft:iron_block");
        }
        player.playSound("random.anvil_use", { volume: 0.7, pitch: 1.15 });
      } catch {
        // Ignorar
      }

      player.sendMessage(`§a[Neptuno]§r ¡${nextStage.name} completada (${this.neptune.stage}/5)!`);
      return;
    }

    // Secuencia de lanzamiento (requiere QEP desactivada)
    if (qepActive) {
      player.sendMessage(
        "§c[Neptuno]§r Despegue abortado: la Plataforma de Cuarentena (QEP) sigue activa. Cúrate con Enzima 42 y desactívala primero."
      );
      return;
    }

    this.neptune.launched = true;
    this.saveNeptune();

    for (const p of world.getAllPlayers()) {
      if (!p.isValid) continue;
      p.onScreenDisplay.setTitle("§b§l🚀 NEPTUNO EN ÓRBITA", {
        subtitle: "§a¡Has escapado del planeta! Expedición PELAGOS completada",
        fadeInDuration: 10,
        stayDuration: 100,
        fadeOutDuration: 30,
      });
      try {
        p.playSound("random.levelup", { volume: 1.0, pitch: 0.9 });
      } catch {
        // Ignorar
      }
    }
  }

  private loadAll(): void {
    const rawA = loadShardedWorldString(ARCHES_SHARD_PREFIX);
    if (rawA.length > 0) {
      try {
        const list = JSON.parse(rawA) as AlienArchRecord[];
        if (Array.isArray(list)) {
          for (const a of list) if (a?.id) this.arches.set(a.id, a);
        }
      } catch {
        // Ignorar
      }
    }

    try {
      const rawN = world.getDynamicProperty(NEPTUNE_WORLD_PROP);
      if (typeof rawN === "string" && rawN.length > 0) {
        const parsed = JSON.parse(rawN) as Partial<NeptuneState>;
        this.neptune = {
          stage: typeof parsed.stage === "number" ? parsed.stage : 0,
          launched: parsed.launched === true,
        };
      }
    } catch {
      // Ignorar
    }
  }

  private saveArches(): void {
    saveShardedWorldString(ARCHES_SHARD_PREFIX, JSON.stringify(Array.from(this.arches.values())));
  }

  private saveNeptune(): void {
    try {
      world.setDynamicProperty(NEPTUNE_WORLD_PROP, JSON.stringify(this.neptune));
    } catch {
      // Ignorar
    }
  }
}
