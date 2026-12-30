import { GameMode, Player, system, world } from "@minecraft/server";
import { resolveBiomeAt } from "./config/biomes.js";
import { configureSeaLevel, DEPTH_ZONES, SEA_LEVEL_Y, getEffectiveDepthMeters } from "./config/zones.js";
import {
  PelagosBridge,
  type HabitatSafeContext,
  type IPart1HabitatProvider,
} from "./contracts/part1Bridge.js";
import { getPlayerPelagosGear } from "./core/playerContext.js";
import { rollLargeDepositKyanite } from "./core/shuffle_bag.js";
import { AcuSystem } from "./systems/acu.js";
import { AgricultureSystem } from "./systems/agriculture.js";
import { AirPipesSystem } from "./systems/airPipes.js";
import { BaseBuilderSystem, type UnderwaterBaseRecord } from "./systems/baseBuilder.js";
import { BaseGraphSystem } from "./systems/baseGraph.js";
import { BeaconSystem } from "./systems/beacons.js";
import { CheckpointSystem } from "./systems/checkpoint.js";
import { registerPelagosCommands } from "./systems/commands.js";
import { DepthFogSystem } from "./systems/depthFog.js";
import { EndgameSystem } from "./systems/endgame.js";
import { FaunaSystem } from "./systems/fauna.js";
import { FaunaExtendedSystem } from "./systems/faunaExtended.js";
import { FaunaPart1BSystem } from "./systems/faunaPart1B.js";
import { registerFlareComponents } from "./systems/flare.js";
import { FloraNodesSystem } from "./systems/floraNodes.js";
import { FurnitureSystem } from "./systems/furniture.js";
import { GameModeManager } from "./systems/gameModes.js";
import { GeneratorsSystem } from "./systems/generators.js";
import { EnvironmentalHazardsSystem, sampleAmbientTemperatureC } from "./systems/hazards.js";
import { HydrodynamicsSystem } from "./systems/hydrodynamics.js";
import { KharaaSystem } from "./systems/kharaa.js";
import { LeviathansSystem } from "./systems/leviathans.js";
import { LifepodSystem } from "./systems/lifepod.js";
import { registerMarineKnifeComponent } from "./systems/marineKnife.js";
import { registerOutcropComponent, spawnSeaTreaderShale } from "./systems/outcrop.js";
import { OxygenSystem } from "./systems/oxygen.js";
import { PdaSystem } from "./systems/pda.js";
import { PdaAlertsSystem } from "./systems/pdaAlerts.js";
import { PhysicsToolsSystem } from "./systems/physicsTools.js";
import { GraphFifoPowerGrid } from "./systems/powerGridGraph.js";
import { ProgressionSystem } from "./systems/progression.js";
import { RadioSystem } from "./systems/radio.js";
import { ScannerSystem } from "./systems/scanner.js";
import { ScannerRoomSystem } from "./systems/scannerRoom.js";
import { SeaPropulsorSystem } from "./systems/seaPropulsor.js";
import { SolarCycleSystem } from "./systems/solarCycle.js";
import { CraftingStationsSystem } from "./systems/stations.js";
import { SupportToolsSystem } from "./systems/supportTools.js";
import { DirectToolsSystem } from "./systems/toolsDirect.js";
import { VehiclesSystem } from "./systems/vehicles.js";
import { VitalsSystem } from "./systems/vitals.js";
import { WorldEventsSystem } from "./systems/worldEvents.js";
import { WorldPropsSystem } from "./systems/worldProps.js";
import { WorldSpawnerSystem } from "./systems/worldSpawner.js";

const ADDON_TAG = "[PELAGOS]";

// ── Instanciación ordenada (Parte 1A + Parte 2 + Bloques 3 y 4) ───────────────
const gameModeManager = new GameModeManager();
const baseBuilderSystem = new BaseBuilderSystem();
const baseGraphSystem = new BaseGraphSystem(gameModeManager);
const graphPowerGrid = new GraphFifoPowerGrid(baseGraphSystem);

const solarCycleSystem = new SolarCycleSystem();
const hazardsSystem = new EnvironmentalHazardsSystem(gameModeManager);
const kharaaSystem = new KharaaSystem(hazardsSystem);
const worldEventsSystem = new WorldEventsSystem(kharaaSystem);
hazardsSystem.setRadiationProvider(worldEventsSystem);

const hydroSystem = new HydrodynamicsSystem();
const vitalsSystem = new VitalsSystem(gameModeManager);
const oxygenSystem = new OxygenSystem({}, gameModeManager, vitalsSystem, hydroSystem);
vitalsSystem.setOxygenGainCallback((player, seconds) => {
  oxygenSystem.addOxygenSeconds(player, seconds);
});

