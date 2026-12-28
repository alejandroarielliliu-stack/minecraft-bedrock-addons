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
import { FIRST_AID_KIT_ITEM_ID, FLARE_ITEM_ID, THERMOBLADE_ITEM_ID } from "../config/gear.js";
import { BATTERY_ITEM_ID, ION_BATTERY_ITEM_ID, ION_CUBE_ITEM_ID } from "../config/resources.js";
import { PelagosBridge } from "../contracts/part1Bridge.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";

// ── Block & Custom Component IDs (Bloque 3.1 Props) ───────────────────────────
export const SUPPLY_CRATE_BLOCK_ID = "pelagos:supply_crate";
export const SUPPLY_CRATE_COMPONENT_ID = "pelagos:supply_crate_behavior";
export const TIME_CAPSULE_BLOCK_ID = "pelagos:time_capsule";
export const TIME_CAPSULE_COMPONENT_ID = "pelagos:time_capsule_behavior";
export const LIGHT_STICK_BLOCK_ID = "pelagos:light_stick";
export const LIGHT_STICK_COMPONENT_ID = "pelagos:light_stick_behavior";
export const DESK_BLOCK_ID = "pelagos:desk";
export const DESK_COMPONENT_ID = "pelagos:desk_behavior";
export const TRASH_CAN_BLOCK_ID = "pelagos:trash_can";
export const TRASH_CAN_COMPONENT_ID = "pelagos:trash_can_behavior";

const OPENED_PROPS_SHARD_PREFIX = "pelagos:opened_props_v1";
const LIGHT_STICKS_SHARD_PREFIX = "pelagos:light_sticks_v1";

export const TRASH_CAN_DELETE_SECONDS = 5;

export interface LootRewardItem {
  readonly itemId: string;
  readonly amount: number;
  readonly label: string;
}

const SUPPLY_CRATE_POOL: readonly LootRewardItem[] = [
  { itemId: "pelagos:filtered_water", amount: 1, label: "Agua Filtrada" },
  { itemId: "pelagos:nutrient_block", amount: 1, label: "Bloque de Nutrientes" },
  { itemId: BATTERY_ITEM_ID, amount: 1, label: "Batería" },
  { itemId: FLARE_ITEM_ID, amount: 2, label: "Bengalas" },
  { itemId: FIRST_AID_KIT_ITEM_ID, amount: 1, label: "Botiquín" },
];

const TIME_CAPSULE_MESSAGES: readonly { readonly title: string; readonly message: string }[] = [
  {
    title: "Cápsula del Tiempo — Superviviente Aurora #07",
    message:
      "Si encuentras esto, no te rindas en las profundidades. Lleva siempre una batería de iones y un buen amigo acuático.",
  },
  {
    title: "Cápsula del Tiempo — Expedición 4546B",
    message:
      "Construye bases antes de bajar al Río Perdido y escucha el sonar: los leviatanes patrullan el abismo.",
  },
  {
    title: "Cápsula del Tiempo — Piloto de la Cápsula 12",
    message:
      "Dejo mi equipo de respaldo para quien siga mis pasos. ¡Nos vemos fuera de la órbita del planeta!",
  },
];

/**
 * Función pura unit-testeable — Botín de Caja de Suministros Alterra (2-3 suministros).
 */
export function rollSupplyCrateLoot(random: () => number = Math.random): readonly LootRewardItem[] {
  const count = random() < 0.45 ? 3 : 2;
  const picked: LootRewardItem[] = [];
  const usedIdx = new Set<number>();
  for (let i = 0; i < count; i++) {
    let idx = Math.floor(random() * SUPPLY_CRATE_POOL.length);
    if (idx < 0) idx = 0;
    if (idx >= SUPPLY_CRATE_POOL.length) idx = SUPPLY_CRATE_POOL.length - 1;
    while (usedIdx.has(idx)) {
      idx = (idx + 1) % SUPPLY_CRATE_POOL.length;
    }
    usedIdx.add(idx);
    picked.push(SUPPLY_CRATE_POOL[idx]!);
  }
  return picked;
}

/**
 * Función pura unit-testeable — Botín y mensaje de Cápsula del Tiempo (loot raro).
 */
