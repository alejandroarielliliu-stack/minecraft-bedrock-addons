import {
  EntityComponentTypes,
  type ItemCustomComponent,
  type Player,
  type StartupEvent,
} from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import {
  PELAGOS_RECIPES,
  PELAGOS_RECIPE_BY_ID,
  evaluateRecipeProgress,
  type PelagosRecipeSpec,
  type RecipeCategory,
} from "../config/recipesCatalog.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import type { BeaconSystem } from "./beacons.js";
import type { GameModeManager } from "./gameModes.js";
import type { EnvironmentalHazardsSystem } from "./hazards.js";
import type { KharaaSystem } from "./kharaa.js";
import type { OxygenSystem } from "./oxygen.js";
import type { RadioSystem } from "./radio.js";
import type { ScannerSystem } from "./scanner.js";
import type { SolarCycleSystem } from "./solarCycle.js";
import type { VitalsSystem } from "./vitals.js";
import type { WorldEventsSystem } from "./worldEvents.js";

export const PDA_ITEM_COMPONENT_ID = "pelagos:pda_behavior";
export const MAX_PINNED_RECIPES = 4;

const PINNED_RECIPES_PROP = "pelagos:pinned_recipes_v1";

export interface PdaDependencies {
  readonly scanner: ScannerSystem;
  readonly beacons: BeaconSystem;
  readonly radio: RadioSystem;
  readonly gameModes: GameModeManager;
  readonly kharaa: KharaaSystem;
  readonly worldEvents: WorldEventsSystem;
  readonly hazards: EnvironmentalHazardsSystem;
  readonly solarCycle: SolarCycleSystem;
  readonly oxygen: OxygenSystem;
  readonly vitals: VitalsSystem;
}

export function buildInventoryCountMap(player: Player): Record<string, number> {
  const counts: Record<string, number> = {};
  const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
  if (!inv) return counts;
  for (let i = 0; i < inv.size; i++) {
    const item = inv.getItem(i);
    if (!item) continue;
    counts[item.typeId] = (counts[item.typeId] ?? 0) + item.amount;
  }
  return counts;
}

/**
 * Función pura para gestionar la lista de hasta 4 Recetas Fijadas (Pinned Recipes).
 */
export function togglePinnedRecipeId(
  currentIds: readonly string[],
  recipeId: string,
  maxPinned = MAX_PINNED_RECIPES
): { nextIds: string[]; added: boolean; replacedOldest: boolean } {
  const idx = currentIds.indexOf(recipeId);
  if (idx >= 0) {
    const next = [...currentIds];
    next.splice(idx, 1);
    return { nextIds: next, added: false, replacedOldest: false };
  }
  const next = [...currentIds];
  let replacedOldest = false;
  if (next.length >= maxPinned) {
    next.shift();
    replacedOldest = true;
  }
  next.push(recipeId);
  return { nextIds: next, added: true, replacedOldest };
}

/**
 * PDA Interactiva de PELAGOS (`pelagos:pda`, Bloque 3 §2) con 5 pestañas:
 *  1. Planos (progreso N/M de blueprints.ts)
 *  2. Recetas Fijadas (hasta 4 recetas con conteo en inventario vs faltantes)
 *  3. Balizas y Pings (activar/ocultar, nombre/color, coordenadas y distancia)
 *  4. Registro de Radio (mensajes recibidos y avisos pendientes)
 *  5. Telemetría y Estado (modo, Kharaa, Aurora, Sunbeam/QEP y energía de base)
 */