const checkpointSystem = new CheckpointSystem(gameModeManager);
const depthFogSystem = new DepthFogSystem();
const seaPropulsorSystem = new SeaPropulsorSystem(hydroSystem);
const generatorsSystem = new GeneratorsSystem(solarCycleSystem, baseBuilderSystem, gameModeManager);
const scannerSystem = new ScannerSystem(gameModeManager, kharaaSystem);
const directToolsSystem = new DirectToolsSystem();
const faunaSystem = new FaunaSystem(gameModeManager);
const acuSystem = new AcuSystem();
const endgameSystem = new EndgameSystem(worldEventsSystem, gameModeManager);

// ── Bloque 3 (PDA, Loop, Agricultura, Muebles, Herramientas) ──────────────────
const beaconSystem = new BeaconSystem();
const radioSystem = new RadioSystem(beaconSystem, worldEventsSystem, gameModeManager);
const lifepodSystem = new LifepodSystem(beaconSystem);
const craftingStationsSystem = new CraftingStationsSystem(gameModeManager, radioSystem);
const agricultureSystem = new AgricultureSystem(oxygenSystem);
const furnitureSystem = new FurnitureSystem(
  vitalsSystem,
  solarCycleSystem,
  baseBuilderSystem,
  gameModeManager
);
const supportToolsSystem = new SupportToolsSystem(gameModeManager);
const pdaSystem = new PdaSystem({
  scanner: scannerSystem,
  beacons: beaconSystem,
  radio: radioSystem,
  gameModes: gameModeManager,
  kharaa: kharaaSystem,
  worldEvents: worldEventsSystem,
  hazards: hazardsSystem,
  solarCycle: solarCycleSystem,
  oxygen: oxygenSystem,
  vitals: vitalsSystem,
});

// ── Bloque 4 (Fauna restante, Tuberías de Aire, Progresión, 22 Biomas) ────────
const faunaExtendedSystem = new FaunaExtendedSystem(gameModeManager, vitalsSystem);
const airPipesSystem = new AirPipesSystem(oxygenSystem);
const floraNodesSystem = new FloraNodesSystem(oxygenSystem);
const worldPropsSystem = new WorldPropsSystem();
const progressionSystem = new ProgressionSystem(scannerSystem, gameModeManager);
const pdaAlertsSystem = new PdaAlertsSystem(gameModeManager, hazardsSystem, radioSystem);
const worldSpawnerSystem = new WorldSpawnerSystem(
  faunaSystem,
  faunaExtendedSystem,
  progressionSystem,
  floraNodesSystem
);

// ── Parte 1A (Sala de Escáner + 2 Drones + Estasis/Propulsión/Repulsión) ──────
const scannerRoomSystem = new ScannerRoomSystem(baseGraphSystem, gameModeManager);
const physicsToolsSystem = new PhysicsToolsSystem(gameModeManager);

// ── Parte 1B (IA acoplada a sistemas + Leviatanes persistentes y Void) ────────
const faunaPart1BSystem = new FaunaPart1BSystem(gameModeManager);
const leviathansSystem = new LeviathansSystem(gameModeManager);

// ── Parte 1C (Vehículos: Seamoth, P.R.A.W.N. + 4 Brazos, Cyclops + Interior + 3 Cámaras, MVB)
const vehiclesSystem = new VehiclesSystem(gameModeManager, supportToolsSystem);

// HUD compacto: brújula + baliza + Chip HUD Sala de Escáner + estado vehículo + sentado (preserva `O2:<10 glifos>`)
oxygenSystem.setHudSuffixProvider((player) => {
  const gear = getPlayerPelagosGear(player);
  const beaconText = beaconSystem.getHudBeaconSnippet(player, gear.hasCompass);
  const scannerPing = scannerRoomSystem.getHudScannerPing(player);
  const vehicleBadge = vehiclesSystem.getHudVehicleSnippet(player);
  const seatText = vitalsSystem.isPlayerSeated(player.id) ? " §a[Sentado: F/W pausa]" : "";
  return `${vehicleBadge}${beaconText}${scannerPing}${seatText}`;
});

