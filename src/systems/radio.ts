import {
  type BlockCustomComponent,
  EntityComponentTypes,
  EquipmentSlot,
  type Player,
  type StartupEvent,
  system,
  world,
} from "@minecraft/server";
import { REPAIR_TOOL_ITEM_ID } from "../config/gear.js";
import {
  RADIO_MILESTONES,
  type RadioMilestoneSpec,
} from "../config/radioCatalog.js";
import { getPlayerSubmersionInfo } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { BeaconSystem } from "./beacons.js";
import type { GameModeManager } from "./gameModes.js";
import type { WorldEventsSystem } from "./worldEvents.js";

export const RADIO_CONSOLE_BLOCK_ID = "pelagos:radio_console";
export const RADIO_CONSOLE_COMPONENT_ID = "pelagos:radio_console_behavior";

const RADIO_SHARD_PREFIX = "pelagos:radio_state_v1";

export interface ReceivedRadioEntry {
  readonly id: string;
  readonly title: string;
  readonly sender: string;
  readonly body: string;
  readonly poiId?: string;
  readonly receivedAtSeconds: number;
}

export interface RadioPersistedState {
  repaired: boolean;
  playtimeSeconds: number;
  pendingIds: string[];
  received: ReceivedRadioEntry[];
}

/**
 * Sistema de Radio por Hitos (Bloque 3 §1.2):
 *  - Empieza averiada en la Cápsula 5; reparable con `pelagos:repair_tool`.
 *  - Desbloquea mensajes por hitos (tiempo jugado, reparación, profundidad o fabricación).
 *  - Al reproducir un mensaje lo guarda en el historial PDA, activa la baliza/POI de referencia
 *    y dispara el conteo del Sunbeam (`worldEvents.startSunbeamCountdown`) en su hito correspondiente.
 */
export class RadioSystem {
  private state: RadioPersistedState = {
    repaired: false,
    playtimeSeconds: 0,
    pendingIds: [],
    received: [],
  };
  private runHandle: number | undefined;
  private persistCounter = 0;
  private loaded = false;

