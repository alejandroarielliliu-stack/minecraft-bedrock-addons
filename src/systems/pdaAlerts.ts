import { type Player, system, world } from "@minecraft/server";
import { resolveBiomeAt, type PelagosBiomeId } from "../config/biomes.js";
import type { PelagosGameMode } from "../contracts/part1Bridge.js";
import { getPlayerSubmersionInfo } from "../core/playerContext.js";
import type { GameModeManager } from "./gameModes.js";
import type { EnvironmentalHazardsSystem } from "./hazards.js";
import type { RadioSystem } from "./radio.js";

export type PdaAlertKind =
  | "o2_30"
  | "o2_10"
  | "hunger_low"
  | "thirst_low"
  | "radiation"
  | "heat"
  | "radio"
  | "biome";

const HARDCORE_SILENCED_ALERTS: ReadonlySet<PdaAlertKind> = new Set<PdaAlertKind>([
  "o2_30",
  "o2_10",
  "hunger_low",
  "thirst_low",
]);

/**
 * Regla pura de alertas PDA (Bloque 4 §5.2):
 *  - En modo `hardcore` (Extremo), silencia completamente las alertas de O2 (30 s / <10 s),
 *    hambre (<20) y sed (<20).
 *  - Mantiene alertas de entorno (radiación, calor >50 °C, radio y entrada de bioma).
 */
export function shouldEmitPdaAlert(kind: PdaAlertKind, mode: PelagosGameMode): boolean {
  if (mode === "hardcore" && HARDCORE_SILENCED_ALERTS.has(kind)) {
    return false;
  }
  return true;
}

interface PlayerAlertState {
  lastBiomeId?: PelagosBiomeId;
  wasInRadiation: boolean;
  wasInHeat: boolean;
  lastPendingRadioCount: number;
}

/**
 * Alertas Funcionales de PDA y Feedback de Biomas (Bloque 4 §5.2):
 *  - Aviso visual + sonido al entrar/salir de cualquiera de los 22 biomas.
 *  - Aviso al cruzar a zona de radiación, calor extremo (>50 °C) o nuevo mensaje de Radio.
 *  - Respeta estrictamente la regla de silencio en modo Extremo (Hardcore).
 */
export class PdaAlertsSystem {
  private readonly states = new Map<string, PlayerAlertState>();
  private runHandle: number | undefined;

  constructor(
    private readonly gameModes: GameModeManager,
    private readonly hazards: EnvironmentalHazardsSystem,
    private readonly radio: RadioSystem
  ) {}

  public init(): void {
    if (this.runHandle !== undefined) return;
    this.runHandle = system.runInterval(() => {
      this.tick();
    }, 20);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.states.clear();
  }

  public removePlayerById(playerId: string): void {
    this.states.delete(playerId);
  }

  private tick(): void {
    const mode = this.gameModes.getMode();
    const pendingRadio = this.radio.getPendingCount();

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;
      let st = this.states.get(player.id);
      if (!st) {
        st = {
          wasInRadiation: false,
          wasInHeat: false,
          lastPendingRadioCount: pendingRadio,
        };
        this.states.set(player.id, st);
      }

      // 1. Transición de bioma (los 22 biomas)
      const sub = getPlayerSubmersionInfo(player);
      const biome = resolveBiomeAt(player.location, sub.effectiveDepthMeters, player.id);
      if (st.lastBiomeId !== biome.id) {
        st.lastBiomeId = biome.id;
        if (shouldEmitPdaAlert("biome", mode)) {
          this.notifyBiomeEntry(player, biome.displayName, biome.waterTintColor, biome.id === "crater_edge_void");
        }
      }

      // 2. Entrada a zona de Radiación / Calor extremo (>50 °C)
      const snap = this.hazards.getPlayerSnapshot(player.id);
      if (snap) {
        if (snap.inRadiation && !st.wasInRadiation && shouldEmitPdaAlert("radiation", mode)) {
          player.sendMessage("§e[PDA]§r Advertencia: niveles peligrosos de radiación detectados.");
          this.safeSound(player, "note.pling", 0.55, 0.75);
        }
        st.wasInRadiation = snap.inRadiation;

        const hot = snap.temperatureC > 50;
        if (hot && !st.wasInHeat && shouldEmitPdaAlert("heat", mode)) {
          player.sendMessage(
            `§c[PDA]§r Advertencia térmica: temperatura del agua ${Math.round(snap.temperatureC)} °C (>50 °C).`
          );
          this.safeSound(player, "random.fizz", 0.5, 1.2);
        }
        st.wasInHeat = hot;
      }

      // 3. Nuevo mensaje de Radio pendiente
      if (pendingRadio > st.lastPendingRadioCount && shouldEmitPdaAlert("radio", mode)) {
        player.onScreenDisplay.setTitle(" ", {
          subtitle: `§b⌖ Nuevo mensaje de Radio (${pendingRadio} pendiente)`,
          fadeInDuration: 4,
          stayDuration: 35,
          fadeOutDuration: 12,
        });
        this.safeSound(player, "note.chime", 0.55, 1.35);
      }
      st.lastPendingRadioCount = pendingRadio;
    }
  }

  private notifyBiomeEntry(
    player: Player,
    biomeName: string,
    tint: string,
    isVoid: boolean
  ): void {
    try {
      player.onScreenDisplay.setTitle(" ", {
        subtitle: isVoid
          ? "§4§l⚠ CRATER EDGE — ZONA MUERTA (VOID)"
          : `${tint}◈ ${biomeName}`,
        fadeInDuration: 4,
        stayDuration: 35,
        fadeOutDuration: 12,
      });
    } catch {
      // Ignorar
    }
    if (isVoid) {
      player.sendMessage(
        "§4[PDA]§r Advertencia: entrando en zona ecológica muerta (Crater Edge / Void). ¿Seguro que merece la pena continuar?"
      );
      this.safeSound(player, "mob.warden.heartbeat", 0.75, 0.7);
    }
  }

  private safeSound(player: Player, soundId: string, volume: number, pitch: number): void {
    try {
      player.playSound(soundId, { volume, pitch });
    } catch {
      // Ignorar
    }
  }
}
