import { type Player, system, world } from "@minecraft/server";
import { getPlayerSubmersionInfo } from "../core/playerContext.js";
import type { BaseBuilderSystem } from "./baseBuilder.js";

const FOG_TAG = "pelagos:depth_fog";

export class DepthFogSystem {
  private readonly activeFog = new Map<string, string>();
  private readonly insideBase = new Set<string>();

  constructor(private readonly bases: BaseBuilderSystem) {}

  public init(): void {
    system.runInterval(() => {
      for (const player of world.getAllPlayers()) {
        if (!player.isValid) continue;
        const inside = this.bases.isPlayerInsideBase(player) !== undefined;
        this.syncFog(player, inside ? undefined : getPlayerSubmersionInfo(player).zone?.fogId);

        if (!inside) {
          this.insideBase.delete(player.id);
        } else if (!this.insideBase.has(player.id)) {
          this.insideBase.add(player.id);
          player.onScreenDisplay.setTitle(" ", {
            subtitle: "§3⌂ Hábitat Presurizado — Zona segura",
            fadeInDuration: 3,
            stayDuration: 30,
            fadeOutDuration: 12,
          });
          player.playSound("note.chime", { volume: 0.35, pitch: 1.15 });
        }
      }
    }, 20);
  }

  public getActiveFogId(playerId: string): string | undefined {
    return this.activeFog.get(playerId);
  }

  public resetPlayer(player: Player): void {
    this.removePlayerById(player.id);
    try {
      player.fogSettings.remove(FOG_TAG);
    } catch {
      // La entidad puede no estar disponible durante la reaparición.
    }
  }

  public removePlayerById(playerId: string): void {
    this.activeFog.delete(playerId);
    this.insideBase.delete(playerId);
  }

  private syncFog(player: Player, desired: string | undefined): void {
    if (this.activeFog.get(player.id) === desired) return;
    try {
      player.fogSettings.remove(FOG_TAG);
      this.activeFog.delete(player.id);
      if (desired) {
        player.fogSettings.push(desired, FOG_TAG);
        this.activeFog.set(player.id, desired);
      }
    } catch {
      // Reintentar cuando el cliente haya cargado la dimensión y sus recursos.
    }
  }
}