  constructor(
    private readonly beacons: BeaconSystem,
    private readonly worldEvents: WorldEventsSystem,
    private readonly gameModes: GameModeManager
  ) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const comp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handleRadioInteract(event.player);
      },
    };
    startupEvent.blockComponentRegistry.registerCustomComponent(RADIO_CONSOLE_COMPONENT_ID, comp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadState();

    this.runHandle = system.runInterval(() => {
      this.tick(5);
    }, 100); // Cada 5 s
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveState();
  }

  public isRepaired(): boolean {
    return this.state.repaired;
  }

  public getPendingCount(): number {
    return this.state.pendingIds.length;
  }

  public getReceivedLog(): readonly ReceivedRadioEntry[] {
    return this.state.received;
  }

  public repairRadio(player?: Player): boolean {
    if (this.state.repaired) return false;
    this.state.repaired = true;
    this.evaluateMilestones(0);
    this.saveState();

    const msg =
      "§a[RADIO]§r Comunicaciones reparadas. Revisa la consola de Radio cuando parpadee un nuevo mensaje.";
    if (player) {
      player.sendMessage(msg);
      try {
        player.playSound("random.anvil_use", { volume: 0.5, pitch: 1.3 });
      } catch {
        // Ignorar
      }
    } else {
      world.sendMessage(msg);
    }
    return true;
  }

  /**
   * Reproduce el siguiente mensaje pendiente (o fuerza el siguiente hito no recibido si `forceNext = true`).
   */
  public playNextMessage(player: Player, forceNext = false): ReceivedRadioEntry | undefined {
    let nextId = this.state.pendingIds.shift();

    if (!nextId && forceNext) {
      if (!this.state.repaired) {
        this.state.repaired = true;
      }
      const receivedIds = new Set(this.state.received.map((r) => r.id));
      const candidate = RADIO_MILESTONES.find((m) => !receivedIds.has(m.id));
      nextId = candidate?.id;
    }

    if (!nextId) {
      player.sendMessage("§7[RADIO]§r Sin transmisiones pendientes en este momento.");
      return undefined;
    }

    const spec = RADIO_MILESTONES.find((m) => m.id === nextId);
    if (!spec) return undefined;

    const entry: ReceivedRadioEntry = {
      id: spec.id,
      title: spec.title,
      sender: spec.sender,
      body: spec.body,
      poiId: spec.unlocksPoiId,
      receivedAtSeconds: this.state.playtimeSeconds,
    };

    if (!this.state.received.some((r) => r.id === entry.id)) {
      this.state.received.push(entry);
    }

    let poiNotice = "";
    if (spec.unlocksPoiId) {
      const unlocked = this.beacons.unlockPoi(spec.unlocksPoiId);
      if (unlocked) {
        poiNotice = `\n§b⌖ Baliza activada:§f ${unlocked.name} §7(X=${unlocked.location.x}, Y=${unlocked.location.y}, Z=${unlocked.location.z})`;
      }
    }

    if (spec.triggersSunbeamCountdown) {
      this.worldEvents.startSunbeamCountdown();
    }

    this.saveState();

    world.sendMessage(
      `§3══════ [RADIO] ${spec.title} ══════\n§7Emisor: §f${spec.sender}\n§f"${spec.body}"${poiNotice}`
    );
    try {
      player.playSound("note.pling", { volume: 0.75, pitch: 1.2 });
    } catch {
      // Ignorar
    }

    return entry;
  }

  /** Notifica que un jugador fabricó un ítem clave para desbloquear hitos de radio ligados a crafteo. */
  public notifyItemCrafted(itemId: string): void {
    const receivedIds = new Set(this.state.received.map((r) => r.id));
    for (const m of RADIO_MILESTONES) {
      if (m.unlockOnCraftItemId !== itemId) continue;
      if (receivedIds.has(m.id) || this.state.pendingIds.includes(m.id)) continue;
      this.queueMilestone(m);
    }
  }

  public getSummaryLines(): string[] {
    const receivedIds = new Set(this.state.received.map((r) => r.id));
    const pendingSet = new Set(this.state.pendingIds);
    return RADIO_MILESTONES.map((m) => {
      const status = receivedIds.has(m.id)
        ? "§a✓"
        : pendingSet.has(m.id)
          ? "§e● Pendiente"
          : "§8○ Bloqueado";
      return `${status} §f${m.title}`;
    });
  }

  private handleRadioInteract(player: Player): void {
    if (!this.state.repaired) {
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      const canRepair =
        held?.typeId === REPAIR_TOOL_ITEM_ID || this.gameModes.isCreative(player);

      if (!canRepair) {
        player.sendMessage(
          "§e[RADIO]§r La Radio está averiada (emitiendo chispas). Úsala sosteniendo la §bHerramienta Reparadora§r (`pelagos:repair_tool`)."
        );
        try {
          player.playSound("random.fizz", { volume: 0.4, pitch: 0.8 });
        } catch {
          // Ignorar
        }
        return;
      }

      this.repairRadio(player);
      return;
    }

    this.playNextMessage(player, false);
  }

  private tick(dtSeconds: number): void {
    const players = world.getAllPlayers();
    if (players.length === 0) return;

    this.state.playtimeSeconds += dtSeconds;

    let maxDepth = 0;
    for (const p of players) {
      if (!p.isValid) continue;
      const sub = getPlayerSubmersionInfo(p);
      if (sub.effectiveDepthMeters > maxDepth) {
        maxDepth = sub.effectiveDepthMeters;
      }
    }

    if (this.state.repaired) {
      this.evaluateMilestones(maxDepth);
    }

    this.persistCounter++;
    if (this.persistCounter >= 6) {
      this.persistCounter = 0;
      this.saveState();
    }
  }

  private evaluateMilestones(maxPlayerDepthMeters: number): void {
    const receivedIds = new Set(this.state.received.map((r) => r.id));
    const pendingSet = new Set(this.state.pendingIds);

    for (const m of RADIO_MILESTONES) {
      if (receivedIds.has(m.id) || pendingSet.has(m.id)) continue;

      const byRepair = m.unlockOnRepair === true && this.state.repaired;
      const byTime =
        m.unlockAfterSeconds !== undefined && this.state.playtimeSeconds >= m.unlockAfterSeconds;
      const byDepth =
        m.unlockDepthMeters !== undefined && maxPlayerDepthMeters >= m.unlockDepthMeters;

      if (byRepair || byTime || byDepth) {
        this.queueMilestone(m);
        pendingSet.add(m.id);
      }
    }
  }

  private queueMilestone(m: RadioMilestoneSpec): void {
    this.state.pendingIds.push(m.id);
    this.saveState();
    world.sendMessage(
      `§b[RADIO]§r Nueva transmisión entrante: §e${m.title}§r. Interactúa con la Radio o usa §e/pelagos:radio next§r.`
    );
  }

  private loadState(): void {
    const raw = loadShardedWorldString(RADIO_SHARD_PREFIX);
    if (raw.length === 0) return;
    try {
      const parsed = JSON.parse(raw) as Partial<RadioPersistedState>;
      this.state = {
        repaired: Boolean(parsed.repaired),
        playtimeSeconds: parsed.playtimeSeconds ?? 0,
        pendingIds: Array.isArray(parsed.pendingIds) ? parsed.pendingIds : [],
        received: Array.isArray(parsed.received) ? parsed.received : [],
      };
    } catch {
      // Ignorar
    }
  }

  private saveState(): void {
    saveShardedWorldString(RADIO_SHARD_PREFIX, JSON.stringify(this.state));
  }
}
