import { type Player, system, world } from "@minecraft/server";
import { resolveBiomeAt } from "../config/biomes.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { getPlayerSubmersionInfo } from "../core/playerContext.js";

const FOG_TAG = "pelagos:depth_fog";

/**
 * Niebla submarina por capa de profundidad (`player.fogSettings`).
 * Consulta `PelagosBridge.getPlayerHabitat(player)` para soportar tanto los módulos
 * de `BaseBuilderSystem` como los hábitats y el Cyclops de Parte 1 (incluyendo estado inundado).
 */
export class DepthFogSystem {
  private readonly activeFog = new Map<string, string>();
  private readonly insideDryHabitat = new Set<string>();

  public init(): void {
    system.runInterval(() => {
      for (const player of world.getAllPlayers()) {
        if (!player.isValid) continue;
        const habitat = PelagosBridge.getPlayerHabitat(player);
        const insideDry = habitat !== undefined && !habitat.isFlooded;
        const sub = getPlayerSubmersionInfo(player);
        const desiredFog = insideDry
          ? undefined
          : sub.isUnderwater
            ? resolveBiomeAt(player.location, sub.effectiveDepthMeters, player.id).fogId
            : undefined;
        this.syncFog(player, desiredFog);

        if (!insideDry) {
          this.insideDryHabitat.delete(player.id);
        } else if (!this.insideDryHabitat.has(player.id)) {
          this.insideDryHabitat.add(player.id);
          const powerTag = habitat.hasPower ? "Zona segura" : "Sin energía";
          const kindLabel =
            habitat.kind === "cyclops"
              ? "Cyclops"
              : habitat.kind === "lifepod"
                ? "Cápsula Salvavidas"
                : "Hábitat Presurizado";
          player.onScreenDisplay.setTitle(" ", {
            subtitle: `§3⌂ ${kindLabel} — ${powerTag}`,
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
    this.insideDryHabitat.delete(playerId);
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
