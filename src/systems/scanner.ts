import {
  EntityComponentTypes,
  EquipmentSlot,
  ItemComponentTypes,
  type ItemCustomComponent,
  ItemStack,
  type Player,
  type StartupEvent,
  type Vector3,
  system,
  world,
} from "@minecraft/server";
import { BLUEPRINTS, BLUEPRINT_BY_ID, BLUEPRINT_BY_SCAN_TARGET } from "../config/blueprints.js";
import { SCANNER_ITEM_ID } from "../config/gear.js";
import { TITANIUM_ITEM_ID } from "../config/resources.js";
import { distance3D } from "../core/mathUtils.js";
import { isSurvivalLikeGameMode, tryGetBlock } from "../core/playerContext.js";
import type { GameModeManager } from "./gameModes.js";
import type { KharaaSystem } from "./kharaa.js";

export const SCANNER_COMPONENT_ID = "pelagos:scanner_behavior";

const BLUEPRINTS_PLAYER_PROP = "pelagos:blueprints_v1";
const SCAN_DURATION_SECONDS = 4.5; // Parte 2 §2.2: escaneo 4-5 s
const SCAN_ENERGY_PER_SECOND = 0.2; // 0.2 E/s
const SCAN_ENERGY_PROP = "pelagos:scanner_ticks_v1";
const TICKS_PER_ENERGY = 20 / SCAN_ENERGY_PER_SECOND;
const SCAN_TICK_INTERVAL = 5; // 0.25 s
const SCAN_MAX_DISTANCE = 6;
const DUPLICATE_TITANIUM_REWARD = 2;

interface ActiveScanSession {
  readonly targetKey: string;
  readonly targetTypeId: string;
  readonly blueprintId: string;
  readonly dimensionId: string;
  readonly location: Vector3;
  readonly isFragmentBlock: boolean;
  elapsedSeconds: number;
}

/**
 * Sistema de Escáner y Planos (Parte 2 §2.2):
 *  - Consumo: 0.2 E/s (durabilidad/batería interna, recargable con Aletas de Carga).
 *  - Escaneo progresivo de 4.5 s con barra de progreso y partículas.
 *  - Progreso N/M por plano persistido por jugador.
 *  - Escanear un duplicado de plano ya desbloqueado entrega +2 Titanio (`pelagos:titanium`).
 *  - Agachado + usar realiza un auto-escaneo mostrando el estado de Infección Kharaa.
 */
export class ScannerSystem {
  private readonly activeScans = new Map<string, ActiveScanSession>();
  private readonly progressCache = new Map<string, Record<string, number>>();
  private dynamicFragmentResolver: ((dimensionId: string, location: Vector3) => string | undefined) | undefined;
  private runHandle: number | undefined;

  constructor(
    private readonly gameModes: GameModeManager,
    private readonly kharaa?: KharaaSystem
  ) {}

  public setDynamicFragmentResolver(
    resolver: (dimensionId: string, location: Vector3) => string | undefined
  ): void {
    this.dynamicFragmentResolver = resolver;
  }

  /**
   * Desbloquea el plano completo al instante (usado por Cajas de Datos `pelagos:data_box`).
   */
  public unlockBlueprintFull(
    player: Player,
    blueprintId: string
  ): { wasDuplicate: boolean; displayName: string } {
    const bp = BLUEPRINT_BY_ID.get(blueprintId) ?? BLUEPRINTS[0]!;
    const progress = this.getPlayerProgress(player);
    const current = progress[bp.id] ?? 0;
    const wasDuplicate = current >= bp.requiredFragments;
    if (!wasDuplicate) {
      progress[bp.id] = bp.requiredFragments;
      this.savePlayerProgress(player, progress);
    }
    return { wasDuplicate, displayName: bp.displayName };
  }

  public registerComponents(startupEvent: StartupEvent): void {
    const comp: ItemCustomComponent = {
      onUse: (event) => {
        this.handleScannerUse(event.source);
      },
    };
    startupEvent.itemComponentRegistry.registerCustomComponent(SCANNER_COMPONENT_ID, comp);
  }

  public init(): void {
    if (this.runHandle !== undefined) return;
    this.runHandle = system.runInterval(() => {
      this.tick();
    }, SCAN_TICK_INTERVAL);
  }

  public dispose(): void {
    if (this.runHandle !== undefined) {
      system.clearRun(this.runHandle);
      this.runHandle = undefined;
    }
    this.activeScans.clear();
  }

  public removePlayerById(playerId: string): void {
    this.activeScans.delete(playerId);
    this.progressCache.delete(playerId);
  }

  public isBlueprintUnlocked(player: Player, blueprintId: string): boolean {
    if (this.gameModes.hasInfinitePowerAndBlueprints(player)) {
      return true;
    }
    const cfg = BLUEPRINT_BY_ID.get(blueprintId);
    if (!cfg) return false;
    const progress = this.getPlayerProgress(player);
    return (progress[blueprintId] ?? 0) >= cfg.requiredFragments;
  }

