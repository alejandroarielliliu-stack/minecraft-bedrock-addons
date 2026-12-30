import {
  type BlockCustomComponent,
  EntityComponentTypes,
  ItemStack,
  type Player,
  type StartupEvent,
} from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { EDIBLE_FISH_SPECS } from "../config/consumables.js";
import {
  PELAGOS_RECIPES,
  evaluateRecipeProgress,
  type PelagosRecipeSpec,
  type RecipeCategory,
} from "../config/recipesCatalog.js";
import { SALT_DEPOSIT_ITEM_ID } from "../config/resources.js";
import type { GameModeManager } from "./gameModes.js";
import { buildInventoryCountMap } from "./pda.js";
import type { RadioSystem } from "./radio.js";

export const FABRICATOR_COMPONENT_ID = "pelagos:fabricator_behavior";
export const MOD_STATION_BLOCK_ID = "pelagos:modification_station";
export const MOD_STATION_COMPONENT_ID = "pelagos:modification_station_behavior";

function consumeItems(player: Player, itemId: string, count: number): void {
  const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
  if (!inv) return;
  let rem = count;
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

function giveItem(player: Player, itemId: string, count: number): void {
  const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
  const stack = new ItemStack(itemId, count);
  const left = inv ? inv.addItem(stack) : stack;
  if (left) player.dimension.spawnItem(left, player.location);
}

/**
 * Estaciones de Crafteo interactivas (Bloque 3 §5):
 *  - Fabricador (`pelagos:fabricator`): materiales, electrónica, herramientas, equipo,
 *    estaciones/muebles y cocinado/curado directo de los 14 peces comestibles.
 *  - Estación de Modificaciones (`pelagos:modification_station`): mejoras `[Mod]`
 *    (Termocuchillo, Ultra Glide, Aletas de Carga, Tanque Ligero, Tanque UHC).
 */
export class CraftingStationsSystem {
  constructor(
    private readonly gameModes: GameModeManager,
    private readonly radio?: RadioSystem
  ) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const fabComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        void this.openFabricatorMenu(event.player);
      },
    };

    const modComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        void this.openModificationStationMenu(event.player);
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(FABRICATOR_COMPONENT_ID, fabComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(MOD_STATION_COMPONENT_ID, modComp);
  }

  public async openFabricatorMenu(player: Player): Promise<void> {
    const form = new ActionFormData()
      .title("Fabricador — PELAGOS")
      .body("Selecciona una categoría para fabricar al instante:")
      .button("Materiales Básicos")
      .button("Electrónica y Baterías")
      .button("Herramientas y Desplegables")
      .button("Equipo Personal y Trajes")
      .button("Estaciones, Generadores y Muebles")
      .button("Comida (14 Peces Cocinados / Curados) y Agua");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;

    const categoryMap: readonly (RecipeCategory | "fish_kitchen")[] = [
      "materials",
      "electronics",
      "tools",
      "equipment",
      "stations",
      "fish_kitchen",
    ];
    const picked = categoryMap[resp.selection]!;

    if (picked === "fish_kitchen") {
      await this.openFoodAndFishMenu(player);
      return;
    }

    const recipes = PELAGOS_RECIPES.filter(
      (r) => r.category === picked && r.station !== "modification_station"
    );
    await this.openRecipeCraftList(player, "Fabricador", recipes);
  }

  public async openModificationStationMenu(player: Player): Promise<void> {
    const recipes = PELAGOS_RECIPES.filter((r) => r.station === "modification_station");
    await this.openRecipeCraftList(player, "Estación de Modificaciones [Mod]", recipes);
  }

  private async openRecipeCraftList(
    player: Player,
    title: string,
    recipes: readonly PelagosRecipeSpec[]
  ): Promise<void> {
    const creative = this.gameModes.isCreative(player);
    const counts = buildInventoryCountMap(player);

    const form = new ActionFormData()
      .title(title)
      .body(creative ? "§bModo Creativo: fabricación gratuita." : "§7Verde = tienes todos los ingredientes.");

    for (const r of recipes) {
      const prog = evaluateRecipeProgress(r, counts);
      const ok = creative || prog.craftable;
      const summary = r.ingredients.map((i) => `${i.count}× ${i.label}`).join(", ");
      form.button(`${ok ? "§a✓ " : "§7"}${r.displayName}\n§8${summary}`);
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;
    if (resp.selection >= recipes.length) return;

    const chosen = recipes[resp.selection]!;
    this.tryCraftRecipe(player, chosen);
  }

  private tryCraftRecipe(player: Player, recipe: PelagosRecipeSpec): boolean {
    const creative = this.gameModes.isCreative(player);
    if (!creative) {
      const counts = buildInventoryCountMap(player);
      const prog = evaluateRecipeProgress(recipe, counts);
      if (!prog.craftable) {
        const missing = prog.lines
          .filter((l) => l.missing > 0)
          .map((l) => `${l.missing}× ${l.label}`)
          .join(", ");
        player.sendMessage(`§e[FABRICADOR]§r Faltan materiales: ${missing}.`);
        return false;
      }
      for (const ing of recipe.ingredients) {
        consumeItems(player, ing.itemId, ing.count);
      }
    }

    giveItem(player, recipe.output.itemId, recipe.output.count);
    if (recipe.extraOutputs) {
      for (const extra of recipe.extraOutputs) {
        giveItem(player, extra.itemId, extra.count);
      }
    }

    this.radio?.notifyItemCrafted(recipe.output.itemId);
    try {
      player.playSound("random.anvil_use", { volume: 0.4, pitch: 1.4 });
    } catch {
      // Ignorar
    }
    player.sendMessage(`§a[FABRICADOR]§r Fabricado: §b${recipe.displayName}§r.`);
    return true;
  }

  private async openFoodAndFishMenu(player: Player): Promise<void> {
    const counts = buildInventoryCountMap(player);
    const saltCount = counts[SALT_DEPOSIT_ITEM_ID] ?? 0;
    const creative = this.gameModes.isCreative(player);

    const actions: { label: string; run: () => void }[] = [];

    // Agua filtrada / desinfectada
    for (const r of PELAGOS_RECIPES.filter((x) => x.category === "food_water")) {
      const ok = creative || evaluateRecipeProgress(r, counts).craftable;
      actions.push({
        label: `${ok ? "§a✓ " : "§7"}${r.displayName}`,
        run: () => {
          this.tryCraftRecipe(player, r);
        },
      });
    }

    // Cocinar o Curar con Sal cualquier pez vivo presente en el inventario (los 14 peces)
    for (const fish of EDIBLE_FISH_SPECS) {
      const rawId = `pelagos:live_${fish.slug}`;
      const haveRaw = counts[rawId] ?? 0;
      if (!creative && haveRaw <= 0) continue;
      // Releer el modo y ambos ingredientes al confirmar. El inventario puede
      // cambiar mientras el jugador tiene abierto el formulario.
      const prepare = (cure: boolean): void => {
        if (!this.gameModes.isCreative(player)) {
          const now = buildInventoryCountMap(player);
          if (!(now[rawId] ?? 0) || (cure && !(now[SALT_DEPOSIT_ITEM_ID] ?? 0))) {
            player.sendMessage("§e[FABRICADOR]§r Ya no tienes todos los ingredientes.");
            return;
          }
          consumeItems(player, rawId, 1);
          if (cure) consumeItems(player, SALT_DEPOSIT_ITEM_ID, 1);
        }
        giveItem(player, `pelagos:${cure ? "cured" : "cooked"}_${fish.slug}`, 1);
        player.sendMessage(`§a[FABRICADOR]§r ${fish.displayName} ${cure ? "curado con sal" : "cocinado"} listo.`);
      };

      actions.push({
        label: `§6Cocinar ${fish.displayName} §8(+${fish.cookedFood}F / +${fish.cookedWater}W)`,
        run: () => prepare(false),
      });

      if (creative || saltCount > 0) {
        actions.push({
          label: `§fCurar ${fish.displayName} (+Sal) §8(+${fish.curedFood}F / -2W, no caduca)`,
          run: () => prepare(true),
        });
      }
    }

    const form = new ActionFormData()
      .title("Fabricador — Sustento y Peces")
      .body("Cocina peces frescos, cúralos con Sal (nunca caducan) o prepara Agua:");

    for (const a of actions) form.button(a.label);
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || resp.selection === undefined || !player.isValid) return;
    if (resp.selection >= actions.length) return;
    actions[resp.selection]!.run();
  }
}
