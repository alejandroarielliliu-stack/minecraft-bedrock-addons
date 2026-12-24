import { GameMode, Player, system, world } from "@minecraft/server";
import { DEPTH_ZONES } from "./config/zones.js";
import { BaseBuilderSystem } from "./systems/baseBuilder.js";
import { registerPelagosCommands } from "./systems/commands.js";
import { registerFlareComponents } from "./systems/flare.js";
import { registerMarineKnifeComponent } from "./systems/marineKnife.js";
import { registerOutcropComponent } from "./systems/outcrop.js";
import { OxygenSystem } from "./systems/oxygen.js";
import { DepthFogSystem } from "./systems/depthFog.js";
import { SeaPropulsorSystem } from "./systems/seaPropulsor.js";

const ADDON_TAG = "[PELAGOS v1.0]";

const baseBuilderSystem = new BaseBuilderSystem();
const depthFogSystem = new DepthFogSystem(baseBuilderSystem);
const oxygenSystem = new OxygenSystem({}, baseBuilderSystem);
const seaPropulsorSystem = new SeaPropulsorSystem();

let initialized = false;

// Registro obligatorio en fase `startup` de componentes custom y comandos
system.beforeEvents.startup.subscribe((startupEvent) => {
  registerFlareComponents(startupEvent);
  registerMarineKnifeComponent(startupEvent);
  registerOutcropComponent(startupEvent);
  seaPropulsorSystem.registerComponent(startupEvent);
  baseBuilderSystem.registerComponents(startupEvent);
  registerPelagosCommands(startupEvent, oxygenSystem, depthFogSystem, baseBuilderSystem);
});

function bootstrapAddon(): void {
  if (initialized) {
    return;
  }
  initialized = true;

  baseBuilderSystem.init();
  depthFogSystem.init();
  oxygenSystem.init();
  seaPropulsorSystem.init();

  console.warn(
    `${ADDON_TAG} Sistemas inicializados (${DEPTH_ZONES.length} capas oceánicas, impulsor y ${baseBuilderSystem.getBaseCount()} hábitat(s) cargados).`
  );
}

world.afterEvents.worldLoad.subscribe(() => {
  bootstrapAddon();
});

world.afterEvents.playerSpawn.subscribe((event) => {
  const { player, initialSpawn } = event;

  // Limpiar niebla residual de sesiones previas o muertes bajo el agua
  depthFogSystem.resetPlayer(player);

  if (!initialSpawn) {
    // Al reaparecer tras morir, restaurar oxígeno al máximo
    oxygenSystem.resetPlayer(player);
    return;
  }

  player.sendMessage(
    [
      `§3${ADDON_TAG}§r Supervivencia submarina activa.`,
      "§7Consumo de O2 por profundidad: §bZona 1 (1x)§7 · §9Zona 2 (2x)§7 · §dZona 3 (3x)",
      "§7Pruebas rápidas: usa §e/pelagos:kit§r (equipo + impulsor + constructor), §e/pelagos:kit clear§r o §e/pelagos:status§r.",
    ].join("\n")
  );
});

world.afterEvents.playerLeave.subscribe((event) => {
  depthFogSystem.removePlayerById(event.playerId);
  oxygenSystem.removePlayerById(event.playerId);
  seaPropulsorSystem.removePlayerById(event.playerId);
});

world.afterEvents.entityDie.subscribe((event) => {
  if (event.deadEntity instanceof Player) {
    depthFogSystem.resetPlayer(event.deadEntity);
    seaPropulsorSystem.removePlayerById(event.deadEntity.id);
  }
});

world.afterEvents.playerGameModeChange.subscribe((event) => {
  if (event.toGameMode === GameMode.Creative) {
    event.player.sendMessage(
      `§3${ADDON_TAG}§r Creativo activo: busca §bpelagos§r en el inventario o ejecuta §e/pelagos:kit§r para equiparte al instante.`
    );
  }
});
