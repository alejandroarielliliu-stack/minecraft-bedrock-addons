import {
  type Block,
  type BlockCustomComponent,
  type Dimension,
  EntityComponentTypes,
  EquipmentSlot,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
} from "@minecraft/server";
import { BLUEPRINTS } from "../config/blueprints.js";
import {
  BLUE_TABLET_ITEM_ID,
  ENZYME_42_ITEM_ID,
  HATCHING_ENZYMES_ITEM_ID,
  ORANGE_TABLET_ITEM_ID,
  PURPLE_TABLET_ITEM_ID,
  TITANIUM_ITEM_ID,
} from "../config/resources.js";
import { isSurvivalLikeGameMode, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";
import type { GameModeManager } from "./gameModes.js";
import type { ScannerSystem } from "./scanner.js";

// ── Block & Component IDs (Bloque 4 §3 y §4) ──────────────────────────────────
export const DATA_BOX_BLOCK_ID = "pelagos:data_box";
export const DATA_BOX_COMPONENT_ID = "pelagos:data_box_behavior";
export const BLUEPRINT_FRAGMENT_BLOCK_ID = "pelagos:blueprint_fragment";

export const TABLET_PEDESTAL_PURPLE_BLOCK_ID = "pelagos:tablet_pedestal_purple";
export const TABLET_PEDESTAL_ORANGE_BLOCK_ID = "pelagos:tablet_pedestal_orange";
export const TABLET_PEDESTAL_BLUE_BLOCK_ID = "pelagos:tablet_pedestal_blue";
export const TABLET_PEDESTAL_COMPONENT_ID = "pelagos:tablet_pedestal_behavior";
export const FORCE_FIELD_BLOCK_ID = "pelagos:force_field";

export const PCF_INCUBATOR_BLOCK_ID = "pelagos:pcf_incubator";
export const PCF_INCUBATOR_COMPONENT_ID = "pelagos:pcf_incubator_behavior";

const DATA_BOXES_SHARD_PREFIX = "pelagos:data_boxes_v1";
const FRAGMENT_TAGS_SHARD_PREFIX = "pelagos:fragment_tags_v1";
const PEDESTALS_SHARD_PREFIX = "pelagos:pedestals_v1";
const INCUBATORS_SHARD_PREFIX = "pelagos:pcf_incubators_v1";

export type TabletColor = "purple" | "orange" | "blue";

interface DataBoxRecord {
  readonly id: string;
  readonly blueprintId: string;
  opened: boolean;
}

interface PedestalRecord {
  readonly id: string;
  readonly requiredColor: TabletColor;
  unlocked: boolean;
}

interface IncubatorRecord {
  readonly id: string;
  hatched: boolean;
}

export function requiredTabletItemForColor(color: TabletColor): string {
  switch (color) {
    case "purple":
      return PURPLE_TABLET_ITEM_ID;
    case "orange":
      return ORANGE_TABLET_ITEM_ID;
    case "blue":
      return BLUE_TABLET_ITEM_ID;
  }
}

export function pedestalBlockToTabletColor(blockTypeId: string): TabletColor {
  if (blockTypeId === TABLET_PEDESTAL_ORANGE_BLOCK_ID) return "orange";
  if (blockTypeId === TABLET_PEDESTAL_BLUE_BLOCK_ID) return "blue";
  return "purple";
}

/**
 * Reglas puras de validación para Pedestal de Tablilla y Caja de Datos (usables en unit tests).
 */
export function evaluatePedestalUnlock(
  requiredColor: TabletColor,
  heldItemId: string | undefined,
  alreadyUnlocked: boolean
): { ok: boolean; consumeItem: boolean; reason: string } {
  if (alreadyUnlocked) {
    return { ok: false, consumeItem: false, reason: "already_unlocked" };
  }
  const expected = requiredTabletItemForColor(requiredColor);
  if (heldItemId !== expected) {
    return { ok: false, consumeItem: false, reason: `requires_${expected}` };
  }
  return { ok: true, consumeItem: true, reason: "unlocked" };
}

/**
 * Progresión del Mundo y Tecnología Alienígena (Bloque 4 §3 y §4):
 *  - Cajas de Datos (`pelagos:data_box`): desbloqueo instantáneo del plano completo (duplicado -> +2 Titanio).
 *  - Fragmentos genéricos (`pelagos:blueprint_fragment`): etiqueta de plano persistente integrada en `ScannerSystem`.
 *  - Pedestales de Tablillas (Púrpura / Naranja / Azul) + Barreras de Fuerza (`pelagos:force_field`).
 *  - Incubadora PCF (`pelagos:pcf_incubator`): usa `pelagos:hatching_enzymes` para generar `pelagos:enzyme_42`
 *    que cura Kharaa y permite desactivar la QEP sin comandos.
 */
export class ProgressionSystem {
  private readonly dataBoxes = new Map<string, DataBoxRecord>();
  private readonly fragmentTags = new Map<string, string>(); // blockKey -> blueprintId
  private readonly pedestals = new Map<string, PedestalRecord>();
  private readonly incubators = new Map<string, IncubatorRecord>();
  private loaded = false;

  constructor(
    private readonly scanner: ScannerSystem,
    private readonly gameModes: GameModeManager
  ) {}

  public registerComponents(startupEvent: StartupEvent): void {
    const dataBoxComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handleDataBoxInteract(event.player, event.block.dimension.id, event.block.location);
      },
      onPlayerBreak: (event) => {
        this.dataBoxes.delete(this.key(event.block.dimension.id, event.block.location));
        this.saveAll();
      },
    };

    const pedestalComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handlePedestalInteract(
          event.player,
          event.block.dimension,
          event.block.location,
          event.block.typeId
        );
      },
    };

    const incubatorComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        this.handleIncubatorInteract(event.player, event.block.dimension, event.block.location);
      },
    };

    startupEvent.blockComponentRegistry.registerCustomComponent(DATA_BOX_COMPONENT_ID, dataBoxComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(
      TABLET_PEDESTAL_COMPONENT_ID,
      pedestalComp
    );
    startupEvent.blockComponentRegistry.registerCustomComponent(
      PCF_INCUBATOR_COMPONENT_ID,
      incubatorComp
    );
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();

    // Conectar resolutor dinámico de `pelagos:blueprint_fragment` al ScannerSystem
    this.scanner.setDynamicFragmentResolver((dimensionId, location) => {
      const k = this.key(dimensionId, location);
      const saved = this.fragmentTags.get(k);
      if (saved) return saved;
      // Determinista por coordenadas si se colocó manualmente en creativo
      const hash = Math.abs(Math.floor(location.x) * 31 + Math.floor(location.z) * 17);
      return BLUEPRINTS[hash % BLUEPRINTS.length]!.id;
    });
  }

  public assignDataBoxBlueprint(dimensionId: string, loc: Vector3, blueprintId: string): void {
    const id = this.key(dimensionId, loc);
    this.dataBoxes.set(id, { id, blueprintId, opened: false });
    this.saveAll();
  }

  public assignFragmentBlueprint(dimensionId: string, loc: Vector3, blueprintId: string): void {
    const id = this.key(dimensionId, loc);
    this.fragmentTags.set(id, blueprintId);
    this.saveAll();
  }

  private handleDataBoxInteract(player: Player, dimensionId: string, loc: Vector3): void {
    const id = this.key(dimensionId, loc);
    let rec = this.dataBoxes.get(id);
    if (!rec) {
      const hash = Math.abs(Math.floor(loc.x) * 19 + Math.floor(loc.z) * 23);
      const bp = BLUEPRINTS[hash % BLUEPRINTS.length]!;
      rec = { id, blueprintId: bp.id, opened: false };
      this.dataBoxes.set(id, rec);
    }

    if (rec.opened) {
      player.sendMessage("§7[CAJA DE DATOS]§r Esta Caja de Datos ya fue descargada.");
      return;
    }

    rec.opened = true;
    this.saveAll();

    const result = this.scanner.unlockBlueprintFull(player, rec.blueprintId);
    if (result.wasDuplicate) {
      const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
      const stack = new ItemStack(TITANIUM_ITEM_ID, 2);
      const left = inv ? inv.addItem(stack) : stack;
      if (left) player.dimension.spawnItem(left, player.location);
      player.sendMessage(
        `§b[CAJA DE DATOS]§r Plano ya conocido (§f${result.displayName}§b) — sintetizados §f+2 Titanio§b.`
      );
    } else {
      player.sendMessage(
        `§a§l[CAJA DE DATOS]§r ¡Plano completo desbloqueado: §b${result.displayName}§a!`
      );
    }

    try {
      player.playSound("random.levelup", { volume: 0.65, pitch: 1.3 });
    } catch {
      // Ignorar
    }
  }

  // Abrir solo el panel más cercano. Dos puertas separadas no comparten llave.
  private findNearestBarrier(dimension: Dimension, loc: Vector3): Block[] {
    const cx = Math.floor(loc.x), cy = Math.floor(loc.y), cz = Math.floor(loc.z);
    let nearest: Block | undefined;
    let best = Infinity;
    for (let radius = 1; radius <= 10 && (radius - 1) ** 2 < best; radius++) {
      for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
        const h = Math.min(6, radius);
        for (let dy = -h; dy <= h; dy++) {
          const d = dx*dx + dy*dy + dz*dz;
          if (d >= best || Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== radius) continue;
          const cell = tryGetBlock(dimension, { x: cx + dx, y: cy + dy, z: cz + dz });
          if (cell?.typeId === FORCE_FIELD_BLOCK_ID) {
            nearest = cell;
            best = d;
          }
        }
      }
    }
    if (!nearest) return [];
    const pending = [nearest];
    const seen = new Set([this.key(dimension.id, nearest.location)]);
    for (let i = 0; i < pending.length; i++) {
      const c = pending[i]!;
      for (const [dx,dy,dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]] as const) {
        const pos = {x: c.x + dx, y: c.y + dy, z: c.z + dz};
        const k = this.key(dimension.id, pos);
        if (seen.has(k)) continue;
        seen.add(k);
        const n = tryGetBlock(dimension, pos);
        if (n?.typeId !== FORCE_FIELD_BLOCK_ID) continue;
        if (Math.abs(pos.x-cx)>10 || Math.abs(pos.y-cy)>6 || Math.abs(pos.z-cz)>10) return [];
        pending.push(n);
      }
    }
    return pending;
  }

  private handlePedestalInteract(
    player: Player,
    dimension: Dimension,
    loc: Vector3,
    blockTypeId: string
  ): void {
    const id = this.key(dimension.id, loc);
    const requiredColor = pedestalBlockToTabletColor(blockTypeId);
    let rec = this.pedestals.get(id);
    if (!rec) {
      rec = { id, requiredColor, unlocked: false };
      this.pedestals.set(id, rec);
    }

    const eq = player.getComponent(EntityComponentTypes.Equippable);
    const held = eq?.getEquipment(EquipmentSlot.Mainhand);
    const check = evaluatePedestalUnlock(rec.requiredColor, held?.typeId, rec.unlocked);

    if (!check.ok) {
      if (check.reason === "already_unlocked") {
        player.sendMessage("§a[PEDESTAL]§r Barrera de fuerza ya desactivada permanentemente.");
      } else {
        const label =
          rec.requiredColor === "purple"
            ? "§5Tablilla Púrpura"
            : rec.requiredColor === "orange"
              ? "§6Tablilla Naranja"
              : "§bTablilla Azul";
        player.sendMessage(`§e[PEDESTAL]§r Requiere insertar ${label}§e en tu mano principal.`);
      }
      return;
    }

    const panel = this.findNearestBarrier(dimension, loc);
    if (panel.length === 0) {
      player.sendMessage("§e[PEDESTAL]§r No se encontró un campo de fuerza conectado. Conservas la tablilla.");
      return;
    }
    let cleared = 0;
    for (const cell of panel) {
      try {
        cell.setType(cell.isWaterlogged ? "minecraft:water" : "minecraft:air");
        cleared++;
      } catch {
        player.sendMessage("§e[PEDESTAL]§r No se pudo abrir el campo completo. Conservas la tablilla.");
        return;
      }
    }

    if (check.consumeItem && isSurvivalLikeGameMode(player) && !this.gameModes.isCreative(player) && held) {
      if (held.amount <= 1) eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
      else {
        held.amount -= 1;
        eq!.setEquipment(EquipmentSlot.Mainhand, held);
      }
    }

    rec.unlocked = true;
    this.saveAll();

    try {
      player.playSound("beacon.activate", { volume: 0.85, pitch: 1.2 });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      `§a[PEDESTAL]§r Tablilla aceptada — barrera de fuerza desactivada (${cleared} bloque(s) despejados).`
    );
  }

  private handleIncubatorInteract(player: Player, dimension: Dimension, loc: Vector3): void {
    const id = this.key(dimension.id, loc);
    let rec = this.incubators.get(id);
    if (!rec) {
      rec = { id, hatched: false };
      this.incubators.set(id, rec);
    }

    const giveEnzyme = () => {
      const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
      const stack = new ItemStack(ENZYME_42_ITEM_ID, 1);
      const left = inv ? inv.addItem(stack) : stack;
      if (left) dimension.spawnItem(left, player.location);
    };

    if (rec.hatched) {
      giveEnzyme();
      player.sendMessage("§a[INCUBADORA PCF]§r Recogiste una dosis concentrada de §eEnzima 42§a.");
      return;
    }

    const eq = player.getComponent(EntityComponentTypes.Equippable);
    const held = eq?.getEquipment(EquipmentSlot.Mainhand);
    if (held?.typeId !== HATCHING_ENZYMES_ITEM_ID && !this.gameModes.isCreative(player)) {
      player.sendMessage(
        "§e[INCUBADORA PCF]§r Inserta §bEnzimas de Eclosión§e (`pelagos:hatching_enzymes`) fabricadas con: Corona Marina + Hierba Fantasma + Tallo Ojo + Muestra Fúngica + Muestra de Bulbo."
      );
      return;
    }

    if (held?.typeId === HATCHING_ENZYMES_ITEM_ID && isSurvivalLikeGameMode(player) && !this.gameModes.isCreative(player)) {
      if (held.amount <= 1) eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
      else {
        held.amount -= 1;
        eq!.setEquipment(EquipmentSlot.Mainhand, held);
      }
    }

    rec.hatched = true;
    this.saveAll();
    giveEnzyme();

    try {
      dimension.spawnParticle("minecraft:totem_particle", {
        x: loc.x + 0.5,
        y: loc.y + 1.5,
        z: loc.z + 0.5,
      });
      player.playSound("random.levelup", { volume: 0.9, pitch: 1.0 });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      "§a§l[INCUBADORA PCF]§r ¡Eclosión completada! Se ha liberado §eEnzima 42§a — úsala para curar la infección Kharaa y desactivar la QEP."
    );
  }

  private key(dimensionId: string, loc: Vector3): string {
    return `${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadAll(): void {
    const loadArr = <T>(prefix: string): T[] => {
      const raw = loadShardedWorldString(prefix);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? (parsed as T[]) : [];
      } catch {
        return [];
      }
    };
    for (const b of loadArr<DataBoxRecord>(DATA_BOXES_SHARD_PREFIX)) if (b?.id) this.dataBoxes.set(b.id, b);
    for (const p of loadArr<PedestalRecord>(PEDESTALS_SHARD_PREFIX)) if (p?.id) this.pedestals.set(p.id, p);
    for (const i of loadArr<IncubatorRecord>(INCUBATORS_SHARD_PREFIX)) if (i?.id) this.incubators.set(i.id, i);

    const fragRaw = loadShardedWorldString(FRAGMENT_TAGS_SHARD_PREFIX);
    if (fragRaw) {
      try {
        const obj = JSON.parse(fragRaw) as Record<string, string>;
        for (const [k, v] of Object.entries(obj)) this.fragmentTags.set(k, v);
      } catch {
        // Ignorar
      }
    }
  }

  private saveAll(): void {
    saveShardedWorldString(DATA_BOXES_SHARD_PREFIX, JSON.stringify(Array.from(this.dataBoxes.values())));
    saveShardedWorldString(PEDESTALS_SHARD_PREFIX, JSON.stringify(Array.from(this.pedestals.values())));
    saveShardedWorldString(INCUBATORS_SHARD_PREFIX, JSON.stringify(Array.from(this.incubators.values())));
    saveShardedWorldString(
      FRAGMENT_TAGS_SHARD_PREFIX,
      JSON.stringify(Object.fromEntries(this.fragmentTags.entries()))
    );
  }
}
