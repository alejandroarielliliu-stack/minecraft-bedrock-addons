import { GameMode, type Player, world } from "@minecraft/server";
import type { PelagosGameMode } from "../contracts/part1Bridge.js";

const GAME_MODE_WORLD_PROP = "pelagos:game_mode_v1";
const HARDCORE_DEAD_PLAYER_PROP = "pelagos:hardcore_dead_v1";
const PRE_CREATIVE_MODE_PROP = "pelagos:pre_creative_mode_v1";

const VALID_MODES: ReadonlySet<string> = new Set<PelagosGameMode>([
  "survival",
  "freedom",
  "hardcore",
  "creative",
]);

/**
 * Controlador de modos de juego de PELAGOS (Parte 2 §1.3):
 *  - `survival`: O2, comida, agua, checkpoint normal.
 *  - `freedom` (Libertad): sin hambre ni sed.
 *  - `hardcore` (Extremo): 1 sola vida + sin alertas vocales de O2/sed.
 *  - `creative` (Creativo): inmortal, planos gratis, energía/integridad infinitas.
 */
export class GameModeManager {
  private cachedMode: PelagosGameMode = "survival";
  private loaded = false;

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const saved = world.getDynamicProperty(GAME_MODE_WORLD_PROP);
      if (typeof saved === "string" && VALID_MODES.has(saved)) {
        this.cachedMode = saved as PelagosGameMode;
      }
    } catch {
      this.cachedMode = "survival";
    }
    // También cubre a quien se desconectó antes del cambio de modo.
    world.afterEvents.playerSpawn.subscribe(({ player }) => this.syncPlayerMode(player));
  }

  public getMode(): PelagosGameMode {
    return this.cachedMode;
  }

  public setMode(mode: PelagosGameMode): void {
    this.cachedMode = mode;
    try {
      world.setDynamicProperty(GAME_MODE_WORLD_PROP, mode);
    } catch {
      // Ignorar si no es escribible aún
    }

    for (const player of world.getAllPlayers()) {
      this.syncPlayerMode(player);
    }
  }

  private syncPlayerMode(player: Player): void {
    if (!player.isValid) return;
    try {
      const current = player.getGameMode();
      if (this.cachedMode === "creative") {
        if (current !== GameMode.Survival && current !== GameMode.Adventure) return;
        player.setDynamicProperty(PRE_CREATIVE_MODE_PROP, current);
        player.setGameMode(GameMode.Creative);
        return;
      }
      const previous = player.getDynamicProperty(PRE_CREATIVE_MODE_PROP);
      if (previous !== GameMode.Survival && previous !== GameMode.Adventure) return;
      // Preservar al espectador y los cambios manuales del administrador.
      if (current === GameMode.Creative) player.setGameMode(previous);
      player.setDynamicProperty(PRE_CREATIVE_MODE_PROP, undefined);
    } catch {
      // Si el jugador salió durante el cambio, reintentarlo al reaparecer.
    }
  }

  public isCreative(player?: Player): boolean {
    if (this.cachedMode === "creative") {
      return true;
    }
    if (!player) return false;
    try {
      const mcMode = player.getGameMode();
      return mcMode === GameMode.Creative || mcMode === GameMode.Spectator;
    } catch {
      return false;
    }
  }

  public isFreedom(): boolean {
    return this.cachedMode === "freedom";
  }

  public isHardcore(): boolean {
    return this.cachedMode === "hardcore";
  }

  /** Hambre y sed activos solo en Supervivencia y Extremo. */
  public isVitalsEnabled(player: Player): boolean {
    if (this.isCreative(player) || this.cachedMode === "freedom") {
      return false;
    }
    return true;
  }

  /** En modo Extremo se suprimen las alertas vocales/avisos de O2 y sed. */
  public areVoiceAlertsEnabled(): boolean {
    return this.cachedMode !== "hardcore";
  }

  public hasInfinitePowerAndBlueprints(player?: Player): boolean {
    return this.isCreative(player);
  }

  public isHardcoreDead(player: Player): boolean {
    try {
      return player.getDynamicProperty(HARDCORE_DEAD_PLAYER_PROP) === true;
    } catch {
      return false;
    }
  }

  public enforceHardcoreDeath(player: Player): boolean {
    if (this.cachedMode !== "hardcore") {
      return false;
    }
    try {
      player.setDynamicProperty(HARDCORE_DEAD_PLAYER_PROP, true);
      player.setGameMode(GameMode.Spectator);
      player.onScreenDisplay.setTitle("§4§lFIN DE LA EXPEDICIÓN", {
        subtitle: "§7Modo Extremo: has perdido tu única vida",
        fadeInDuration: 10,
        stayDuration: 100,
        fadeOutDuration: 20,
      });
    } catch {
      // Ignorar
    }
    return true;
  }

  public clearHardcoreDeathFlag(player: Player): void {
    try {
      player.setDynamicProperty(HARDCORE_DEAD_PLAYER_PROP, false);
    } catch {
      // Ignorar
    }
  }
}