export function rollTimeCapsuleReward(random: () => number = Math.random): {
  readonly title: string;
  readonly message: string;
  readonly items: readonly LootRewardItem[];
} {
  const msgIdx = Math.min(
    TIME_CAPSULE_MESSAGES.length - 1,
    Math.max(0, Math.floor(random() * TIME_CAPSULE_MESSAGES.length))
  );
  const chosenMsg = TIME_CAPSULE_MESSAGES[msgIdx]!;

  const items: LootRewardItem[] = [
    { itemId: ION_BATTERY_ITEM_ID, amount: 1, label: "Batería de Iones" },
    { itemId: "pelagos:large_filtered_water", amount: 1, label: "Agua Filtrada Grande" },
  ];

  const rareRoll = random();
  if (rareRoll < 0.35) {
    items.push({ itemId: "pelagos:egg_cuddlefish", amount: 1, label: "Huevo de Cuddlefish" });
  } else if (rareRoll < 0.7) {
    items.push({ itemId: THERMOBLADE_ITEM_ID, amount: 1, label: "Termocuchillo" });
  } else {
    items.push({ itemId: ION_CUBE_ITEM_ID, amount: 1, label: "Cubo de Iones" });
  }

  return {
    title: chosenMsg.title,
    message: chosenMsg.message,
    items,
  };
}

interface QueuedTrashEntry {
  readonly itemId: string;
  readonly amount: number;
  remainingSeconds: number;
}

interface LightStickRecord {
  readonly id: string;
  readonly dimensionId: string;
  readonly location: Vector3;
}

/**
 * Props 3D interactivos del mundo y base (Bloque 3.1):
 *  - `pelagos:supply_crate`: Caja de Suministros Alterra (se abre 1 vez -> agua, batería, bengalas, nutrientes).
 *  - `pelagos:time_capsule`: Cápsula del Tiempo rara (mensaje PDA de superviviente + loot raro).
 *  - `pelagos:light_stick`: Vara de Luz autónoma (luz 15 sin energía de base + fuente de luz en PelagosBridge).
 *  - `pelagos:desk`: Escritorio de base interior.
 *  - `pelagos:trash_can`: Papelera de base que destruye ítems depositados tras 5 s (recuperables antes).
 */
export class WorldPropsSystem {
  private readonly openedProps = new Set<string>();
  private readonly lightSticks = new Map<string, LightStickRecord>();
  private readonly trashQueues = new Map<string, QueuedTrashEntry[]>();
  private runHandle: number | undefined;
  private loaded = false;

  public registerComponents(startupEvent: StartupEvent): void {
    const supplyComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.openSupplyCrate(event.player, event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        if (!event.player) return;
        const id = this.blockKey(event.block.dimension.id, event.block.location);
        if (!this.openedProps.has(id)) {
          this.grantSupplyCrateLoot(event.player, id);
        }
      },
    };

