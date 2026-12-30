import {
  type BlockCustomComponent,
  type Dimension,
  EntityComponentTypes,
  type ItemCustomComponent,
  ItemStack,
  type Player,
  type StartupEvent,
  StructureRotation,
  type Vector3,
  system,
} from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { AIRLOCK_HATCH_BLOCK_ID } from "../config/gear.js";
import {
  BASE_MODULES,
  BASE_MODULE_BY_ID,
  type BaseModuleConfig,
  HABITAT_CORE_MODULE_ID,
  type ModuleResourceCost,
} from "../config/modules.js";
import { SEA_LEVEL_Y, getDepthZoneForY } from "../config/zones.js";
import { isSurvivalLikeGameMode, tryGetBlock } from "../core/playerContext.js";
import { loadShardedWorldString, saveShardedWorldString } from "../core/shardedStorage.js";

export const HABITAT_BUILDER_COMPONENT_ID = "pelagos:habitat_builder_behavior";
export const AIRLOCK_HATCH_COMPONENT_ID = "pelagos:airlock_hatch_behavior";

const BASES_SHARD_PREFIX = "pelagos:bases_v1";
const OVERWORLD_ID = "minecraft:overworld";
const DISMANTLE_MAX_DISTANCE = 12;
const HATCH_DEBOUNCE_TICKS = 12;

export type CardinalFacing = "north" | "south" | "east" | "west";

export interface UnderwaterBaseRecord {
  readonly id: string;
  readonly moduleId: string;
  readonly dimensionId: string;
  readonly origin: Vector3;
  readonly size: { readonly x: number; readonly y: number; readonly z: number };
  readonly facing: CardinalFacing;
  readonly hatchPos: Vector3;
  readonly ownerName: string;
}

export interface PlacementValidationResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly adjustedOrigin?: Vector3;
}

export interface BaseBuildRequest {
  readonly moduleId: string;
  readonly origin: Vector3;
  readonly rotation: StructureRotation;
}

const REPLACEABLE_OCEAN_BLOCKS = new Set<string>([
  "minecraft:water",
  "minecraft:flowing_water",
  "minecraft:kelp",
  "minecraft:seagrass",
  "minecraft:tall_seagrass",
  "minecraft:bubble_column",
]);

function facingToNormal(facing: CardinalFacing): { dx: number; dz: number } {
  switch (facing) {
    case "north":
      return { dx: 0, dz: -1 };
    case "south":
      return { dx: 0, dz: 1 };
    case "east":
      return { dx: 1, dz: 0 };
    case "west":
      return { dx: -1, dz: 0 };
  }
}

function getHorizontalFacingAwayFromPlayer(player: Player): {
  lookDx: number;
  lookDz: number;
  hatchFacing: CardinalFacing;
} {
  const view = player.getViewDirection();
  if (Math.abs(view.x) >= Math.abs(view.z)) {
    if (view.x >= 0) {
      return { lookDx: 1, lookDz: 0, hatchFacing: "west" };
    }
    return { lookDx: -1, lookDz: 0, hatchFacing: "east" };
  }
  if (view.z >= 0) {
    return { lookDx: 0, lookDz: 1, hatchFacing: "north" };
  }
  return { lookDx: 0, lookDz: -1, hatchFacing: "south" };
}

function countItemInInventory(player: Player, itemId: string): number {
  const inv = player.getComponent(EntityComponentTypes.Inventory);
  const container = inv?.container;
  if (!container) {
    return 0;
  }

  let total = 0;
  for (let slot = 0; slot < container.size; slot++) {
    const item = container.getItem(slot);
    if (item?.typeId === itemId) {
      total += item.amount;
    }
  }
  return total;
}

function getMissingMaterials(
  player: Player,
  costs: readonly ModuleResourceCost[]
): { cost: ModuleResourceCost; missing: number }[] {
  const missingList: { cost: ModuleResourceCost; missing: number }[] = [];
  for (const cost of costs) {
    const have = countItemInInventory(player, cost.itemId);
    if (have < cost.amount) {
      missingList.push({ cost, missing: cost.amount - have });
    }
  }
  return missingList;
}

