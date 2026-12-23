import { type Player, StructureRotation, type Vector3 } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { BASE_MODULES, BASE_MODULE_BY_ID, type BaseModuleConfig } from "../config/modules.js";
import { getDepthZoneForY } from "../config/zones.js";

export interface PlacementValidationResult {
  readonly ok: boolean;
  readonly reason?: string;
}

export interface BaseBuildRequest {
  readonly moduleId: string;
  readonly origin: Vector3;
  readonly rotation: StructureRotation;
}

/**
 * Sistema encargado de la construcción modular de bases submarinas a partir
 * de plantillas `.mcstructure` y menús interactivos con `@minecraft/server-ui`.
 */
export class BaseBuilderSystem {
  public init(): void {
    // Reservado para Hito 2: suscribir evento de uso de `pelagos:habitat_builder`
    // para abrir el menú de selección de módulos y colocar estructuras `.mcstructure`.
  }

  public dispose(): void {
    // TODO: Desuscribir eventos registrados al descargar el sistema.
  }

  public getAvailableModules(): readonly BaseModuleConfig[] {
    return BASE_MODULES;
  }

  public async openBuildMenu(player: Player): Promise<BaseModuleConfig | undefined> {
    const form = new ActionFormData()
      .title("Constructor de Hábitat")
      .body("Selecciona el módulo submarino que deseas construir:");

    for (const module of BASE_MODULES) {
      form.button(module.displayName, module.uiIconPath);
    }

    const response = await form.show(player);
    if (response.canceled || response.selection === undefined) {
      return undefined;
    }

    return BASE_MODULES[response.selection];
  }

  public validatePlacement(
    _player: Player,
    module: BaseModuleConfig,
    origin: Vector3
  ): PlacementValidationResult {
    const zone = getDepthZoneForY(origin.y);
    if (!zone) {
      return { ok: false, reason: "El módulo debe colocarse bajo el nivel del mar." };
    }
    if (!module.allowedZones.includes(zone.id)) {
      return {
        ok: false,
        reason: `${module.displayName} no puede construirse en ${zone.displayName}.`,
      };
    }

    // TODO: Validar inventario de materiales, colisiones de bloques y soporte estructural.
    return { ok: true };
  }

  public placeModule(player: Player, request: BaseBuildRequest): PlacementValidationResult {
    const module = BASE_MODULE_BY_ID.get(request.moduleId);
    if (!module) {
      return { ok: false, reason: `Módulo desconocido: ${request.moduleId}` };
    }

    const validation = this.validatePlacement(player, module, request.origin);
    if (!validation.ok) {
      return validation;
    }

    // TODO: Colocar `.mcstructure` con `world.structureManager.place(...)`,
    // descontar recursos y registrar el módulo en las propiedades dinámicas del mundo.
    return { ok: true };
  }
}