    const capsuleComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        void this.openTimeCapsule(event.player, event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        if (!event.player) return;
        const id = this.blockKey(event.block.dimension.id, event.block.location);
        if (!this.openedProps.has(id)) {
          const reward = rollTimeCapsuleReward();
          this.openedProps.add(id);
          this.saveOpenedProps();
          this.giveItems(event.player, reward.items);
        }
      },
    };

    const lightStickComp: BlockCustomComponent = {
      onPlace: (event) => {
        this.registerLightStick(event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        this.unregisterLightStick(event.block.dimension.id, event.block.location);
      },
    };

    const deskComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        event.player.onScreenDisplay.setActionBar(
          "§7[Escritorio Alterra]§r Estación de trabajo de base — usa tu PDA para revisar planos y notas."
        );
      },
    };

    const trashComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const id = this.blockKey(event.block.dimension.id, event.block.location);
        void this.openTrashCanUi(event.player, id);
      },
      onPlayerBreak: (event) => {
        const id = this.blockKey(event.block.dimension.id, event.block.location);
        this.trashQueues.delete(id);
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(SUPPLY_CRATE_COMPONENT_ID, supplyComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(TIME_CAPSULE_COMPONENT_ID, capsuleComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(LIGHT_STICK_COMPONENT_ID, lightStickComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(DESK_COMPONENT_ID, deskComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(TRASH_CAN_COMPONENT_ID, trashComp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    // Registrar proveedor de Varas de Luz activas en PelagosBridge (0 energía de base)
    PelagosBridge.registerLightSourceProvider(() =>
      Array.from(this.lightSticks.values()).map((stick) => ({
        id: `light_stick:${stick.id}`,
        dimensionId: stick.dimensionId,
        location: stick.location,
        radius: 16,
      }))
    );

    this.runHandle = system.runInterval(() => {
      this.tickTrashCans(1);
    }, 20);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.saveOpenedProps();
    this.saveLightSticks();
  }

  private openSupplyCrate(player: Player, dimensionId: string, location: Vector3): void {
    const id = this.blockKey(dimensionId, location);
    if (this.openedProps.has(id)) {
      player.sendMessage("§7[Caja de Suministros]§r Esta caja Alterra ya fue saqueada.");
      return;
    }
    this.grantSupplyCrateLoot(player, id);
    try {
      const blk = player.dimension.getBlock(location);
      if (blk?.typeId === SUPPLY_CRATE_BLOCK_ID) {
        blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
      }
      player.playSound("random.chestopen", { volume: 0.7, pitch: 1.15 });
      player.dimension.spawnParticle("minecraft:basic_bubble_particle", {
        x: location.x + 0.5,
        y: location.y + 0.6,
        z: location.z + 0.5,
      });
    } catch {
      // Ignorar
    }
  }

  private grantSupplyCrateLoot(player: Player, propId: string): void {
    this.openedProps.add(propId);
    this.saveOpenedProps();
    const items = rollSupplyCrateLoot();
    this.giveItems(player, items);
    const summary = items.map((i) => `${i.amount}× ${i.label}`).join(", ");
    player.sendMessage(`§a[Caja de Suministros Alterra]§r Obtenido: §f${summary}§r.`);
  }

  private async openTimeCapsule(
    player: Player,
    dimensionId: string,
    location: Vector3
  ): Promise<void> {
    const id = this.blockKey(dimensionId, location);
    if (this.openedProps.has(id)) {
      player.sendMessage("§7[Cápsula del Tiempo]§r Esta cápsula ya fue abierta.");
      return;
    }

    const reward = rollTimeCapsuleReward();
    this.openedProps.add(id);
    this.saveOpenedProps();
    this.giveItems(player, reward.items);

    try {
      const blk = player.dimension.getBlock(location);
      if (blk?.typeId === TIME_CAPSULE_BLOCK_ID) {
        blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
      }
      player.playSound("random.levelup", { volume: 0.75, pitch: 1.2 });
      player.dimension.spawnParticle("minecraft:totem_particle", {
        x: location.x + 0.5,
        y: location.y + 0.8,
        z: location.z + 0.5,
      });
    } catch {
      // Ignorar
    }

    const lootSummary = reward.items.map((i) => `• ${i.amount}× ${i.label}`).join("\n");
    const form = new ActionFormData()
      .title(reward.title)
      .body(`§b"${reward.message}"\n\n§aObjetos recuperados:\n§f${lootSummary}`)
      .button("Cerrar");
    await form.show(player).catch(() => undefined);
  }

  private registerLightStick(dimensionId: string, location: Vector3): void {
    const pos = { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) };
    const id = `${dimensionId}:${pos.x},${pos.y},${pos.z}`;
    this.lightSticks.set(id, { id, dimensionId, location: pos });
    this.saveLightSticks();
  }

  private unregisterLightStick(dimensionId: string, location: Vector3): void {
    const id = this.blockKey(dimensionId, location);
    this.lightSticks.delete(id);
    this.saveLightSticks();
  }

  private async openTrashCanUi(player: Player, trashId: string): Promise<void> {
    const queue = this.trashQueues.get(trashId) ?? [];
    const eq = player.getComponent(EntityComponentTypes.Equippable);
    const held = eq?.getEquipment(EquipmentSlot.Mainhand);

    const pendingText =
      queue.length > 0
        ? queue
            .map(
              (q) =>
                `• ${q.amount}× ${q.itemId.replace("pelagos:", "").replace("minecraft:", "")} (§c${Math.ceil(q.remainingSeconds)} s§7)`
            )
            .join("\n")
        : "§8Vacía";

    const form = new ActionFormData()
      .title("Papelera de Base")
      .body(
        [
          "§7Los objetos depositados se destruyen automáticamente tras §e5 segundos§7.",
          `§fEn cola de eliminación:\n${pendingText}`,
        ].join("\n\n")
      );

    if (held) {
      form.button(
        `Descartar ${held.amount}× ${held.typeId.replace("pelagos:", "").replace("minecraft:", "")}`
      );
    } else {
      form.button("Sostén un objeto en la mano para descartar");
    }
    if (queue.length > 0) {
      form.button("Recuperar último objeto antes de borrar");
    }
    form.button("Cerrar");

    const resp = await form.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !player.isValid) return;

    if (resp.selection === 0) {
      if (!held) return;
      const curHeld = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (!curHeld) return;
      const list = this.trashQueues.get(trashId) ?? [];
      list.push({
        itemId: curHeld.typeId,
        amount: curHeld.amount,
        remainingSeconds: TRASH_CAN_DELETE_SECONDS,
      });
      this.trashQueues.set(trashId, list);
      eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
      try {
        player.playSound("random.pop", { volume: 0.55, pitch: 0.75 });
      } catch {
        // Ignorar
      }
      player.sendMessage(
        `§e[Papelera]§r ${curHeld.amount}× ${curHeld.typeId.replace("pelagos:", "").replace("minecraft:", "")} se eliminará en ${TRASH_CAN_DELETE_SECONDS} s.`
      );
      return;
    }

    if (resp.selection === 1 && queue.length > 0) {
      const recovered = queue.pop();
      if (!recovered) return;
      if (queue.length === 0) this.trashQueues.delete(trashId);
      this.giveItems(player, [
        { itemId: recovered.itemId, amount: recovered.amount, label: recovered.itemId },
      ]);
      player.sendMessage("§a[Papelera]§r Objeto recuperado antes de su eliminación.");
    }
  }

  private tickTrashCans(dtSeconds: number): void {
    for (const [id, queue] of this.trashQueues.entries()) {
      for (let i = queue.length - 1; i >= 0; i--) {
        const entry = queue[i]!;
        entry.remainingSeconds -= dtSeconds;
        if (entry.remainingSeconds <= 0) {
          queue.splice(i, 1);
          const parts = id.split(":");
          const dimId = `${parts[0]}:${parts[1]}`;
          const coords = parts[2]?.split(",").map(Number);
          if (coords && coords.length === 3) {
            try {
              world
                .getDimension(dimId)
                .playSound("random.fizz", { x: coords[0]! + 0.5, y: coords[1]! + 0.5, z: coords[2]! + 0.5 }, { volume: 0.4, pitch: 1.4 });
            } catch {
              // Ignorar
            }
          }
        }
      }
      if (queue.length === 0) {
        this.trashQueues.delete(id);
      }
    }
  }

  private giveItems(player: Player, items: readonly LootRewardItem[]): void {
    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    for (const entry of items) {
      try {
        const stack = new ItemStack(entry.itemId, entry.amount);
        const left = inv ? inv.addItem(stack) : stack;
        if (left) player.dimension.spawnItem(left, player.location);
      } catch {
        // Ignorar
      }
    }
  }

  private blockKey(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadAll(): void {
    const rawOpened = loadShardedWorldString(OPENED_PROPS_SHARD_PREFIX);
    if (rawOpened) {
      for (const id of rawOpened.split("|")) {
        if (id) this.openedProps.add(id);
      }
    }

    const rawSticks = loadShardedWorldString(LIGHT_STICKS_SHARD_PREFIX);
    if (rawSticks) {
      try {
        const list = JSON.parse(rawSticks) as LightStickRecord[];
        if (Array.isArray(list)) {
          for (const s of list) if (s?.id) this.lightSticks.set(s.id, s);
        }
      } catch {
        // Ignorar
      }
    }
  }

  private saveOpenedProps(): void {
    const arr = Array.from(this.openedProps);
    if (arr.length > 1000) arr.splice(0, arr.length - 1000);
    saveShardedWorldString(OPENED_PROPS_SHARD_PREFIX, arr.join("|"));
  }

  private saveLightSticks(): void {
    saveShardedWorldString(
      LIGHT_STICKS_SHARD_PREFIX,
      JSON.stringify(Array.from(this.lightSticks.values()))
    );
  }
}