function consumeMaterials(player: Player, costs: readonly ModuleResourceCost[]): void {
  const inv = player.getComponent(EntityComponentTypes.Inventory);
  const container = inv?.container;
  if (!container) {
    return;
  }

  for (const cost of costs) {
    let remaining = cost.amount;
    for (let slot = 0; slot < container.size && remaining > 0; slot++) {
      const item = container.getItem(slot);
      if (!item || item.typeId !== cost.itemId) {
        continue;
      }

      if (item.amount <= remaining) {
        remaining -= item.amount;
        container.setItem(slot, undefined);
      } else {
        item.amount -= remaining;
        remaining = 0;
        container.setItem(slot, item);
      }
    }
  }
}

function refundMaterials(player: Player, costs: readonly ModuleResourceCost[]): void {
  const inv = player.getComponent(EntityComponentTypes.Inventory);
  const container = inv?.container;

  for (const cost of costs) {
    const stack = new ItemStack(cost.itemId, cost.amount);
    if (container) {
      const leftover = container.addItem(stack);
      if (leftover) {
        player.dimension.spawnItem(leftover, player.location);
      }
    } else {
      player.dimension.spawnItem(stack, player.location);
    }
  }
}

function formatCostSummary(costs: readonly ModuleResourceCost[]): string {
  return costs.map((c) => `${c.amount}× ${c.displayName}`).join(" · ");
}

/**
 * Sistema de construcción modular de bases submarinas (`pelagos:habitat_builder`),
 * escotilla estanca sin inundaciones (`pelagos:airlock_hatch`) y zonas seguras persistentes
 * almacenadas mediante Dynamic Properties particionadas.
 */
export class BaseBuilderSystem {
  private readonly bases: UnderwaterBaseRecord[] = [];
  private readonly hatchLastUseTick = new Map<string, number>();
  private loaded = false;

  public registerComponents(startupEvent: StartupEvent): void {
    const builderItemComponent: ItemCustomComponent = {
      onUse: (event) => {
        void this.handleBuilderUse(event.source);
      },
    };

    const airlockBlockComponent: BlockCustomComponent = {
      onPlayerInteract: (event) => {
        if (!event.player) {
          return;
        }
        this.handleAirlockInteract(event.player, event.block.dimension, event.block.location);
      },
    };

    startupEvent.itemComponentRegistry.registerCustomComponent(
      HABITAT_BUILDER_COMPONENT_ID,
      builderItemComponent
    );

    startupEvent.blockComponentRegistry.registerCustomComponent(
      AIRLOCK_HATCH_COMPONENT_ID,
      airlockBlockComponent
    );
  }

  public init(): void {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    this.loadBasesFromStorage();
  }

  public dispose(): void {
    this.hatchLastUseTick.clear();
  }

  public getAvailableModules(): readonly BaseModuleConfig[] {
    return BASE_MODULES;
  }

  public getBaseCount(): number {
    return this.bases.length;
  }

  public getBaseById(id: string): UnderwaterBaseRecord | undefined {
    return this.bases.find((b) => b.id === id);
  }

  /**
   * Comprueba en memoria (sin parsear JSON) si una coordenada cae dentro del interior
   * seco y presurizado de alguna base submarina construida.
   */
  public findBaseContaining(
    dimensionId: string,
    location: Vector3
  ): UnderwaterBaseRecord | undefined {
    for (const base of this.bases) {
      if (base.dimensionId !== dimensionId) {
        continue;
      }

      const minX = base.origin.x + 0.85;
      const maxX = base.origin.x + base.size.x - 0.85;
      const minY = base.origin.y + 0.85;
      const maxY = base.origin.y + base.size.y - 0.85;
      const minZ = base.origin.z + 0.85;
      const maxZ = base.origin.z + base.size.z - 0.85;

      if (
        location.x >= minX &&
        location.x <= maxX &&
        location.y >= minY &&
        location.y <= maxY &&
        location.z >= minZ &&
        location.z <= maxZ
      ) {
        return base;
      }
    }
    return undefined;
  }

