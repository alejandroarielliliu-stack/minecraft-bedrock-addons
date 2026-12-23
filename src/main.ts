import { GameMode, Player, system, world } from "@minecraft/server";
import { DEPTH_ZONES } from "./config/zones.js";
import { BaseBuilderSystem } from "./systems/baseBuilder.js";
import { registerPelagosCommands } from "./systems/commands.js";
import { registerFlareComponents } from "./systems/flare.js";
import { OxygenSystem } from "./systems/oxygen.js";
import { PressureSystem } from "./systems/pressure.js";

const ADDON_TAG = "[PELAGOS v1.0]";

const pressureSystem = new PressureSystem();
const oxygenSystem = new OxygenSystem({}, pressureSystem);
const baseBuilderSystem = new BaseBuilderSystem();

let initialized = false;

// Registro obligatorio en fase `startup` de componentes custom y comandos
system.beforeEvents.startup.subscribe((startupEvent) => {
  registerFlareComponents(startupEvent);
  registerPelagosCommands(startupEvent, oxygenSystem, pressureSystem);
});

function bootstrapAddon(): void {
  if (initialized) {
    return;
  }
  initialized = true;

  pressureSystem.init();
  oxygenSystem.init();
  baseBuilderSystem.init();

  console.warn(
    `${ADDON_TAG} Sistemas inicializados (${DEPTH_ZONES.length} capas oceánicas calibradas).`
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
      `§3${ADDON_TAG}§r Prototipo Hito 1 activo.`,
      "§7Capas oceánicas: §bZona 1 (Y=62..42)§7 · §9Zona 2 (Y=41..25)§7 · §4Presión Crítica (Y≤24)",
      "§7Pruebas rápidas: usa §e/pelagos:kit§r (equipar Mk1), §e/pelagos:kit clear§r (sin equipo) o §e/pelagos:status§r.",
    ].join("\n")
  );
});

world.afterEvents.playerLeave.subscribe((event) => {
  pressureSystem.removePlayerById(event.playerId);
  oxygenSystem.removePlayerById(event.playerId);
});

world.afterEvents.entityDie.subscribe((event) => {
  if (event.deadEntity instanceof Player) {
    pressureSystem.resetPlayer(event.deadEntity);
  }
});

world.afterEvents.playerGameModeChange.subscribe((event) => {
  if (event.toGameMode === GameMode.Creative) {
    event.player.sendMessage(
      `§3${ADDON_TAG}§r Creativo activo: busca §bpelagos§r en el inventario o ejecuta §e/pelagos:kit§r para equiparte al instante.`
    );
  }
});
