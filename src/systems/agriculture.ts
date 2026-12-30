import {
  type BlockCustomComponent,
  EntityComponentTypes,
  EquipmentSlot,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import {
  PLANT_BY_ID,
  PLANT_BY_ITEM_ID,
  type GrowEnvironment,
} from "../config/agriculture.js";
import { THERMOBLADE_ITEM_ID } from "../config/gear.js";
import { MARINE_KNIFE_ITEM_ID } from "../config/resources.js";
import { distance3D } from "../core/mathUtils.js";
import { isSurvivalLikeGameMode, isWaterLikeBlock, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { OxygenSystem } from "./oxygen.js";

export const EXTERIOR_GROWBED_BLOCK_ID = "pelagos:exterior_growbed";
export const INTERIOR_GROWBED_BLOCK_ID = "pelagos:interior_growbed";
export const PLANT_POT_BLOCK_ID = "pelagos:plant_pot";
export const PLANTER_COMPONENT_ID = "pelagos:planter_behavior";

const PLANTERS_SHARD_PREFIX = "pelagos:planters_v1";
const BRAIN_CORAL_BUBBLE_INTERVAL_SECONDS = 12;
const BRAIN_CORAL_OXYGEN_PER_CYCLE = 15; // 3 burbujas (~5 s O2 cada una)

export interface PlantedCropSlot {
  readonly cropId: string;
  elapsedSeconds: number;
  readonly requiredSeconds: number;
  bubbleAccumulatorSeconds?: number;
}

export interface PlanterRecord {
  readonly id: string;
  readonly blockTypeId: string;
  readonly environment: GrowEnvironment;
  readonly maxSlots: number;
  readonly dimensionId: string;
  readonly location: Vector3;
  slots: PlantedCropSlot[];
}

/**
 * Función pura de avance de crecimiento de un cultivo (usada en runtime y tests unitarios).
 */
export function stepCropSlot(
  slot: PlantedCropSlot,
  dtSeconds: number
): { slot: PlantedCropSlot; isMature: boolean; progressRatio: number } {
  const nextElapsed = Math.min(slot.requiredSeconds, slot.elapsedSeconds + Math.max(0, dtSeconds));
  const nextSlot: PlantedCropSlot = {
    ...slot,
    elapsedSeconds: nextElapsed,
  };
  const ratio = slot.requiredSeconds > 0 ? nextElapsed / slot.requiredSeconds : 1;
  return {
    slot: nextSlot,
    isMature: nextElapsed >= slot.requiredSeconds,
    progressRatio: Math.round(ratio * 1000) / 1000,
  };
}

/**
 * Sistema de Agricultura (Bloque 3 §3.2):
 *  - Macetero Exterior (`pelagos:exterior_growbed`, 4 slots, flora acuática bajo agua).
 *  - Macetero Interior (`pelagos:interior_growbed`, 4 slots, cultivos terrestres).
 *  - Maceta (`pelagos:plant_pot`, 1 slot, cultivos terrestres).
 *  - Soporta las 17 plantas con tiempos reales exactos, cosecha de semillas con cuchillo
 *    y emisión de 3 burbujas de O2 por ciclo en el Coral Cerebro.
 */
export class AgricultureSystem {
  private readonly planters = new Map<string, PlanterRecord>();
  private runHandle: number | undefined;
  private persistCounter = 0;
  private loaded = false;

  constructor(private readonly oxygen: OxygenSystem) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const comp: BlockCustomComponent = {
      onPlace: (event) => {
        this.getOrCreatePlanter(event.block.typeId, event.block.dimension.id, event.block.location);
        this.saveAll();
      },
      onPlayerBreak: (event) => {
        const id = this.key(event.block.dimension.id, event.block.location);
        this.planters.delete(id);
        this.saveAll();
      },
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const planter = this.getOrCreatePlanter(
          event.block.typeId,
          event.block.dimension.id,
          event.block.location
        );
        void this.openPlanterUi(event.player, planter);
      },
    };
    startupEvent.blockComponentRegistry.registerCustomComponent(PLANTER_COMPONENT_ID, comp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    this.runHandle = system.runInterval(() => {
      this.tick(4);
    }, 80); // Cada 4 s
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveAll();
  }

  private getOrCreatePlanter(
    blockTypeId: string,
    dimensionId: string,
    location: Vector3
  ): PlanterRecord {
    const id = this.key(dimensionId, location);
    let rec = this.planters.get(id);
    if (!rec) {
      const environment: GrowEnvironment =
        blockTypeId === EXTERIOR_GROWBED_BLOCK_ID ? "outdoor" : "indoor";
      const maxSlots = blockTypeId === PLANT_POT_BLOCK_ID ? 1 : 4;
      rec = {
        id,
        blockTypeId,
        environment,
        maxSlots,
        dimensionId,
        location: { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) },
        slots: [],
      };
      this.planters.set(id, rec);
    }
    return rec;
  }

  private tick(dtSeconds: number): void {
    const players = world.getAllPlayers();

    for (const planter of this.planters.values()) {
      for (let i = 0; i < planter.slots.length; i++) {
        const current = planter.slots[i]!;
        const stepped = stepCropSlot(current, dtSeconds);
        planter.slots[i] = stepped.slot;

        // Coral Cerebro maduro en Macetero Exterior: emite 3 burbujas de O2 por ciclo
        if (stepped.isMature && planter.environment === "outdoor") {
          const spec = PLANT_BY_ID.get(current.cropId);
          if (spec?.oxygenBubblesPerCycle) {
            const nextAcc = (stepped.slot.bubbleAccumulatorSeconds ?? 0) + dtSeconds;
            if (nextAcc >= BRAIN_CORAL_BUBBLE_INTERVAL_SECONDS) {
              stepped.slot.bubbleAccumulatorSeconds = 0;
              this.emitBrainCoralBubbles(planter, players, spec.oxygenBubblesPerCycle);
            } else {
              stepped.slot.bubbleAccumulatorSeconds = nextAcc;
            }
          }
        }
      }
    }

    this.persistCounter++;
    if (this.persistCounter >= 5) {
      this.persistCounter = 0;
      this.saveAll();
    }
  }

  private emitBrainCoralBubbles(
    planter: PlanterRecord,
    players: readonly Player[],
    bubbleCount: number
  ): void {
    let dim;
    try {
      dim = world.getDimension(planter.dimensionId);
    } catch {
      return;
    }

    for (let b = 0; b < bubbleCount; b++) {
      try {
        dim.spawnParticle("minecraft:bubble_column_up_particle", {
          x: planter.location.x + 0.5 + (Math.random() - 0.5) * 0.4,
          y: planter.location.y + 1.1 + b * 0.35,
          z: planter.location.z + 0.5 + (Math.random() - 0.5) * 0.4,
        });
      } catch {
        // Ignorar en chunks descargados
      }
    }

    for (const p of players) {
      if (!p.isValid || p.dimension.id !== planter.dimensionId) continue;
      if (distance3D(p.location, planter.location) <= 4.5) {
        this.oxygen.addOxygenSeconds(p, BRAIN_CORAL_OXYGEN_PER_CYCLE);
        try {
          p.playSound("bubble.pop", { volume: 0.5, pitch: 1.35 });
        } catch {
          // Ignorar
        }
      }
    }
  }

  private async openPlanterUi(player: Player, planter: PlanterRecord): Promise<void> {
    const eq = player.getComponent(EntityComponentTypes.Equippable);
    const heldId = eq?.getEquipment(EquipmentSlot.Mainhand)?.typeId;
    const holdingKnife = heldId === MARINE_KNIFE_ITEM_ID || heldId === THERMOBLADE_ITEM_ID;

    const envLabel =
      planter.environment === "outdoor" ? "Exterior (Acuático)" : "Interior (Terrestre)";

    const lines = [
      `§7Tipo: §b${envLabel} §7| Espacios: §f${planter.slots.length}/${planter.maxSlots}`,
      holdingKnife ? "§eCuchillo equipado: cosechar entregará semillas/esquejes." : "",
      "",
      ...(planter.slots.length > 0
        ? planter.slots.map((s, idx) => {
            const spec = PLANT_BY_ID.get(s.cropId);
            const pct = Math.min(100, Math.floor((s.elapsedSeconds / s.requiredSeconds) * 100));
            const status =
              pct >= 100
                ? "§aMADURO"
                : `§e${pct}% (~${Math.ceil((s.requiredSeconds - s.elapsedSeconds) / 60)}m)`;
            return `${idx + 1}. ${spec?.displayName ?? s.cropId} — ${status}`;
          })
        : ["§8Sin cultivos plantados todavía."]),
    ].filter((l) => l.length > 0);

    const form = new ActionFormData()
      .title(
        planter.blockTypeId === PLANT_POT_BLOCK_ID
          ? "Maceta"
          : planter.environment === "outdoor"
            ? "Macetero Exterior"
            : "Macetero Interior"
      )
      .body(lines.join("\n"))
      .button("Plantar desde inventario")
      .button(holdingKnife ? "Cortar semillas con Cuchillo" : "Cosechar cultivos maduros")
      .button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !player.isValid) return;
    if (this.planters.get(planter.id) !== planter || player.dimension.id !== planter.dimensionId) return;

    if (resp.selection === 0) {
      this.tryPlantFromInventory(player, planter);
    } else if (resp.selection === 1) {
      const currentTool = player.getComponent(EntityComponentTypes.Equippable)
        ?.getEquipment(EquipmentSlot.Mainhand)?.typeId;
      if (holdingKnife !== (currentTool === MARINE_KNIFE_ITEM_ID || currentTool === THERMOBLADE_ITEM_ID)) {
        player.sendMessage("§e[CULTIVO]§r Cambió la herramienta. Vuelve a abrir el macetero.");
        return;
      }
      this.harvestMature(player, planter, holdingKnife);
    }
  }

  private tryPlantFromInventory(player: Player, planter: PlanterRecord): void {
    if (planter.slots.length >= planter.maxSlots) {
      player.sendMessage(`§e[CULTIVO]§r Macetero lleno (${planter.maxSlots}/${planter.maxSlots}).`);
      return;
    }

    // Verificar agua para Macetero Exterior
    if (planter.environment === "outdoor") {
      const blk = tryGetBlock(player.dimension, planter.location);
      const above = tryGetBlock(player.dimension, {
        x: planter.location.x,
        y: planter.location.y + 1,
        z: planter.location.z,
      });
      if (!isWaterLikeBlock(blk) && !isWaterLikeBlock(above)) {
        player.sendMessage("§e[CULTIVO]§r El Macetero Exterior debe estar sumergido bajo el agua.");
        return;
      }
    }

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    if (!inv) return;

    for (let i = 0; i < inv.size; i++) {
      const stack = inv.getItem(i);
      if (!stack) continue;
      const spec = PLANT_BY_ITEM_ID.get(stack.typeId);
      if (!spec || spec.environment !== planter.environment) continue;

      if (isSurvivalLikeGameMode(player)) {
        if (stack.amount <= 1) inv.setItem(i, undefined);
        else {
          stack.amount -= 1;
          inv.setItem(i, stack);
        }
      }

      planter.slots.push({
        cropId: spec.id,
        elapsedSeconds: 0,
        requiredSeconds: spec.growthSeconds,
        bubbleAccumulatorSeconds: 0,
      });
      this.saveAll();

      try {
        player.playSound("dig.grass", { volume: 0.65, pitch: 1.1 });
      } catch {
        // Ignorar
      }
      player.sendMessage(
        `§a[CULTIVO]§r Plantado: §b${spec.displayName}§r (madura en ${Math.round(spec.growthSeconds / 60)} min).`
      );
      return;
    }

    player.sendMessage(
      `§e[CULTIVO]§r No llevas semillas/plantas válidas para entorno §b${planter.environment === "outdoor" ? "acuático" : "terrestre"}§r.`
    );
  }

  private harvestMature(player: Player, planter: PlanterRecord, withKnife: boolean): void {
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    let harvestedCount = 0;

    for (let i = planter.slots.length - 1; i >= 0; i--) {
      const slot = planter.slots[i]!;
      if (slot.elapsedSeconds < slot.requiredSeconds) continue;
      const spec = PLANT_BY_ID.get(slot.cropId);
      if (!spec) continue;

      const yieldAmt = withKnife ? spec.knifeSeedYield : spec.harvestYield;
      // Bedrock puede construir una pila mayor que maxAmount. Dividir antes de entregarla.
      const limit = new ItemStack(spec.itemId).maxAmount;
      for (let remaining = yieldAmt; remaining > 0;) {
        const stack = new ItemStack(spec.itemId, Math.min(limit, remaining));
        remaining -= stack.amount;
        const left = inv ? inv.addItem(stack) : stack;
        if (left) player.dimension.spawnItem(left, player.location);
      }

      if (withKnife) {
        // Cortar con cuchillo extrae semillas y libera el espacio
        planter.slots.splice(i, 1);
      } else {
        // Cosecha normal reinicia el ciclo de crecimiento del brote
        slot.elapsedSeconds = 0;
        slot.bubbleAccumulatorSeconds = 0;
      }
      harvestedCount += yieldAmt;
    }

    if (harvestedCount === 0) {
      player.sendMessage("§7[CULTIVO]§r Ninguna planta está madura aún (100%).");
      return;
    }

    this.saveAll();
    try {
      player.playSound("random.pop", { volume: 0.65, pitch: 1.2 });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      withKnife
        ? `§a[CULTIVO]§r Extraídas §f${harvestedCount}×§a semillas/muestras con cuchillo.`
        : `§a[CULTIVO]§r Cosechados §f${harvestedCount}×§a productos maduros.`
    );
  }

  private key(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadAll(): void {
    const raw = loadShardedWorldString(PLANTERS_SHARD_PREFIX);
    if (raw.length === 0) return;
    try {
      const list = JSON.parse(raw) as PlanterRecord[];
      if (Array.isArray(list)) {
        for (const p of list) if (p?.id) this.planters.set(p.id, p);
      }
    } catch {
      // Ignorar
    }
  }

  private saveAll(): void {
    saveShardedWorldString(PLANTERS_SHARD_PREFIX, JSON.stringify(Array.from(this.planters.values())));
  }
}
