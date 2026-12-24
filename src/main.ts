import { GameMode, Player, system, world } from "@minecraft/server";
import { DEPTH_ZONES } from "./config/zones.js";
import { BaseBuilderSystem } from "./systems/baseBuilder.js";
import { registerPelagosCommands } from "./systems/commands.js";
import { registerFlareComponents } from "./systems/flare.js";
import { registerMarineKnifeComponent } from "./systems/marineKnife.js";
import { OceanNodeSystem, registerOceanNodeComponents } from "./systems/oceanNodes.js";
import { OxygenSystem } from "./systems/oxygen.js";
import { PressureSystem } from "./systems/pressure.js";
import { SeaPropulsorSystem } from "./systems/seaPropulsor.js";

const ADDON_TAG = "[PELAGOS v1.0]";

const baseBuilderSystem = new BaseBuilderSystem();
const pressureSystem = new PressureSystem({}, baseBuilderSystem);
const oxygenSystem = new OxygenSystem({}, pressureSystem, baseBuilderSystem);
const oceanNodeSystem = new OceanNodeSystem();
const seaPropulsorSystem = new SeaPropulsorSystem();

let initialized = false;

// Registro obligatorio en fase `startup` de componentes custom y comandos
system.beforeEvents.startup.subscribe((startupEvent) => {
  registerFlareComponents(startupEvent);
  registerOceanNodeComponents(startupEvent);
  registerMarineKnifeComponent(startupEvent);
  seaPropulsorSystem.registerComponent(startupEvent);
  baseBuilderSystem.registerComponents(startupEvent);
  registerPelagosCommands(startupEvent, oxygenSystem, pressureSystem, baseBuilderSystem);
});

function bootstrapAddon(): void {
  if (initialized) {
    return;
  }
  initialized = true;

  baseBuilderSystem.init();
  pressureSystem.init();
  oxygenSystem.init();
  oceanNodeSystem.init();
  seaPropulsorSystem.init();

  console.warn(
    `${ADDON_TAG} Sistemas inicializados (${DEPTH_ZONES.length} capas oceánicas, nodos marinos, impulsor y ${baseBuilderSystem.getBaseCount()} hábitat(s) cargados).`
  );
}

world.afterEvents.worldLoad.subscribe(() => {
  bootstrapAddon();
});

world.afterEvents.playerSpawn.subscribe((event) => {
  const { player, initialSpawn } = event;

  // Limpiar niebla residual de sesiones previas o muertes bajo el agua
  pressureSystem.resetPlayer(player);

  if (!initialSpawn) {
    // Al reaparecer tras morir, restaurar oxígeno al máximo
    oxygenSystem.resetPlayer(player);
    return;
  }

  player.sendMessage(
    [
      `§3${ADDON_TAG}§r Supervivencia submarina activa.`,
      "§7Capas oceánicas: §bZona 1 (Y=62..42)§7 · §9Zona 2 (Y=41..25)§7 · §4Presión Crítica (Y≤24)",
      "§7Pruebas rápidas: usa §e/pelagos:kit§r (equipo + impulsor + constructor), §e/pelagos:kit clear§r o §e/pelagos:status§r.",
    ].join("\n")
  );
});

world.afterEvents.playerLeave.subscribe((event) => {
  pressureSystem.removePlayerById(event.playerId);
  oxygenSystem.removePlayerById(event.playerId);
  seaPropulsorSystem.removePlayerById(event.playerId);
});

world.afterEvents.entityDie.subscribe((event) => {
  if (event.deadEntity instanceof Player) {
    pressureSystem.resetPlayer(event.deadEntity);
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
