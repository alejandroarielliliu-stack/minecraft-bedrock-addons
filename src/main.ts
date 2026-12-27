import { GameMode, Player, system, world } from "@minecraft/server";
import { DEPTH_ZONES, SEA_LEVEL_Y, getEffectiveDepthMeters } from "./config/zones.js";
import {
  PelagosBridge,
  type HabitatSafeContext,
  type IPart1HabitatProvider,
} from "./contracts/part1Bridge.js";
import { rollLargeDepositKyanite } from "./core/shuffle_bag.js";
import { AcuSystem } from "./systems/acu.js";
import { BaseBuilderSystem, type UnderwaterBaseRecord } from "./systems/baseBuilder.js";
import { CheckpointSystem } from "./systems/checkpoint.js";
import { registerPelagosCommands } from "./systems/commands.js";
import { DepthFogSystem } from "./systems/depthFog.js";
import { EndgameSystem } from "./systems/endgame.js";
import { FaunaSystem } from "./systems/fauna.js";
import { registerFlareComponents } from "./systems/flare.js";
import { GameModeManager } from "./systems/gameModes.js";
import { GeneratorsSystem } from "./systems/generators.js";
import { EnvironmentalHazardsSystem, sampleAmbientTemperatureC } from "./systems/hazards.js";
import { HydrodynamicsSystem } from "./systems/hydrodynamics.js";
import { KharaaSystem } from "./systems/kharaa.js";
import { registerMarineKnifeComponent } from "./systems/marineKnife.js";
import { registerOutcropComponent, spawnSeaTreaderShale } from "./systems/outcrop.js";
import { OxygenSystem } from "./systems/oxygen.js";
import { ScannerSystem } from "./systems/scanner.js";
import { SeaPropulsorSystem } from "./systems/seaPropulsor.js";
import { SolarCycleSystem } from "./systems/solarCycle.js";
import { DirectToolsSystem } from "./systems/toolsDirect.js";
import { VitalsSystem } from "./systems/vitals.js";
import { WorldEventsSystem } from "./systems/worldEvents.js";
import { WorldSpawnerSystem } from "./systems/worldSpawner.js";

const ADDON_TAG = "[PELAGOS]";

// ── Instanciación ordenada de subsistemas ─────────────────────────────────────
const gameModeManager = new GameModeManager();
const baseBuilderSystem = new BaseBuilderSystem();
const solarCycleSystem = new SolarCycleSystem();
const hazardsSystem = new EnvironmentalHazardsSystem(gameModeManager);
const kharaaSystem = new KharaaSystem(hazardsSystem);
const worldEventsSystem = new WorldEventsSystem(kharaaSystem);
hazardsSystem.setRadiationProvider(worldEventsSystem);

const hydroSystem = new HydrodynamicsSystem();
const vitalsSystem = new VitalsSystem(gameModeManager);
const oxygenSystem = new OxygenSystem({}, gameModeManager, vitalsSystem, hydroSystem);
const checkpointSystem = new CheckpointSystem(gameModeManager);
const depthFogSystem = new DepthFogSystem();
const seaPropulsorSystem = new SeaPropulsorSystem(hydroSystem);
const generatorsSystem = new GeneratorsSystem(solarCycleSystem, baseBuilderSystem, gameModeManager);
const scannerSystem = new ScannerSystem(gameModeManager, kharaaSystem);
const directToolsSystem = new DirectToolsSystem();
const faunaSystem = new FaunaSystem(gameModeManager);
const worldSpawnerSystem = new WorldSpawnerSystem(faunaSystem);
const acuSystem = new AcuSystem();
const endgameSystem = new EndgameSystem(worldEventsSystem, gameModeManager);

// ── Adaptador por defecto de BaseBuilderSystem -> PelagosBridge ───────────────
// Se registra al final (`priorityFront = false`) para que, al acoplar Parte 1
// (grafo completo de bases con integridad, inundación y Cyclops) con `priorityFront = true`,
// Parte 1 tome precedencia automáticamente sin modificar ningún sistema de Parte 2.
function toHabitatContext(base: UnderwaterBaseRecord): HabitatSafeContext {
  const stats = PelagosBridge.getPowerGrid().getBasePowerStats(base.id);
  // Si la base aún no tiene generadores instalados, mantener comportamiento seguro clásico
  // (y una vez que haya generadores conectados, respetar el nivel real de energía FIFO).
  const hasPower = stats.generatorCount === 0 ? true : stats.hasPower;
  return {
    kind: "base",
    id: base.id,
    dimensionId: base.dimensionId,
    respawnLocation: {
      x: base.origin.x + base.size.x * 0.5,
      y: base.origin.y + 1.0,
      z: base.origin.z + base.size.z * 0.5,
    },
    hasPower,
    isFlooded: false,
    isAboveWater: base.origin.y >= SEA_LEVEL_Y,
    roomClass: "multipurpose",
  };
}

const defaultBaseHabitatProvider: IPart1HabitatProvider = {
  getPlayerHabitat: (player) => {
    const base = baseBuilderSystem.isPlayerInsideBase(player);
    return base ? toHabitatContext(base) : undefined;
  },
  findHabitatAtLocation: (dimensionId, location) => {
    const base = baseBuilderSystem.findNearestBase(dimensionId, location, 24);
    return base ? toHabitatContext(base) : undefined;
  },
  getHabitatById: (habitatId) => {
    const base = baseBuilderSystem.getBaseById(habitatId);
    return base ? toHabitatContext(base) : undefined;
  },
};

PelagosBridge.registerHabitatProvider(defaultBaseHabitatProvider, false);

