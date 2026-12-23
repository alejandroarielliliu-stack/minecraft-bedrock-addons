import { type BlockCustomComponent, type StartupEvent } from "@minecraft/server";

export const FLARE_BLOCK_COMPONENT_ID = "pelagos:flare_behavior";

const flareBlockComponent: BlockCustomComponent = {
  onPlace(event) {
    const { block, dimension } = event;
    const center = block.center();

    try {
      dimension.playSound("random.fizz", center, { volume: 0.35, pitch: 1.35 });
    } catch {
      // Ignorar si falla audio
    }

    try {
      dimension.spawnParticle("minecraft:endrod", {
        x: center.x,
        y: center.y + 0.2,
        z: center.z,
      });

      if (block.isWaterlogged) {
        dimension.spawnParticle("minecraft:bubble_column_up_particle", {
          x: center.x,
          y: center.y + 0.3,
          z: center.z,
        });
      }
    } catch {
      // Ignorar si el chunk o partícula no están disponibles
    }
  },

  onTick(event) {
    const { block, dimension } = event;
    const center = block.center();
    const jitterX = (Math.random() - 0.5) * 0.22;
    const jitterZ = (Math.random() - 0.5) * 0.22;

    try {
      dimension.spawnParticle("minecraft:endrod", {
        x: center.x + jitterX,
        y: center.y + 0.28,
        z: center.z + jitterZ,
      });

      if (block.isWaterlogged) {
        dimension.spawnParticle("minecraft:bubble_column_up_particle", {
          x: center.x + jitterX,
          y: center.y + 0.35,
          z: center.z + jitterZ,
        });
      }
    } catch {
      // Ignorar en chunks descargándose
    }
  },
};

/**
 * Registra el componente custom de las bengalas submarinas colocables (`pelagos:flare`).
 * Sin `minecraft:light_block` dinámico en mano para mantener FPS estables en móvil.
 */
export function registerFlareComponents(startupEvent: StartupEvent): void {
  startupEvent.blockComponentRegistry.registerCustomComponent(
    FLARE_BLOCK_COMPONENT_ID,
    flareBlockComponent
  );
}