// ── Adaptador legado de BaseBuilderSystem (respaldo detrás de BaseGraphSystem) ─
function toHabitatContext(base: UnderwaterBaseRecord): HabitatSafeContext {
  const stats = PelagosBridge.getPowerGrid().getBasePowerStats(base.id);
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

// ── API pública expuesta en `PelagosBridge` ───────────────────────────────────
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
  getBiomeIdAt: (_dimensionId, location, playerId) =>
    resolveBiomeAt(location, getEffectiveDepthMeters(location.y), playerId).id,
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

  // Bloque 3
  beaconSystem.registerComponents(startupEvent);
  radioSystem.registerComponents(startupEvent);
  lifepodSystem.registerComponents(startupEvent);
  pdaSystem.registerComponents(startupEvent);
  craftingStationsSystem.registerComponents(startupEvent);
  agricultureSystem.registerComponents(startupEvent);
  furnitureSystem.registerComponents(startupEvent);
  supportToolsSystem.registerComponents(startupEvent);

  // Bloque 4 + Flora Física 3D y Props del Mundo
  faunaExtendedSystem.registerComponents(startupEvent);
  airPipesSystem.registerComponents(startupEvent);
  floraNodesSystem.registerComponents(startupEvent);
  worldPropsSystem.registerComponents(startupEvent);
  progressionSystem.registerComponents(startupEvent);

  // Parte 1A + 1C
  baseGraphSystem.registerComponents(startupEvent);
  graphPowerGrid.registerComponents(startupEvent);
  scannerRoomSystem.registerComponents(startupEvent);
  physicsToolsSystem.registerComponents(startupEvent);
  vehiclesSystem.registerComponents(startupEvent);

  registerPelagosCommands(startupEvent, {
    oxygen: oxygenSystem,
    depthFog: depthFogSystem,
    baseBuilder: baseBuilderSystem,
    baseGraph: baseGraphSystem,
    powerGrid: graphPowerGrid,
    gameModes: gameModeManager,
    vitals: vitalsSystem,
    hydro: hydroSystem,
    hazards: hazardsSystem,
    solarCycle: solarCycleSystem,
    kharaa: kharaaSystem,
    worldEvents: worldEventsSystem,
    scanner: scannerSystem,
    beacons: beaconSystem,
    radio: radioSystem,
    lifepod: lifepodSystem,
    pda: pdaSystem,
    leviathans: leviathansSystem,
  });
});

function bootstrapAddon(): void {
  if (initialized) {
    return;
  }
  configureSeaLevel(world.getDefaultSpawnLocation());
  initialized = true;

  // Orden topológico: Grafo de Bases (priorityFront=true) -> Red Eléctrica FIFO -> Generadores
  gameModeManager.init();
  baseGraphSystem.init();
  graphPowerGrid.init();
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
  acuSystem.init();
  endgameSystem.init();

  // Bloque 3
  beaconSystem.init();
  radioSystem.init();
  lifepodSystem.init();
  agricultureSystem.init();
  furnitureSystem.init();
  supportToolsSystem.init();

  // Bloque 4 + Flora Física 3D y Props del Mundo
  faunaExtendedSystem.init();
  airPipesSystem.init();
  floraNodesSystem.init();
  worldPropsSystem.init();
  progressionSystem.init();
  pdaAlertsSystem.init();
  worldSpawnerSystem.init();

  // Parte 1A
  scannerRoomSystem.init();
  physicsToolsSystem.init();

  // Parte 1B + 1C
  faunaPart1BSystem.init();
  leviathansSystem.init();
  vehiclesSystem.init();

  const levSummary = leviathansSystem.getRosterSummary();
  console.warn(
    `${ADDON_TAG} Parte 1A+1B+1C + Parte 2 + Bloques 3 y 4 inicializados (mar Y=${SEA_LEVEL_Y}, ${DEPTH_ZONES.length} capas, 22 biomas, ${baseGraphSystem.getAllGraphs().length} grafo(s), Leviatanes fijos ${levSummary.reaper.alive}/${levSummary.ghostTotal.alive}/${levSummary.seaDragon.alive}, Vehículos activos).`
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
      `§3${ADDON_TAG}§r Parte 1A+1B+1C (Vehículos) + Supervivencia + 22 Biomas activos — Modo §b${gameModeManager.getMode()}§r.`,
      "§7Pruebas rápidas: §e/pelagos:kit parte1c§r · §e/pelagos:kit parte1b§r · §e/pelagos:kit parte1a§r · §e/pelagos:leviathan status§r.",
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
  furnitureSystem.removePlayerById(event.playerId);
  supportToolsSystem.removePlayerById(event.playerId);
  pdaAlertsSystem.removePlayerById(event.playerId);
  scannerRoomSystem.removePlayerById(event.playerId);
  physicsToolsSystem.removePlayerById(event.playerId);
  faunaPart1BSystem.removePlayerById(event.playerId);
  leviathansSystem.removePlayerById(event.playerId);
  vehiclesSystem.removePlayerById(event.playerId);
});

world.afterEvents.entityDie.subscribe((event) => {
  if (event.deadEntity instanceof Player) {
    depthFogSystem.resetPlayer(event.deadEntity);
    hydroSystem.resetPlayer(event.deadEntity);
    furnitureSystem.removePlayerById(event.deadEntity.id);
    supportToolsSystem.removePlayerById(event.deadEntity.id);
    seaPropulsorSystem.removePlayerById(event.deadEntity.id);
    scannerSystem.removePlayerById(event.deadEntity.id);
    scannerRoomSystem.removePlayerById(event.deadEntity.id);
    physicsToolsSystem.removePlayerById(event.deadEntity.id);
    faunaPart1BSystem.removePlayerById(event.deadEntity.id);
    vehiclesSystem.removePlayerById(event.deadEntity.id);
  }
});

world.afterEvents.playerGameModeChange.subscribe((event) => {
  if (event.toGameMode === GameMode.Creative) {
    event.player.sendMessage(
      `§3${ADDON_TAG}§r Creativo activo: usa §e/pelagos:kit parte1b§r, §e/pelagos:leviathan status§r o §e/pelagos:kit parte1a§r.`
    );
  }
});