export class PdaSystem {
  constructor(private readonly deps: PdaDependencies) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const comp: ItemCustomComponent = {
      onUse: (event) => {
        void this.openMainPda(event.source);
      },
    };
    startupEvent.itemComponentRegistry.registerCustomComponent(PDA_ITEM_COMPONENT_ID, comp);
  }

  public getPinnedRecipeIds(player: Player): string[] {
    try {
      const raw = player.getDynamicProperty(PINNED_RECIPES_PROP);
      if (typeof raw === "string" && raw.length > 0) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((x): x is string => typeof x === "string" && PELAGOS_RECIPE_BY_ID.has(x))
            .slice(0, MAX_PINNED_RECIPES);
        }
      }
    } catch {
      // Ignorar
    }
    return [];
  }

  public savePinnedRecipeIds(player: Player, ids: readonly string[]): void {
    try {
      player.setDynamicProperty(PINNED_RECIPES_PROP, JSON.stringify(ids.slice(0, MAX_PINNED_RECIPES)));
    } catch {
      // Ignorar
    }
  }

  public async openMainPda(player: Player): Promise<void> {
    if (!player.isValid) return;

    const pinnedCount = this.getPinnedRecipeIds(player).length;
    const pendingRadio = this.deps.radio.getPendingCount();
    const visibleBeacons = this.deps.beacons.getSignalsWithDistance(player, true).length;

    const form = new ActionFormData()
      .title("PDA — PELAGOS OS")
      .body(
        [
          `§7Modo: §b${this.deps.gameModes.getMode()} §7| Kharaa: §d${this.deps.kharaa.getStage()}`,
          pendingRadio > 0
            ? `§e● ${pendingRadio} mensaje(s) de Radio pendiente(s)`
            : "§8Sin avisos de Radio pendientes",
        ].join("\n")
      )
      .button("1. Planos (N/M)\n§8Progreso del Escáner")
      .button(`2. Recetas Fijadas (${pinnedCount}/${MAX_PINNED_RECIPES})\n§8Ingredientes en inventario`)
      .button(`3. Balizas y Pings (${visibleBeacons} activos)\n§8Cápsulas, Degasi y propias`)
      .button(`4. Registro de Radio\n§8${pendingRadio > 0 ? `${pendingRadio} pendiente(s)` : "Historial de mensajes"}`)
      .button("5. Telemetría y Estado\n§8Kharaa, Aurora, QEP y Energía");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    switch (resp.selection) {
      case 0:
        await this.openBlueprintsTab(player);
        break;
      case 1:
        await this.openPinnedRecipesTab(player);
        break;
      case 2:
        await this.openBeaconsTab(player);
        break;
      case 3:
        await this.openRadioTab(player);
        break;
      case 4:
        await this.openTelemetryTab(player);
        break;
    }
  }

  // ── Pestaña 1: Planos ──────────────────────────────────────────────────────
  private async openBlueprintsTab(player: Player): Promise<void> {
    const lines = this.deps.scanner.getBlueprintSummaryLines(player);
    const form = new ActionFormData()
      .title("PDA — 1. Planos")
      .body(lines.join("\n"))
      .button("← Volver al Menú PDA");

    const resp = await form.show(player).catch(() => undefined);
    if (resp && !resp.canceled && player.isValid) {
      await this.openMainPda(player);
    }
  }

  // ── Pestaña 2: Recetas Fijadas (hasta 4) ───────────────────────────────────
  private async openPinnedRecipesTab(player: Player): Promise<void> {
    const pinnedIds = this.getPinnedRecipeIds(player);
    const invCounts = buildInventoryCountMap(player);

    const blocks: string[] = [];
    if (pinnedIds.length === 0) {
      blocks.push("§7No tienes recetas fijadas. Fija hasta 4 para ver qué materiales te faltan.");
    } else {
      for (const id of pinnedIds) {
        const recipe = PELAGOS_RECIPE_BY_ID.get(id);
        if (!recipe) continue;
        const prog = evaluateRecipeProgress(recipe, invCounts);
        const header = prog.craftable
          ? `§a✓ ${recipe.displayName} §2(LISTA)`
          : `§e• ${recipe.displayName}`;
        const ingLines = prog.lines
          .map((l) =>
            l.missing === 0
              ? `   §a${l.label}: ${l.have}/${l.need}`
              : `   §c${l.label}: ${l.have}/${l.need} (faltan ${l.missing})`
          )
          .join("\n");
        blocks.push(`${header}\n${ingLines}`);
      }
    }

    const form = new ActionFormData()
      .title(`PDA — 2. Recetas Fijadas (${pinnedIds.length}/${MAX_PINNED_RECIPES})`)
      .body(blocks.join("\n\n"))
      .button("Fijar / Quitar receta del catálogo")
      .button("Limpiar todas las fijadas")
      .button("← Volver al Menú PDA");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !player.isValid) return;

    if (resp.selection === 0) {
      await this.openRecipeCategoryPicker(player);
    } else if (resp.selection === 1) {
      this.savePinnedRecipeIds(player, []);
      await this.openPinnedRecipesTab(player);
    } else {
      await this.openMainPda(player);
    }
  }

  private async openRecipeCategoryPicker(player: Player): Promise<void> {
    const categories: readonly { id: RecipeCategory; label: string }[] = [
      { id: "materials", label: "Materiales básicos" },
      { id: "electronics", label: "Electrónica y Baterías" },
      { id: "tools", label: "Herramientas y Desplegables" },
      { id: "equipment", label: "Equipo y Trajes" },
      { id: "stations", label: "Estaciones, Generadores y Muebles" },
      { id: "food_water", label: "Agua y Suministros" },
    ];

    const form = new ActionFormData()
      .title("Fijar Receta — Categoría")
      .body("Elige una categoría para fijar o desfijar recetas (máx. 4):");
    for (const c of categories) form.button(c.label);
    form.button("← Volver");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;
    if (resp.selection >= categories.length) {
      await this.openPinnedRecipesTab(player);
      return;
    }

    const chosen = categories[resp.selection]!;
    await this.openRecipeListForCategory(player, chosen.id, chosen.label);
  }

  private async openRecipeListForCategory(
    player: Player,
    category: RecipeCategory,
    titleLabel: string
  ): Promise<void> {
    const pinnedIds = this.getPinnedRecipeIds(player);
    const list: PelagosRecipeSpec[] = PELAGOS_RECIPES.filter((r) => r.category === category);

    const form = new ActionFormData()
      .title(`Fijar — ${titleLabel}`)
      .body("Pulsa una receta para fijarla o quitarla:");
    for (const r of list) {
      const isPinned = pinnedIds.includes(r.id);
      form.button(`${isPinned ? "§a[FIJADA] " : ""}${r.displayName}`);
    }
    form.button("← Volver");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;
    if (resp.selection >= list.length) {
      await this.openPinnedRecipesTab(player);
      return;
    }

    const chosen = list[resp.selection]!;
    const res = togglePinnedRecipeId(pinnedIds, chosen.id);
    this.savePinnedRecipeIds(player, res.nextIds);
    player.sendMessage(
      res.added
        ? `§3[PDA]§r Receta fijada: §b${chosen.displayName}§r${res.replacedOldest ? " (reemplazó la más antigua)" : ""}.`
        : `§3[PDA]§r Receta quitada: §7${chosen.displayName}§r.`
    );
    await this.openPinnedRecipesTab(player);
  }

  // ── Pestaña 3: Balizas y Pings ─────────────────────────────────────────────
  private async openBeaconsTab(player: Player): Promise<void> {
    const signals = this.deps.beacons.getSignalsWithDistance(player, false);

    const form = new ActionFormData()
      .title("PDA — 3. Balizas y Pings")
      .body(
        signals.length > 0
          ? "Pulsa cualquier señal para editar nombre, color o visibilidad:"
          : "§7Aún no hay balizas ni pings registrados. Despliega una Baliza o usa la Radio."
      );

    for (const item of signals) {
      const s = item.signal;
      const visTag = s.visible ? "§a[ON]" : "§8[OFF]";
      form.button(
        `${visTag} ${s.color}${s.name}\n§8${item.distanceMeters} m · (${s.location.x}, ${s.location.y}, ${s.location.z})`
      );
    }
    form.button("← Volver al Menú PDA");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (resp.selection >= signals.length) {
      await this.openMainPda(player);
      return;
    }

    const chosen = signals[resp.selection]!;
    await this.deps.beacons.openEditSignalUi(player, chosen.signal.id);
    if (player.isValid) {
      await this.openBeaconsTab(player);
    }
  }

  // ── Pestaña 4: Registro de Radio ───────────────────────────────────────────
  private async openRadioTab(player: Player): Promise<void> {
    const log = this.deps.radio.getReceivedLog();
    const pending = this.deps.radio.getPendingCount();
    const repaired = this.deps.radio.isRepaired();

    const bodyLines = [
      `§7Estado Radio: ${repaired ? "§aOperativa" : "§cAveriada (usa Reparador)"} §7| Pendientes: §e${pending}`,
      "",
      ...(log.length > 0
        ? log
            .slice(-8)
            .reverse()
            .map((e) => `§b• ${e.title} §8(${e.sender})\n  §7"${e.body}"`)
        : ["§8Sin transmisiones registradas todavía."]),
    ];

    const form = new ActionFormData()
      .title("PDA — 4. Registro de Radio")
      .body(bodyLines.join("\n"));

    if (repaired && pending > 0) {
      form.button(`Reproducir mensaje pendiente (${pending})`);
    }
    form.button("← Volver al Menú PDA");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    if (repaired && pending > 0 && resp.selection === 0) {
      this.deps.radio.playNextMessage(player, false);
      return;
    }
    await this.openMainPda(player);
  }

  // ── Pestaña 5: Telemetría y Estado ─────────────────────────────────────────
  private async openTelemetryTab(player: Player): Promise<void> {
    const ev = this.deps.worldEvents.getState();
    const hazard = this.deps.hazards.getPlayerSnapshot(player.id);
    const vitals = this.deps.vitals.getPlayerVitals(player);
    const o2 = this.deps.oxygen.getPlayerState(player);
    const habitat = PelagosBridge.getPlayerHabitat(player);
    const power = habitat ? PelagosBridge.getPowerGrid().getBasePowerStats(habitat.id) : undefined;
    const solarPct = Math.round(this.deps.solarCycle.getSolarIntensity() * 100);

    const lines = [
      `§7Modo de juego: §f${this.deps.gameModes.getMode()}`,
      `§7Infección Kharaa: §d${this.deps.kharaa.getStage()}`,
      `§7Aurora: §f${ev.auroraPhase} §7(fugas: ${ev.auroraLeaksRemaining})`,
      `§7Radiación local: ${hazard?.inRadiation ? "§cPELIGRO ACTIVO" : "§aSegura"} §7| Temp: §f${Math.round(hazard?.temperatureC ?? 22)}°C`,
      `§7Sunbeam: §b${ev.sunbeamPhase} §7| QEP: ${ev.qepActive ? "§cActiva" : "§aDesactivada"}`,
      `§7Ciclo Solar: §e${solarPct}%${this.deps.solarCycle.isEclipseActive() ? " §5(ECLIPSE)" : ""}`,
      `§7Vitales: §bO2 ${Math.ceil(o2.currentOxygenSeconds)}/${Math.round(o2.maxOxygenSeconds)}s §7| §6Comida ${Math.round(vitals.food)} §7| §bAgua ${Math.round(vitals.water)}`,
      power
        ? `§7Base (${habitat!.id}): §e${Math.round(power.stored)}/${Math.round(power.capacity)} E §7(${power.netEpm >= 0 ? "+" : ""}${Math.round(power.netEpm)} EPM, ${power.generatorCount} gen.)`
        : "§7Base actual: §8Exterior / sin red conectada",
    ];

    const form = new ActionFormData()
      .title("PDA — 5. Telemetría y Estado")
      .body(lines.join("\n"))
      .button("← Volver al Menú PDA");

    const resp = await form.show(player).catch(() => undefined);
    if (resp && !resp.canceled && player.isValid) {
      await this.openMainPda(player);
    }
  }
}
