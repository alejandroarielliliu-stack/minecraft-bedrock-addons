import {
  EntityComponentTypes,
  EquipmentSlot,
  type ItemCustomComponent,
  type Player,
  type StartupEvent,
  system,
  world,
} from "@minecraft/server";
import { ENZYME_42_ITEM_ID } from "../config/resources.js";
import type { KharaaStage } from "../contracts/part1Bridge.js";
import { getPlayerSubmersionInfo, isSurvivalLikeGameMode } from "../core/playerContext.js";
import type { EnvironmentalHazardsSystem } from "./hazards.js";

export const ENZYME_42_COMPONENT_ID = "pelagos:enzyme_42_behavior";

const KHARAA_STAGE_WORLD_PROP = "pelagos:kharaa_stage_v1";
const KHARAA_ELAPSED_WORLD_PROP = "pelagos:kharaa_elapsed_v1";

/**
 * Infección Kharaa (Parte 2 §3.2 — 5 etapas + Curado):
 *  - Etapa 1: Inicio (Warpers pasivos)
 *  - Etapa 2: > 200 s o entrar en Kelp / Grassy (profundidad >= 40 m)
 *  - Etapa 3: Montañas / Aurora (zona irradiada o profundidad >= 100 m tras tiempo)
 *  - Etapa 4: Río Perdido / QEP (salmuera ácida o profundidad >= 180 m)
 *  - Etapa 5: Lava Inactiva / DRF (temperatura extrema >= 50 °C en profundidad >= 200 m)
 *  - Curado: mediante Enzima 42 (`pelagos:enzyme_42`) — permite desactivar QEP y vuelve pasivos a los Warpers.
 */
export class KharaaSystem {
  private stage: KharaaStage = 1;
  private elapsedSeconds = 0;
  private runHandle: number | undefined;
  private persistCounter = 0;

  constructor(private readonly hazards: EnvironmentalHazardsSystem) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const enzymeComp: ItemCustomComponent = {
      onUse: (event) => {
        this.cureWithEnzyme42(event.source);
      },
    };
    startupEvent.itemComponentRegistry.registerCustomComponent(
      ENZYME_42_COMPONENT_ID,
      enzymeComp
    );
  }

  public init(): void {
    if (this.runHandle !== undefined) return;
    this.loadState();

    this.runHandle = system.runInterval(() => {
      this.tick(2);
    }, 40); // Cada 2 s
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveState();
  }

  public getStage(): KharaaStage {
    return this.stage;
  }

  public isCured(): boolean {
    return this.stage === "cured";
  }

  public setStage(next: KharaaStage, announce = true): void {
    if (this.stage === next) return;
    this.stage = next;
    this.saveState();

    if (!announce) return;

    const msg =
      next === "cured"
        ? "§a§l[KHARAA]§r Enzima 42 asimilada — ¡Infección bacteriana curada por completo! Ya puedes desactivar la QEP."
        : `§5[KHARAA]§r La infección bacteriana ha avanzado a §dEtapa ${next}/5§r. (Usa el Escáner agachado para autoanálisis).`;

    for (const p of world.getAllPlayers()) {
      if (!p.isValid) continue;
      p.sendMessage(msg);
      try {
        p.playSound(next === "cured" ? "random.levelup" : "mob.warden.heartbeat", {
          volume: 0.7,
          pitch: next === "cured" ? 1.25 : 0.75,
        });
      } catch {
        // Ignorar
      }
    }
  }

  public advanceStageManual(): KharaaStage {
    if (this.stage === "cured") return "cured";
    if (this.stage < 5) {
      this.setStage((this.stage + 1) as KharaaStage);
    }
    return this.stage;
  }

  private cureWithEnzyme42(player: Player): void {
    if (this.stage === "cured") {
      player.sendMessage("§a[KHARAA]§r Ya estás curado de la bacteria Kharaa.");
      return;
    }

    if (isSurvivalLikeGameMode(player)) {
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId === ENZYME_42_ITEM_ID) {
        if (held.amount <= 1) {
          eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
        } else {
          held.amount -= 1;
          eq!.setEquipment(EquipmentSlot.Mainhand, held);
        }
      }
    }

    this.setStage("cured", true);
    try {
      player.dimension.spawnParticle("minecraft:totem_particle", player.location);
    } catch {
      // Ignorar
    }
  }

  private tick(dtSeconds: number): void {
    if (this.stage === "cured") return;

    this.elapsedSeconds += dtSeconds;

    for (const player of world.getAllPlayers()) {
      if (!player.isValid) continue;
      const sub = getPlayerSubmersionInfo(player);
      const haz = this.hazards.getPlayerSnapshot(player.id);

      // Etapa 1 -> 2: > 200 s o entrar en Kelp / Grassy
      if (this.stage === 1 && (this.elapsedSeconds > 200 || (sub.isUnderwater && sub.effectiveDepthMeters >= 45))) {
        this.setStage(2);
        return;
      }

      // Etapa 2 -> 3: Montañas / Aurora (zona irradiada) o profundidad Zona 2 tras 8 min
      if (
        this.stage === 2 &&
        (haz?.inRadiation || (sub.isUnderwater && sub.effectiveDepthMeters >= 100 && this.elapsedSeconds > 480))
      ) {
        this.setStage(3);
        return;
      }

      // Etapa 3 -> 4: Río Perdido / QEP (salmuera ácida o profundidad >= 180 m)
      if (
        this.stage === 3 &&
        (haz?.inAcidBrine || (sub.isUnderwater && sub.effectiveDepthMeters >= 180))
      ) {
        this.setStage(4);
        return;
      }

      // Etapa 4 -> 5: Lava Inactiva / DRF (calor >= 50 °C a profundidad >= 200 m)
      if (
        this.stage === 4 &&
        sub.isUnderwater &&
        sub.effectiveDepthMeters >= 200 &&
        (haz?.temperatureC ?? 20) >= 50
      ) {
        this.setStage(5);
        return;
      }
    }

    this.persistCounter++;
    if (this.persistCounter >= 15) {
      this.persistCounter = 0;
      this.saveState();
    }
  }

  private loadState(): void {
    try {
      const savedStage = world.getDynamicProperty(KHARAA_STAGE_WORLD_PROP);
      if (
        savedStage === "cured" ||
        savedStage === 1 ||
        savedStage === 2 ||
        savedStage === 3 ||
        savedStage === 4 ||
        savedStage === 5
      ) {
        this.stage = savedStage;
      }
      const savedElapsed = world.getDynamicProperty(KHARAA_ELAPSED_WORLD_PROP);
      if (typeof savedElapsed === "number" && Number.isFinite(savedElapsed)) {
        this.elapsedSeconds = savedElapsed;
      }
    } catch {
      // Estado por defecto
    }
  }

  private saveState(): void {
    try {
      world.setDynamicProperty(KHARAA_STAGE_WORLD_PROP, this.stage);
      world.setDynamicProperty(KHARAA_ELAPSED_WORLD_PROP, Math.round(this.elapsedSeconds));
    } catch {
      // Ignorar
    }
  }
}
