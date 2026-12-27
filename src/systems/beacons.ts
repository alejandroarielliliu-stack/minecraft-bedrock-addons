import {
  type BlockCustomComponent,
  EntityComponentTypes,
  EquipmentSlot,
  type ItemCustomComponent,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  world,
} from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import { BEACON_ITEM_ID } from "../config/gear.js";
import {
  REFERENCE_POI_BY_ID,
  scaleReferenceCoord,
  type PoiCategory,
} from "../config/radioCatalog.js";
import { getDepthScale } from "../config/zones.js";
import { distance3D } from "../core/mathUtils.js";
import { isSurvivalLikeGameMode, isWaterLikeBlock, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";

export const BEACON_ITEM_COMPONENT_ID = "pelagos:beacon_behavior";
export const BEACON_NODE_BLOCK_ID = "pelagos:beacon_node";
export const BEACON_NODE_COMPONENT_ID = "pelagos:beacon_node_behavior";

const BEACONS_SHARD_PREFIX = "pelagos:beacons_v1";
const ORIGIN_PROP = "pelagos:map_origin_v1";

export const BEACON_COLORS = [
  { name: "Cian", code: "§b" },
  { name: "Amarillo", code: "§e" },
  { name: "Verde", code: "§a" },
  { name: "Rojo", code: "§c" },
  { name: "Magenta", code: "§d" },
  { name: "Azul", code: "§9" },
  { name: "Naranja", code: "§6" },
  { name: "Blanco", code: "§f" },
] as const;

export interface BeaconSignalRecord {
  readonly id: string;
  readonly kind: "player_beacon" | PoiCategory;
  name: string;
  color: string;
  visible: boolean;
  readonly dimensionId: string;
  location: Vector3;
  readonly poiId?: string;
}

export interface SignalWithDistance {
  readonly signal: BeaconSignalRecord;
  readonly distanceMeters: number;
}

/**
 * Calcula rumbo cardinal y grados (0..359) a partir del vector de mirada horizontal.
 */
export function getCompassHeading(viewDir: Vector3): { cardinal: string; degrees: number } {
  // En Minecraft: +Z es Sur (180°), -Z es Norte (0°), +X es Este (90°), -X es Oeste (270°)
  const rad = Math.atan2(viewDir.x, -viewDir.z);
  const deg = ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360;
  const dirs = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"] as const;
  const idx = Math.round(deg / 45) % 8;
  return { cardinal: dirs[idx]!, degrees: deg };
}

/**
 * Sistema de Balizas (`pelagos:beacon`) y Pings de Radio/POI (Bloque 3 §1.2 y §1.3).
 * Guarda nombre editable, color, visibilidad y coordenadas escalables en almacenamiento particionado.
 */
export class BeaconSystem {
  private readonly signals = new Map<string, BeaconSignalRecord>();
  private mapOrigin: Vector3 = { x: 0, y: 0, z: 0 };
  private horizontalScale = 1.0;
  private loaded = false;

  public registerComponents(startupEvent: StartupEvent): void {
    const itemComp: ItemCustomComponent = {
      onUse: (event) => {
        this.deployBeacon(event.source);
      },
    };

    const blockComp: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) return;
        const id = this.beaconBlockId(event.block.dimension.id, event.block.location);
        const rec = this.signals.get(id);
        if (!rec) return;
        if (event.player.isSneaking) {
          this.pickupBeacon(event.player, rec);
        } else {
          void this.openEditSignalUi(event.player, rec.id);
        }
      },
      onPlayerBreak: (event) => {
        const id = this.beaconBlockId(event.block.dimension.id, event.block.location);
        this.signals.delete(id);
        this.saveAll();
      },
    };

    startupEvent.itemComponentRegistry.registerCustomComponent(BEACON_ITEM_COMPONENT_ID, itemComp);
    startupEvent.blockComponentRegistry.registerCustomComponent(BEACON_NODE_COMPONENT_ID, blockComp);
  }

  public init(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.loadAll();
  }

  public setMapReferenceOrigin(origin: Vector3, horizontalScale = 1.0): void {
    this.mapOrigin = { x: Math.floor(origin.x), y: 0, z: Math.floor(origin.z) };
    this.horizontalScale = Math.max(0.1, Math.min(2.0, horizontalScale));
    try {
      world.setDynamicProperty(
        ORIGIN_PROP,
        JSON.stringify({ origin: this.mapOrigin, scale: this.horizontalScale })
      );
    } catch {
      // Ignorar
    }

    // Recalcular coordenadas escaladas de todos los POI de referencia desbloqueados
    const depthScale = getDepthScale();
    for (const sig of this.signals.values()) {
      if (!sig.poiId) continue;
      const poi = REFERENCE_POI_BY_ID.get(sig.poiId);
      if (poi) {
        sig.location = scaleReferenceCoord(poi.refCoord, this.mapOrigin, this.horizontalScale, depthScale);
      }
    }
    this.saveAll();
  }

  /** Desbloquea y activa un POI de referencia (Cápsula Salvavidas, Base Degasi, PCF o Aurora). */
  public unlockPoi(poiId: string): BeaconSignalRecord | undefined {
    const poi = REFERENCE_POI_BY_ID.get(poiId);
    if (!poi) return undefined;

    const signalId = `poi:${poi.id}`;
    const existing = this.signals.get(signalId);
    if (existing) {
      existing.visible = true;
      this.saveAll();
      return existing;
    }

    const location = scaleReferenceCoord(
      poi.refCoord,
      this.mapOrigin,
      this.horizontalScale,
      getDepthScale()
    );
    const rec: BeaconSignalRecord = {
      id: signalId,
      kind: poi.category,
      name: poi.name,
      color: poi.defaultColor,
      visible: true,
      dimensionId: "minecraft:overworld",
      location,
      poiId: poi.id,
    };
    this.signals.set(signalId, rec);
    this.saveAll();
    return rec;
  }

  public registerCustomPing(
    id: string,
    name: string,
    dimensionId: string,
    location: Vector3,
    color = "§b",
    kind: BeaconSignalRecord["kind"] = "lifepod"
  ): BeaconSignalRecord {
    const rec: BeaconSignalRecord = {
      id,
      kind,
      name,
      color,
      visible: true,
      dimensionId,
      location: { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) },
    };
    this.signals.set(id, rec);
    this.saveAll();
    return rec;
  }

  public getAllSignals(): readonly BeaconSignalRecord[] {
    return Array.from(this.signals.values());
  }

  public getSignalsWithDistance(player: Player, onlyVisible = false): SignalWithDistance[] {
    const list: SignalWithDistance[] = [];
    for (const sig of this.signals.values()) {
      if (sig.dimensionId !== player.dimension.id) continue;
      if (onlyVisible && !sig.visible) continue;
      list.push({
        signal: sig,
        distanceMeters: Math.round(distance3D(player.location, sig.location)),
      });
    }
    list.sort((a, b) => a.distanceMeters - b.distanceMeters);
    return list;
  }

  public updateSignal(
    signalId: string,
    patch: Partial<Pick<BeaconSignalRecord, "name" | "color" | "visible">>
  ): boolean {
    const sig = this.signals.get(signalId);
    if (!sig) return false;
    if (patch.name !== undefined && patch.name.trim().length > 0) {
      sig.name = patch.name.trim().slice(0, 32);
    }
    if (patch.color !== undefined) {
      sig.color = patch.color;
    }
    if (patch.visible !== undefined) {
      sig.visible = patch.visible;
    }
    this.saveAll();
    return true;
  }

  public async openEditSignalUi(player: Player, signalId: string): Promise<void> {
    const sig = this.signals.get(signalId);
    if (!sig) return;

    const currentColorIdx = Math.max(
      0,
      BEACON_COLORS.findIndex((c) => c.code === sig.color)
    );

    const modal = new ModalFormData()
      .title("Configurar Baliza / Ping")
      .textField("Nombre de la señal", "Ej. Base Kelp", { defaultValue: sig.name })
      .dropdown(
        "Color del marcador",
        BEACON_COLORS.map((c) => c.name),
        { defaultValueIndex: currentColorIdx }
      )
      .toggle("Visible en HUD / PDA", { defaultValue: sig.visible });

    const resp = await modal.show(player).catch(() => undefined);
    if (!resp || resp.canceled || !resp.formValues) return;

    const nextName = String(resp.formValues[0] ?? sig.name);
    const colorIdx = Number(resp.formValues[1] ?? currentColorIdx);
    const nextVisible = Boolean(resp.formValues[2]);
    const color = BEACON_COLORS[colorIdx]?.code ?? sig.color;

    this.updateSignal(signalId, {
      name: nextName,
      color,
      visible: nextVisible,
    });

    player.sendMessage(
      `§3[BALIZA]§r ${color}${sig.name}§r actualizada (${nextVisible ? "§aVisible" : "§8Oculta"}§r).`
    );
  }

  /**
   * Texto compacto para añadir al HUD (Brújula y/o baliza visible más cercana).
   */
  public getHudBeaconSnippet(player: Player, hasCompass: boolean): string {
    const parts: string[] = [];
    if (hasCompass) {
      const h = getCompassHeading(player.getViewDirection());
      parts.push(`§e${h.cardinal} ${h.degrees}°`);
    }
    const visible = this.getSignalsWithDistance(player, true);
    const nearest = visible[0];
    if (nearest) {
      const shortName =
        nearest.signal.name.length > 14
          ? `${nearest.signal.name.slice(0, 13)}…`
          : nearest.signal.name;
      parts.push(`${nearest.signal.color}⌖ ${shortName} ${nearest.distanceMeters}m`);
    }
    return parts.length > 0 ? ` §7| ${parts.join(" §7· ")}` : "";
  }

  private deployBeacon(player: Player): void {
    const view = player.getViewDirection();
    const head = player.getHeadLocation();
    const target: Vector3 = {
      x: Math.floor(head.x + view.x * 2.1),
      y: Math.floor(head.y + view.y * 1.5),
      z: Math.floor(head.z + view.z * 2.1),
    };

    const block = tryGetBlock(player.dimension, target);
    const isWater = isWaterLikeBlock(block);
    if (!block || (!isWater && block.typeId !== "minecraft:air")) {
      player.sendMessage("§e[BALIZA]§r Apunta a agua despejada o espacio libre para desplegar la baliza.");
      return;
    }

    try {
      block.setType(BEACON_NODE_BLOCK_ID);
      if (isWater) block.setWaterlogged(true);
    } catch {
      return;
    }

    if (isSurvivalLikeGameMode(player)) {
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId === BEACON_ITEM_ID) {
        if (held.amount <= 1) eq!.setEquipment(EquipmentSlot.Mainhand, undefined);
        else {
          held.amount -= 1;
          eq!.setEquipment(EquipmentSlot.Mainhand, held);
        }
      }
    }

    const id = this.beaconBlockId(player.dimension.id, target);
    const count =
      Array.from(this.signals.values()).filter((s) => s.kind === "player_beacon").length + 1;
    const rec: BeaconSignalRecord = {
      id,
      kind: "player_beacon",
      name: `Baliza #${count}`,
      color: "§b",
      visible: true,
      dimensionId: player.dimension.id,
      location: target,
    };
    this.signals.set(id, rec);
    this.saveAll();

    try {
      player.playSound("note.chime", { volume: 0.65, pitch: 1.35 });
    } catch {
      // Ignorar
    }
    player.sendMessage(
      `§b[BALIZA]§r ${rec.name} desplegada en X=${target.x}, Y=${target.y}, Z=${target.z}. Tócala para renombrarla (agachado para recogerla).`
    );
  }

  private pickupBeacon(player: Player, rec: BeaconSignalRecord): void {
    const dim = world.getDimension(rec.dimensionId);
    const blk = tryGetBlock(dim, rec.location);
    if (blk && blk.typeId === BEACON_NODE_BLOCK_ID) {
      try {
        blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
      } catch {
        // Ignorar
      }
    }
    this.signals.delete(rec.id);
    this.saveAll();

    const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
    const stack = new ItemStack(BEACON_ITEM_ID, 1);
    const left = inv ? inv.addItem(stack) : stack;
    if (left) player.dimension.spawnItem(left, player.location);
    player.sendMessage(`§b[BALIZA]§r ${rec.name} recogida.`);
  }

  private beaconBlockId(dimensionId: string, loc: Vector3): string {
    return `beacon:${dimensionId}:${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
  }

  private loadAll(): void {
    try {
      const originRaw = world.getDynamicProperty(ORIGIN_PROP);
      if (typeof originRaw === "string") {
        const parsed = JSON.parse(originRaw) as { origin?: Vector3; scale?: number };
        if (parsed.origin) this.mapOrigin = parsed.origin;
        if (typeof parsed.scale === "number") this.horizontalScale = parsed.scale;
      }
    } catch {
      // Ignorar
    }

    const raw = loadShardedWorldString(BEACONS_SHARD_PREFIX);
    if (raw.length === 0) return;
    try {
      const list = JSON.parse(raw) as BeaconSignalRecord[];
      if (Array.isArray(list)) {
        for (const s of list) {
          if (s?.id && s.location) this.signals.set(s.id, s);
        }
      }
    } catch {
      // Ignorar
    }
  }

  private saveAll(): void {
    saveShardedWorldString(BEACONS_SHARD_PREFIX, JSON.stringify(Array.from(this.signals.values())));
  }
}