  public isPlayerInsideBase(player: Player): UnderwaterBaseRecord | undefined {
    return (
      this.findBaseContaining(player.dimension.id, player.location) ??
      this.findBaseContaining(player.dimension.id, player.getHeadLocation())
    );
  }

  public findNearestBase(
    dimensionId: string,
    location: Vector3,
    maxDistance = DISMANTLE_MAX_DISTANCE
  ): UnderwaterBaseRecord | undefined {
    let best: UnderwaterBaseRecord | undefined;
    let bestDistSq = maxDistance * maxDistance;

    for (const base of this.bases) {
      if (base.dimensionId !== dimensionId) {
        continue;
      }
      const cx = base.origin.x + base.size.x * 0.5;
      const cy = base.origin.y + base.size.y * 0.5;
      const cz = base.origin.z + base.size.z * 0.5;
      const dx = location.x - cx;
      const dy = location.y - cy;
      const dz = location.z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq <= bestDistSq) {
        bestDistSq = distSq;
        best = base;
      }
    }

    return best;
  }

  public validatePlacement(
    player: Player,
    module: BaseModuleConfig,
    origin: Vector3
  ): PlacementValidationResult {
    if (player.dimension.id !== OVERWORLD_ID) {
      return { ok: false, reason: "Las bases submarinas solo pueden construirse en el Overworld." };
    }

    // Intentar encajar el módulo (si la base roza arena/grava, subir hasta +2 bloques)
    for (let yOffset = 0; yOffset <= 2; yOffset++) {
      const candidate: Vector3 = {
        x: Math.floor(origin.x),
        y: Math.floor(origin.y) + yOffset,
        z: Math.floor(origin.z),
      };

      const interiorY = candidate.y + 1;
      const zone = getDepthZoneForY(interiorY);
      if (!zone) {
        return {
          ok: false,
          reason: `El módulo debe colocarse sumergido bajo el nivel del mar (Y ≤ ${SEA_LEVEL_Y}).`,
        };
      }
      if (!module.allowedZones.includes(zone.id)) {
        return {
          ok: false,
          reason: `${module.displayName} solo se puede construir en Zona 1 o Zona 2 (Y=${SEA_LEVEL_Y}..${SEA_LEVEL_Y - 37}).`,
        };
      }

      if (this.overlapsExistingBase(player.dimension.id, candidate, module)) {
        return {
          ok: false,
          reason: "Ya existe otro módulo submarino demasiado cerca en esta zona.",
        };
      }

      if (this.isVolumeClearUnderwater(player.dimension, candidate, module)) {
        return { ok: true, adjustedOrigin: candidate };
      }
    }

    return {
      ok: false,
      reason:
        "Espacio obstruido: apunta a una zona despejada de agua (5×5×5) separada de paredes o terreno sólido.",
    };
  }

  public placeModule(player: Player, request: BaseBuildRequest): PlacementValidationResult {
    const module = BASE_MODULE_BY_ID.get(request.moduleId);
    if (!module) {
      return { ok: false, reason: `Módulo desconocido: ${request.moduleId}` };
    }

    const validation = this.validatePlacement(player, module, request.origin);
    if (!validation.ok || !validation.adjustedOrigin) {
      return validation;
    }

    const survivalLike = isSurvivalLikeGameMode(player);
    if (survivalLike) {
      const missing = getMissingMaterials(player, module.costs);
      if (missing.length > 0) {
        const missingText = missing
          .map((m) => `${m.missing}× ${m.cost.displayName}`)
          .join(", ");
        return { ok: false, reason: `Materiales insuficientes. Faltan: ${missingText}.` };
      }
    }

    const { hatchFacing } = getHorizontalFacingAwayFromPlayer(player);
    const origin = validation.adjustedOrigin;
    const hatchPos = this.buildHabitatShell(player.dimension, origin, module, hatchFacing);

    if (survivalLike) {
      consumeMaterials(player, module.costs);
    }

    const record: UnderwaterBaseRecord = {
      id: `base_${Date.now().toString(36)}_${Math.floor(Math.random() * 1000)}`,
      moduleId: module.id,
      dimensionId: player.dimension.id,
      origin,
      size: {
        x: module.dimensions.width,
        y: module.dimensions.height,
        z: module.dimensions.length,
      },
      facing: hatchFacing,
      hatchPos,
      ownerName: player.name,
    };

    this.bases.push(record);
    this.saveBasesToStorage();

    return { ok: true, adjustedOrigin: origin };
  }

  private async handleBuilderUse(player: Player): Promise<void> {
    if (!player.isValid) {
      return;
    }

    const insideBase = this.isPlayerInsideBase(player);
    if (!player.isInWater && !insideBase) {
      player.sendMessage(
        "§3[PELAGOS]§r Usa el §bConstructor de Hábitat§r bajo el agua o dentro de una base submarina."
      );
      return;
    }

    const module = BASE_MODULE_BY_ID.get(HABITAT_CORE_MODULE_ID);
    if (!module) {
      return;
    }

    const nearbyBase = this.findNearestBase(player.dimension.id, player.location);
    const currentY = Math.floor(player.location.y);
    const zone = getDepthZoneForY(currentY);
    const zoneName = zone ? `${zone.hudColor}${zone.displayName}§r` : "§aSuperficie";
    const costLine = formatCostSummary(module.costs);

    const bodyLines = [
      `§7Profundidad actual: §fY=${currentY} §7(${zoneName})`,
      `§7Costo del módulo: §f${costLine}`,
      nearbyBase
        ? `§aBase cercana detectada§7 en X=${nearbyBase.origin.x}, Y=${nearbyBase.origin.y}, Z=${nearbyBase.origin.z}.`
        : "§8No hay bases registradas a menos de 12 bloques.",
    ];

    const form = new ActionFormData()
      .title("Constructor de Hábitat")
      .body(bodyLines.join("\n"))
      .button(
        `Construir Módulo Hábitat (5×5×5)\n§8${costLine}`,
        module.uiIconPath
      )
      .button(
        nearbyBase
          ? "Desmantelar módulo cercano\n§8Recupera 100% de materiales"
          : "Desmantelar módulo cercano\n§8(Sin módulos cerca)",
        "textures/items/pelagos_habitat_builder"
      );

    let response;
    try {
      response = await form.show(player);
    } catch {
      return;
    }

    if (response.canceled || response.selection === undefined || !player.isValid) {
      return;
    }

    if (response.selection === 0) {
      const origin = this.computeBuildOrigin(player, module);
      const result = this.placeModule(player, {
        moduleId: module.id,
        origin,
        rotation: StructureRotation.None,
      });

      if (!result.ok) {
        player.sendMessage(`§c[PELAGOS]§r ${result.reason ?? "No se pudo construir el módulo."}`);
        try {
          player.playSound("note.bass", { volume: 0.6, pitch: 0.7 });
        } catch {
          // Ignorar
        }
        return;
      }

      try {
        player.playSound("random.anvil_use", { volume: 0.45, pitch: 1.25 });
        player.playSound("note.chime", { volume: 0.55, pitch: 1.1 });
      } catch {
        // Ignorar
      }

      player.sendMessage(
        "§3[PELAGOS]§r §aMódulo Hábitat construido.§r Toca la §bEscotilla Estanca§r frontal para entrar a la cámara seca (recarga el tanque de O2)."
      );
      return;
    }

    if (response.selection === 1) {
      this.dismantleNearestBase(player);
    }
  }

  private dismantleNearestBase(player: Player): void {
    const base = this.findNearestBase(player.dimension.id, player.location);
    if (!base) {
      player.sendMessage(
        "§e[PELAGOS]§r No hay ningún módulo submarino a menos de 12 bloques para desmantelar."
      );
      return;
    }

    const module = BASE_MODULE_BY_ID.get(base.moduleId);
    const dim = player.dimension;

    // Restaurar agua oceánica en todo el volumen ocupado por el módulo
    for (let dx = 0; dx < base.size.x; dx++) {
      for (let dy = 0; dy < base.size.y; dy++) {
        for (let dz = 0; dz < base.size.z; dz++) {
          const y = base.origin.y + dy;
          const block = tryGetBlock(dim, {
            x: base.origin.x + dx,
            y,
            z: base.origin.z + dz,
          });
          if (!block) continue;
          try {
            block.setType(y <= SEA_LEVEL_Y ? "minecraft:water" : "minecraft:air");
          } catch {
            // Ignorar
          }
        }
      }
    }

    const idx = this.bases.findIndex((b) => b.id === base.id);
    if (idx >= 0) {
      this.bases.splice(idx, 1);
      this.saveBasesToStorage();
    }

    if (module && isSurvivalLikeGameMode(player)) {
      refundMaterials(player, module.costs);
    }

    try {
      player.playSound("dig.copper", { volume: 0.7, pitch: 0.9 });
      player.playSound("bubble.pop", { volume: 0.6, pitch: 1.1 });
    } catch {
      // Ignorar
    }

    player.sendMessage(
      "§3[PELAGOS]§r Módulo desmantelado, registro eliminado y materiales recuperados."
    );
  }

  private computeBuildOrigin(player: Player, module: BaseModuleConfig): Vector3 {
    const { lookDx, lookDz } = getHorizontalFacingAwayFromPlayer(player);
    const px = Math.floor(player.location.x);
    const py = Math.floor(player.location.y);
    const pz = Math.floor(player.location.z);
    const halfW = Math.floor(module.dimensions.width / 2);

    let originX = px - halfW;
    let originZ = pz - halfW;

    if (lookDx === 1) {
      originX = px + 2;
    } else if (lookDx === -1) {
      originX = px - module.dimensions.width - 1;
    } else if (lookDz === 1) {
      originZ = pz + 2;
    } else if (lookDz === -1) {
      originZ = pz - module.dimensions.length - 1;
    }

    return {
      x: originX,
      y: py - 1,
      z: originZ,
    };
  }

  private overlapsExistingBase(
    dimensionId: string,
    candidate: Vector3,
    module: BaseModuleConfig
  ): boolean {
    const cMaxX = candidate.x + module.dimensions.width - 1;
    const cMaxY = candidate.y + module.dimensions.height - 1;
    const cMaxZ = candidate.z + module.dimensions.length - 1;

    for (const base of this.bases) {
      if (base.dimensionId !== dimensionId) continue;
      const bMaxX = base.origin.x + base.size.x - 1;
      const bMaxY = base.origin.y + base.size.y - 1;
      const bMaxZ = base.origin.z + base.size.z - 1;

      const overlaps =
        candidate.x <= bMaxX &&
        cMaxX >= base.origin.x &&
        candidate.y <= bMaxY &&
        cMaxY >= base.origin.y &&
        candidate.z <= bMaxZ &&
        cMaxZ >= base.origin.z;

      if (overlaps) {
        return true;
      }
    }
    return false;
  }

  private isVolumeClearUnderwater(
    dimension: Dimension,
    origin: Vector3,
    module: BaseModuleConfig
  ): boolean {
    for (let dx = 0; dx < module.dimensions.width; dx++) {
      for (let dy = 0; dy < module.dimensions.height; dy++) {
        for (let dz = 0; dz < module.dimensions.length; dz++) {
          const block = tryGetBlock(dimension, {
            x: origin.x + dx,
            y: origin.y + dy,
            z: origin.z + dz,
          });
          if (!block || !REPLACEABLE_OCEAN_BLOCKS.has(block.typeId)) {
            return false;
          }
        }
      }
    }
    return true;
  }

  /**
   * Construye el módulo placeholder modular de cobre + vidrio + linterna marina + escotilla
   * hermética (`pelagos:airlock_hatch`), garantizando interior 100% seco (`minecraft:air`).
   * Diseñado para ser reemplazable fácilmente por `world.structureManager.place(...)` en Hito 3.
   */
  private buildHabitatShell(
    dimension: Dimension,
    origin: Vector3,
    module: BaseModuleConfig,
    hatchFacing: CardinalFacing
  ): Vector3 {
    const w = module.dimensions.width;
    const h = module.dimensions.height;
    const l = module.dimensions.length;
    const midX = Math.floor(w / 2);
    const midZ = Math.floor(l / 2);

    const hatchLocalX = hatchFacing === "west" ? 0 : hatchFacing === "east" ? w - 1 : midX;
    const hatchLocalZ = hatchFacing === "north" ? 0 : hatchFacing === "south" ? l - 1 : midZ;

    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        for (let dz = 0; dz < l; dz++) {
          const block = tryGetBlock(dimension, {
            x: origin.x + dx,
            y: origin.y + dy,
            z: origin.z + dz,
          });
          if (!block) continue;

          const isEdgeX = dx === 0 || dx === w - 1;
          const isEdgeY = dy === 0 || dy === h - 1;
          const isEdgeZ = dz === 0 || dz === l - 1;

          // Interior seco
          if (!isEdgeX && !isEdgeY && !isEdgeZ) {
            block.setType("minecraft:air");
            continue;
          }

          // Escotilla hermética de 2 bloques de alto en el frente
          if (dx === hatchLocalX && dz === hatchLocalZ && (dy === 1 || dy === 2)) {
            block.setType(AIRLOCK_HATCH_BLOCK_ID);
            continue;
          }

          // Techo: marco de cobre, tragaluz de vidrio y linterna marina central
          if (dy === h - 1) {
            if (dx === midX && dz === midZ) {
              block.setType("minecraft:sea_lantern");
            } else if (!isEdgeX && !isEdgeZ) {
              block.setType("minecraft:glass");
            } else if (isEdgeX && isEdgeZ) {
              block.setType("minecraft:oxidized_cut_copper");
            } else {
              block.setType("minecraft:cut_copper");
            }
            continue;
          }

          // Piso: cubierta de cobre con esquinas oxidadas y luz central
          if (dy === 0) {
            if (dx === midX && dz === midZ) {
              block.setType("minecraft:sea_lantern");
            } else if (isEdgeX && isEdgeZ) {
              block.setType("minecraft:oxidized_cut_copper");
            } else {
              block.setType("minecraft:cut_copper");
            }
            continue;
          }

          // Pilares de esquina de cobre oxidado
          if (isEdgeX && isEdgeZ) {
            block.setType("minecraft:oxidized_cut_copper");
            continue;
          }

          // Ventanas panorámicas de vidrio a la altura de los ojos (dy === 2)
          if (dy === 2) {
            block.setType("minecraft:glass");
            continue;
          }

          // Paredes bajas y altas de cobre cortado
          block.setType("minecraft:cut_copper");
        }
      }
    }

    return {
      x: origin.x + hatchLocalX,
      y: origin.y + 1,
      z: origin.z + hatchLocalZ,
    };
  }

  private findBaseByHatch(
    dimensionId: string,
    blockLoc: Vector3
  ): UnderwaterBaseRecord | undefined {
    const bx = Math.floor(blockLoc.x);
    const by = Math.floor(blockLoc.y);
    const bz = Math.floor(blockLoc.z);

    for (const base of this.bases) {
      if (base.dimensionId !== dimensionId) continue;
      if (
        base.hatchPos.x === bx &&
        base.hatchPos.z === bz &&
        (base.hatchPos.y === by || base.hatchPos.y + 1 === by)
      ) {
        return base;
      }
    }
    return undefined;
  }

  private handleAirlockInteract(
    player: Player,
    dimension: Dimension,
    blockLoc: Vector3
  ): void {
    const nowTick = system.currentTick;
    const lastTick = this.hatchLastUseTick.get(player.id) ?? -100;
    if (nowTick - lastTick < HATCH_DEBOUNCE_TICKS) {
      return;
    }
    this.hatchLastUseTick.set(player.id, nowTick);

    const base = this.findBaseByHatch(dimension.id, blockLoc);
    if (!base) {
      player.sendMessage(
        "§e[PELAGOS]§r Esta escotilla no está vinculada a un Módulo Hábitat activo."
      );
      return;
    }

    const inside = this.isPlayerInsideBase(player)?.id === base.id;

    if (!inside) {
      // Exterior -> Interior seco
      const insidePos: Vector3 = {
        x: base.origin.x + base.size.x * 0.5,
        y: base.origin.y + 1.0,
        z: base.origin.z + base.size.z * 0.5,
      };
      this.playAirlockTransition(player, true);
      try {
        player.teleport(insidePos, { dimension });
      } catch {
        // Ignorar
      }
      return;
    }

    // Interior -> Exterior submarino
    const { dx, dz } = facingToNormal(base.facing);
    const outsidePos: Vector3 = {
      x: base.hatchPos.x + 0.5 + dx * 1.65,
      y: base.hatchPos.y,
      z: base.hatchPos.z + 0.5 + dz * 1.65,
    };

    const destFeet = tryGetBlock(dimension, outsidePos);
    const destHead = tryGetBlock(dimension, {
      x: outsidePos.x,
      y: outsidePos.y + 1,
      z: outsidePos.z,
    });

    if (
      destFeet &&
      !REPLACEABLE_OCEAN_BLOCKS.has(destFeet.typeId) &&
      destFeet.typeId !== "minecraft:air"
    ) {
      player.sendMessage("§e[PELAGOS]§r La salida exterior de la escotilla está bloqueada.");
      return;
    }
    if (
      destHead &&
      !REPLACEABLE_OCEAN_BLOCKS.has(destHead.typeId) &&
      destHead.typeId !== "minecraft:air"
    ) {
      player.sendMessage("§e[PELAGOS]§r La salida exterior de la escotilla está bloqueada.");
      return;
    }

    this.playAirlockTransition(player, false);
    try {
      player.teleport(outsidePos, { dimension });
    } catch {
      // Ignorar
    }
  }

  private playAirlockTransition(player: Player, entering: boolean): void {
    try {
      player.playSound(entering ? "block.iron_trapdoor.close" : "block.iron_trapdoor.open", {
        volume: 0.7,
        pitch: 0.85,
      });
      player.playSound("bubble.pop", { volume: 0.45, pitch: entering ? 1.15 : 0.85 });
      player.camera.fade({
        fadeColor: { red: 0.04, green: 0.14, blue: 0.2 },
        fadeTime: { fadeInTime: 0.08, holdTime: 0.04, fadeOutTime: 0.14 },
      });
    } catch {
      // Ignorar si la cámara está ocupada
    }
  }

  private loadBasesFromStorage(): void {
    const raw = loadShardedWorldString(BASES_SHARD_PREFIX);
    if (raw.length === 0) {
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.bases.length = 0;
        for (const entry of parsed) {
          if (entry && typeof entry.id === "string" && entry.origin && entry.hatchPos) {
            this.bases.push(entry as UnderwaterBaseRecord);
          }
        }
      }
    } catch {
      // Si el JSON persistido estuviera dañado, iniciar limpio sin crashear el mundo
    }
  }

  private saveBasesToStorage(): void {
    try {
      const serialized = JSON.stringify(this.bases);
      saveShardedWorldString(BASES_SHARD_PREFIX, serialized);
    } catch {
      // Ignorar
    }
  }
}