// ── API pública de Parte 2 expuesta a Parte 1 en `PelagosBridge` ──────────────
PelagosBridge.setPart2Api({
  getGameMode: () => gameModeManager.getMode(),
  getKharaaStage: () => kharaaSystem.getStage(),
  isKharaaCured: () => kharaaSystem.isCured(),
  getSolarIntensity: () => solarCycleSystem.getSolarIntensity(),
  isEclipseActive: () => solarCycleSystem.isEclipseActive(),
  getEffectiveDepthMeters: (y) => getEffectiveDepthMeters(y),
  getAmbientTemperatureC: (dimension, location) => sampleAmbientTemperatureC(dimension, location),
  isLocationIrradiated: (dimensionId, location) =>
    hazardsSystem.isLocationIrradiated(dimensionId, location),
  isQepActive: () => worldEventsSystem.isQepActive(),
  isBlueprintUnlocked: (player, blueprintId) =>
    scannerSystem.isBlueprintUnlocked(player, blueprintId),
  rollLargeDepositKyanite: (random) => rollLargeDepositKyanite(random),
  spawnSeaTreaderShale: (dimension, location) => spawnSeaTreaderShale(dimension, location),
  applyEmpDisable: (dimensionId, center, radius, durationTicks) =>
    PelagosBridge.broadcastEmp(dimensionId, center, radius, durationTicks, system.currentTick),
});

let initialized = false;

// ── Registro obligatorio en fase `startup` de componentes custom y comandos ───
system.beforeEvents.startup.subscribe((startupEvent) => {
  registerFlareComponents(startupEvent);
  registerMarineKnifeComponent(startupEvent);
  registerOutcropComponent(startupEvent);

  seaPropulsorSystem.registerComponent(startupEvent);
  baseBuilderSystem.registerComponents(startupEvent);
  oxygenSystem.registerComponents(startupEvent);
  checkpointSystem.registerComponents(startupEvent);
  generatorsSystem.registerComponents(startupEvent);
  scannerSystem.registerComponents(startupEvent);
  directToolsSystem.registerComponents(startupEvent);
  faunaSystem.registerComponents(startupEvent);
  kharaaSystem.registerComponents(startupEvent);
  worldEventsSystem.registerComponents(startupEvent);
  acuSystem.registerComponents(startupEvent);
  endgameSystem.registerComponents(startupEvent);

  registerPelagosCommands(startupEvent, {
    oxygen: oxygenSystem,
    depthFog: depthFogSystem,
    baseBuilder: baseBuilderSystem,
    gameModes: gameModeManager,
    vitals: vitalsSystem,
    hydro: hydroSystem,
    hazards: hazardsSystem,
    solarCycle: solarCycleSystem,
    kharaa: kharaaSystem,
    worldEvents: worldEventsSystem,
    scanner: scannerSystem,
  });
});

function bootstrapAddon(): void {
  if (initialized) {
    return;
  }
  initialized = true;

  gameModeManager.init();
  baseBuilderSystem.init();
  solarCycleSystem.init();
  hazardsSystem.init();
  kharaaSystem.init();
  worldEventsSystem.init();
  hydroSystem.init();
  vitalsSystem.init();
  oxygenSystem.init();
  checkpointSystem.init();
  depthFogSystem.init();
  seaPropulsorSystem.init();
  generatorsSystem.init();
  scannerSystem.init();
  directToolsSystem.init();
  faunaSystem.init();
  worldSpawnerSystem.init();
  acuSystem.init();
  endgameSystem.init();

  console.warn(
    `${ADDON_TAG} Parte 2 inicializada (${DEPTH_ZONES.length} capas oceánicas, modo=${gameModeManager.getMode()}, ${baseBuilderSystem.getBaseCount()} hábitat(s) cargados).`
  );
}

world.afterEvents.worldLoad.subscribe(() => {
  bootstrapAddon();
});

world.afterEvents.playerSpawn.subscribe((event) => {
  const { player, initialSpawn } = event;

  depthFogSystem.resetPlayer(player);

  if (!initialSpawn) {
    oxygenSystem.resetPlayer(player);
    vitalsSystem.resetOnRespawn(player);
    return;
  }

  player.sendMessage(
    [
      `§3${ADDON_TAG}§r Supervivencia Submarina (Parte 2) activa — Modo §b${gameModeManager.getMode()}§r.`,
      "§7O2 base 45s (+tanques hasta 225s) · Comida/Agua/Frescura · Hidrodinámica · Energía FIFO · Eventos del Mundo.",
      "§7Pruebas rápidas: §e/pelagos:kit parte2§r · §e/pelagos:kit base§r · §e/pelagos:mode§r · §e/pelagos:event§r · §e/pelagos:status§r.",
    ].join("\n")
  );
});

world.afterEvents.playerLeave.subscribe((event) => {
  depthFogSystem.removePlayerById(event.playerId);
  oxygenSystem.removePlayerById(event.playerId);
  vitalsSystem.removePlayerById(event.playerId);
  hydroSystem.removePlayerById(event.playerId);
  hazardsSystem.removePlayerById(event.playerId);
  seaPropulsorSystem.removePlayerById(event.playerId);
  scannerSystem.removePlayerById(event.playerId);
});

world.afterEvents.entityDie.subscribe((event) => {
  if (event.deadEntity instanceof Player) {
    depthFogSystem.resetPlayer(event.deadEntity);
    hydroSystem.resetPlayer(event.deadEntity);
    seaPropulsorSystem.removePlayerById(event.deadEntity.id);
    scannerSystem.removePlayerById(event.deadEntity.id);
  }
});

world.afterEvents.playerGameModeChange.subscribe((event) => {
  if (event.toGameMode === GameMode.Creative) {
    event.player.sendMessage(
      `§3${ADDON_TAG}§r Creativo activo: usa §e/pelagos:kit parte2§r o §e/pelagos:kit base§r para probar todo al instante.`
    );
  }
});