  public getBlueprintSummaryLines(player: Player): string[] {
    const progress = this.getPlayerProgress(player);
    const creative = this.gameModes.hasInfinitePowerAndBlueprints(player);
    return BLUEPRINTS.map((bp) => {
      const count = creative ? bp.requiredFragments : Math.min(progress[bp.id] ?? 0, bp.requiredFragments);
      const unlocked = count >= bp.requiredFragments;
      return unlocked
        ? `§a✓ ${bp.displayName} §8(${bp.requiredFragments}/${bp.requiredFragments})`
        : `§e• ${bp.displayName} §7(${count}/${bp.requiredFragments})`;
    });
  }

  private getPlayerProgress(player: Player): Record<string, number> {
    let map = this.progressCache.get(player.id);
    if (!map) {
      map = {};
      try {
        const raw = player.getDynamicProperty(BLUEPRINTS_PLAYER_PROP);
        if (typeof raw === "string" && raw.length > 0) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object") {
            map = parsed as Record<string, number>;
          }
        }
      } catch {
        map = {};
      }
      this.progressCache.set(player.id, map);
    }
    return map;
  }

  private savePlayerProgress(player: Player, map: Record<string, number>): void {
    try {
      player.setDynamicProperty(BLUEPRINTS_PLAYER_PROP, JSON.stringify(map));
    } catch {
      // Ignorar
    }
  }

  private handleScannerUse(player: Player): void {
    if (!player.isValid) return;

    // Auto-escaneo al agacharse: muestra estado de Infección Kharaa
    if (player.isSneaking) {
      const stage = this.kharaa?.getStage() ?? 1;
      const msg =
        stage === "cured"
          ? "§a[Escáner — Autoanálisis]§r Sin rastros de bacteria Kharaa (Curado con Enzima 42)."
          : `§e[Escáner — Autoanálisis]§r Infección bacteriana Kharaa detectada — §cEtapa ${stage}/5§r.`;
      player.sendMessage(msg);
      try {
        player.playSound("note.chime", { volume: 0.6, pitch: 1.1 });
      } catch {
        // Ignorar
      }
      return;
    }

    // Buscar bloque escaneable en la línea de visión
    const hitBlock = player.getBlockFromViewDirection({
      maxDistance: SCAN_MAX_DISTANCE,
      includeLiquidBlocks: false,
    });

    if (hitBlock?.block) {
      const typeId = hitBlock.block.typeId;
      const loc = hitBlock.block.location;
      let bp = BLUEPRINT_BY_SCAN_TARGET.get(typeId);
      if (!bp && typeId === "pelagos:blueprint_fragment" && this.dynamicFragmentResolver) {
        const resolvedId = this.dynamicFragmentResolver(hitBlock.block.dimension.id, loc);
        if (resolvedId) bp = BLUEPRINT_BY_ID.get(resolvedId);
      }
      if (bp) {
        const targetKey = `${hitBlock.block.dimension.id}:${loc.x},${loc.y},${loc.z}`;
        const existing = this.activeScans.get(player.id);
        if (existing?.targetKey === targetKey) {
          return;
        }
        this.activeScans.set(player.id, {
          targetKey,
          targetTypeId: typeId,
          blueprintId: bp.id,
          dimensionId: hitBlock.block.dimension.id,
          location: loc,
          isFragmentBlock:
            typeId.startsWith("pelagos:fragment_") || typeId === "pelagos:blueprint_fragment",
          elapsedSeconds: 0,
        });
        try {
          player.playSound("note.pling", { volume: 0.45, pitch: 1.4 });
        } catch {
          // Ignorar
        }
        return;
      }
    }

    // Buscar entidad escaneable en la línea de visión
    const hitEntities = player.getEntitiesFromViewDirection({ maxDistance: SCAN_MAX_DISTANCE });
    for (const hit of hitEntities) {
      const ent = hit.entity;
      if (!ent.isValid) continue;
      const bp = BLUEPRINT_BY_SCAN_TARGET.get(ent.typeId);
      if (bp) {
        this.activeScans.set(player.id, {
          targetKey: `entity:${ent.id}`,
          targetTypeId: ent.typeId,
          blueprintId: bp.id,
          dimensionId: ent.dimension.id,
          location: ent.location,
          isFragmentBlock: false,
          elapsedSeconds: 0,
        });
        return;
      }
    }

    player.sendMessage(
      "§7[Escáner]§r Apunta a un fragmento o tecnología escaneable (≤ 6 m), o agáchate + usa para autoanálisis."
    );
  }

  private tick(): void {
    if (this.activeScans.size === 0) return;
    const dtSeconds = SCAN_TICK_INTERVAL / 20;

    for (const [playerId, scan] of this.activeScans) {
      const ent = world.getEntity(playerId);
      if (!ent || !ent.isValid || !("getComponent" in ent)) {
        this.activeScans.delete(playerId);
        continue;
      }

      const player = ent as Player;
      const eq = player.getComponent(EntityComponentTypes.Equippable);
      const held = eq?.getEquipment(EquipmentSlot.Mainhand);
      if (held?.typeId !== SCANNER_ITEM_ID) {
        this.activeScans.delete(playerId);
        continue;
      }

      if (
        player.dimension.id !== scan.dimensionId ||
        distance3D(player.location, scan.location) > SCAN_MAX_DISTANCE + 2
      ) {
        this.activeScans.delete(playerId);
        player.sendMessage("§e[Escáner]§r Escaneo interrumpido (demasiado lejos).");
        continue;
      }

      // Consumo 0.2 E/s de la batería/durabilidad del escáner
      if (isSurvivalLikeGameMode(player) && !this.gameModes.isCreative(player)) {
        const dur = held.getComponent(ItemComponentTypes.Durability);
        if (dur) {
          // Un escaneo dura 90 ticks y cada unidad de energía son 100. Conservar
          // el resto en el propio escáner evita redondear cada uso a cero.
          const stored = held.getDynamicProperty(SCAN_ENERGY_PROP);
          const ticks = (typeof stored === "number" ? stored : 0) + SCAN_TICK_INTERVAL;
          const cost = Math.floor(ticks / TICKS_PER_ENERGY);
          if (dur.damage + cost >= dur.maxDurability) {
            this.activeScans.delete(playerId);
            player.sendMessage("§c[Escáner]§r Sin batería (recárgalo con Aletas de Carga o Cobre).");
            continue;
          }
          if (cost > 0) dur.damage += cost;
          held.setDynamicProperty(SCAN_ENERGY_PROP, ticks % TICKS_PER_ENERGY);
          if (!eq!.setEquipment(EquipmentSlot.Mainhand, held)) {
            this.activeScans.delete(playerId);
            continue;
          }
        }
      }

      scan.elapsedSeconds += dtSeconds;
      const pct = Math.min(100, Math.round((scan.elapsedSeconds / SCAN_DURATION_SECONDS) * 100));
      const bp = BLUEPRINT_BY_ID.get(scan.blueprintId);

      try {
        player.onScreenDisplay.setActionBar(
          `§b[Escaneando ${bp?.displayName ?? scan.blueprintId}] §f${pct}%`
        );
        player.dimension.spawnParticle("minecraft:endrod", {
          x: scan.location.x + 0.5,
          y: scan.location.y + 0.6,
          z: scan.location.z + 0.5,
        });
      } catch {
        // Ignorar
      }

      if (scan.elapsedSeconds >= SCAN_DURATION_SECONDS) {
        this.completeScan(player, scan);
        this.activeScans.delete(playerId);
      }
    }
  }

  private completeScan(player: Player, scan: ActiveScanSession): void {
    const bp = BLUEPRINT_BY_ID.get(scan.blueprintId);
    if (!bp) return;

    const progress = this.getPlayerProgress(player);
    const current = progress[bp.id] ?? 0;

    // Retirar el bloque de fragmento escaneado para evitar re-escaneo infinito del mismo fragmento
    if (scan.isFragmentBlock) {
      const blk = tryGetBlock(player.dimension, scan.location);
      if (!blk || blk.typeId !== scan.targetTypeId) return;
      try {
        blk.setType(blk.isWaterlogged ? "minecraft:water" : "minecraft:air");
      } catch {
        // Si otro jugador ya retiró el fragmento, no repartir progreso ni titanio.
        return;
      }
    }

    if (current >= bp.requiredFragments) {
      // Duplicado de plano ya desbloqueado: +2 Titanio (§2.2)
      const inv = player.getComponent(EntityComponentTypes.Inventory)?.container;
      const stack = new ItemStack(TITANIUM_ITEM_ID, DUPLICATE_TITANIUM_REWARD);
      const leftover = inv ? inv.addItem(stack) : stack;
      if (leftover) {
        player.dimension.spawnItem(leftover, player.location);
      }
      player.sendMessage(
        `§b[Escáner]§r Plano ya conocido (${bp.displayName}) — sintetizado §a+${DUPLICATE_TITANIUM_REWARD} Titanio§r.`
      );
      try {
        player.playSound("random.orb", { volume: 0.65, pitch: 1.3 });
      } catch {
        // Ignorar
      }
      return;
    }

    const next = current + 1;
    progress[bp.id] = next;
    this.savePlayerProgress(player, progress);

    if (next >= bp.requiredFragments) {
      player.onScreenDisplay.setTitle("§bPLANO DESBLOQUEADO", {
        subtitle: `§a${bp.displayName}`,
        fadeInDuration: 4,
        stayDuration: 55,
        fadeOutDuration: 15,
      });
      player.sendMessage(
        `§a[Escáner]§r ¡Plano completo: §b${bp.displayName}§r (${next}/${bp.requiredFragments})!`
      );
      try {
        player.playSound("random.levelup", { volume: 0.7, pitch: 1.2 });
      } catch {
        // Ignorar
      }
    } else {
      player.sendMessage(
        `§b[Escáner]§r Progreso de §f${bp.displayName}§r: §e${next}/${bp.requiredFragments}§r fragmentos.`
      );
      try {
        player.playSound("random.orb", { volume: 0.6, pitch: 1.1 });
      } catch {
        // Ignorar
      }
    }
  }
}
