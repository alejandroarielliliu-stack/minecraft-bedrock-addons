import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url))).replace(/\\/g, "/");
const BP = path.join(ROOT, "packs/behavior_pack");
const RP = path.join(ROOT, "packs/resource_pack");
const OUT_BUNDLE = path.join(os.tmpdir(), "pelagos_verify_all_bundle.mjs");

const stubPlugin = {
  name: "bedrock-stub",
  setup(b) {
    b.onResolve({ filter: /^@minecraft\/(server|server-ui)$/ }, (args) => ({
      path: args.path,
      namespace: "mc-stub",
    }));
    b.onLoad({ filter: /.*/, namespace: "mc-stub" }, () => ({
      contents: `
        export const world = {
          getDynamicProperty: () => undefined,
          setDynamicProperty: () => {},
          setTimeOfDay: () => {},
          getAllPlayers: () => [],
          sendMessage: () => {},
          afterEvents: {
            worldLoad: { subscribe: () => {} },
            playerSpawn: { subscribe: () => {} },
            playerLeave: { subscribe: () => {} },
            entityDie: { subscribe: () => {} },
            entityHurt: { subscribe: () => {} },
            entityHitEntity: { subscribe: () => {} },
            playerGameModeChange: { subscribe: () => {} },
            itemCompleteUse: { subscribe: () => {}, unsubscribe: () => {} },
            playerInteractWithEntity: { subscribe: () => {} },
          },
        };
        export const system = {
          currentTick: 0,
          runInterval: () => 1,
          clearRun: () => {},
          run: (fn) => fn(),
          beforeEvents: { startup: { subscribe: () => {} } },
        };
        export class Player {}
        export class ItemStack { constructor(id, amt = 1) { this.typeId = id; this.amount = amt; } }
        export const GameMode = { Survival: "survival", Creative: "creative", Adventure: "adventure", Spectator: "spectator" };
        export const EquipmentSlot = { Head: "Head", Chest: "Chest", Legs: "Legs", Feet: "Feet", Mainhand: "Mainhand", Offhand: "Offhand" };
        export const EntityComponentTypes = { Health: "health", Inventory: "inventory", Equippable: "equippable", UnderwaterMovement: "underwater_movement", Item: "item", Rideable: "rideable", Riding: "riding" };
        export const InputButton = { Jump: "Jump", Sneak: "Sneak" };
        export const ButtonState = { Pressed: "Pressed", Released: "Released" };
        export const ItemComponentTypes = { Durability: "durability" };
        export const EntityDamageCause = { drowning: "drowning", fire: "fire", magic: "magic", acid: "acid", entityExplosion: "entityExplosion", starve: "starve", entityAttack: "entityAttack", lightning: "lightning", projectile: "projectile" };
        export const StructureRotation = { None: "None" };
        export const CommandPermissionLevel = { Any: 0 };
        export const CustomCommandParamType = { Enum: 0 };
        export const CustomCommandStatus = { Success: 0, Failure: 1 };
        export class ActionFormData { title() { return this; } body() { return this; } button() { return this; } async show() { return { canceled: true }; } }
        export class ModalFormData { title() { return this; } textField() { return this; } dropdown() { return this; } toggle() { return this; } async show() { return { canceled: true }; } }
      `,
      loader: "js",
    }));
  },
};

const entrySource = `
// Parte 2 exports
export { getOxygenDrainMultiplierForDepth, getEffectiveDepthMeters } from "${ROOT}/src/config/zones.ts";
export { computeMaxOxygenSeconds } from "${ROOT}/src/systems/oxygen.ts";
export { VITALS_CONSTANTS, stepVitalsTick, computeItemFreshnessRatio } from "${ROOT}/src/systems/vitals.ts";
export { EDIBLE_FISH_SPECS, CONSUMABLE_BY_ID, getBioreactorEnergyForItem } from "${ROOT}/src/config/consumables.ts";
export { partitionDeathInventory } from "${ROOT}/src/systems/checkpoint.ts";
export { HYDRO_SPEED, computeCompositeSpeedMps } from "${ROOT}/src/systems/hydrodynamics.ts";
export { computeSolarFactor, computeNextDawnSeconds } from "${ROOT}/src/systems/solarCycle.ts";
export { computeSolarPanelEpm, computeThermalPlantEpm } from "${ROOT}/src/systems/generators.ts";
export { DefaultFifoPowerGrid, PelagosBridge } from "${ROOT}/src/contracts/part1Bridge.ts";
export { OUTCROPS } from "${ROOT}/src/config/outcrop_config.ts";
export { drawWeightedShuffleBag, rollLargeDepositKyanite } from "${ROOT}/src/core/shuffle_bag.ts";
export { OXYGEN_TANK_UHC_ITEM_ID } from "${ROOT}/src/config/gear.ts";

// Bloque 3 exports
export { PLANT_CROPS, PLANT_BY_ID } from "${ROOT}/src/config/agriculture.ts";
export { ACU_EGGS, ACU_EGG_BY_ITEM_ID } from "${ROOT}/src/config/acuEggs.ts";
export { REFERENCE_POIS, RADIO_MILESTONES, scaleReferenceCoord } from "${ROOT}/src/config/radioCatalog.ts";
export { PELAGOS_RECIPES, PELAGOS_RECIPE_BY_ID, evaluateRecipeProgress } from "${ROOT}/src/config/recipesCatalog.ts";
export { LIFEPOD_STARTER_SUPPLIES, MEDKIT_MIN_INTERVAL_SECONDS, MEDKIT_MAX_INTERVAL_SECONDS, stepMedkitFabricator } from "${ROOT}/src/systems/lifepod.ts";
export { getCompassHeading } from "${ROOT}/src/systems/beacons.ts";
export { togglePinnedRecipeId, MAX_PINNED_RECIPES } from "${ROOT}/src/systems/pda.ts";
export { stepCropSlot } from "${ROOT}/src/systems/agriculture.ts";
export { transferChargerEnergyOneToOne, LOCKER_SLOT_CAPACITIES } from "${ROOT}/src/systems/furniture.ts";
export { computeThermobladeDamage, STILLSUIT_INTERVAL_SECONDS } from "${ROOT}/src/systems/supportTools.ts";

// Bloque 4 exports
export { PELAGOS_BIOMES, PELAGOS_BIOME_BY_ID, resolveBiomeAt, getBiomeAmbientTemperatureC } from "${ROOT}/src/config/biomes.ts";
export { FAUNA_DAMAGE, computeTigerPlantThornDamage, computeAmpeelDamage, rollGasPodFuseSeconds } from "${ROOT}/src/systems/faunaExtended.ts";
export { evaluateAirPipeNetwork, PIPE_OXYGEN_RADIUS_BLOCKS } from "${ROOT}/src/systems/airPipes.ts";
export { evaluatePedestalUnlock, requiredTabletItemForColor } from "${ROOT}/src/systems/progression.ts";
export { shouldEmitPdaAlert } from "${ROOT}/src/systems/pdaAlerts.ts";

// Parte 1A exports
export { BASE_STRUCTURAL_PIECES, BASE_PIECE_BY_BLOCK_ID } from "${ROOT}/src/config/basePieces.ts";
export {
  BASE_INITIAL_INTEGRITY,
  computeDepthIntegrityFactor,
  computePieceIntegrityDelta,
  evaluateAllBaseGraphs,
  evaluateDeconstructGuard,
} from "${ROOT}/src/systems/baseGraph.ts";
export {
  TRANSMITTER_MAX_HOP_METERS,
  TRANSMITTER_ENDPOINT_MAX_METERS,
  evaluateTransmitterNetwork,
  GraphFifoPowerGrid,
} from "${ROOT}/src/systems/powerGridGraph.ts";
export { computeScannerRoomParams } from "${ROOT}/src/systems/scannerRoom.ts";
export {
  computeStasisBubbleParams,
  canStasisFreezeEntity,
  canPropulsionCannonGrab,
} from "${ROOT}/src/systems/physicsTools.ts";

// Parte 1B exports
export {
  CRABSQUID_ENTITY_ID,
  WARPER_ENTITY_ID,
  LAVA_LARVA_ENTITY_ID,
  MESMER_ENTITY_ID,
  CRABSQUID_EMP_RADIUS_M,
  CRABSQUID_EMP_DURATION_MS,
  CRABSQUID_BITE_DAMAGE,
  LAVA_LARVA_DRAIN_E_PER_SECOND,
  LAVA_LARVA_ELECTRIC_MULTIPLIER,
  CYCLOPS_LARVA_MAX_SOCKETS,
  PRAWN_LARVA_MAX_SOCKETS,
  MESMER_BITE_DAMAGE,
  getCrabsquidEmpCooldownSeconds,
  stepCrabsquidDamageFlee,
  triggerCrabsquidEmpPulse,
  computeWarperCombatProfile,
  shouldWarperEvadeOnHit,
  resolveWarperTeleportImpact,
  getMaxLavaLarvaSockets,
  computeLavaLarvaIncomingDamage,
  computeLavaLarvaEnergyDrain,
  isLookingAtTarget,
  computeYawPitchToTarget,
} from "${ROOT}/src/systems/faunaPart1B.ts";
export {
  REAPER_LEVIATHAN_ENTITY_ID,
  GHOST_LEVIATHAN_ADULT_ENTITY_ID,
  GHOST_LEVIATHAN_JUVENILE_ENTITY_ID,
  SEA_DRAGON_LEVIATHAN_ENTITY_ID,
  SEA_TREADER_ENTITY_ID,
  GHOST_ADULT_DAMAGE,
  GHOST_JUVENILE_DAMAGE,
  VOID_FIRST_SPAWN_SECONDS,
  VOID_REINFORCE_MIN_SECONDS,
  VOID_REINFORCE_MAX_SECONDS,
  VOID_MAX_ACTIVE_GHOSTS,
  SEA_DRAGON_BITE_DAMAGE,
  SEA_DRAGON_FIREBALL_CYCLOPS_DAMAGE,
  SEA_TREADER_KICK_DAMAGE,
  createDefaultFixedLeviathanRoster,
  summarizeFixedRoster,
  selectLeviathanTarget,
  canReaperDetectPlayer,
  computeReaperPlayerAttack,
  rollReaperVehicleGrabDamagePercent,
  isVoidBiomeId,
  createVoidSpawnerState,
  stepVoidGhostSpawner,
  computeSeaDragonAttack,
  isPlayerInFrontOfSeaTreader,
  LeviathansSystem,
} from "${ROOT}/src/systems/leviathans.ts";

// Cierre de Spawns, Flora Física 3D y Props exports
export {
  TAMED_FAUNA_TAG,
  speciesToEntityId,
  resolveAcuReleaseAction,
} from "${ROOT}/src/systems/acu.ts";
export {
  PHYSICAL_FLORA_NODE_IDS,
  FLORA_NODE_SPECS,
  resolveFloraNodeHarvest,
} from "${ROOT}/src/systems/floraNodes.ts";
export {
  PART1B_FAUNA_SPAWN_RULES,
} from "${ROOT}/src/systems/worldSpawner.ts";
export {
  LIFEPOD_VISUAL_ENTITY_ID,
} from "${ROOT}/src/systems/lifepod.ts";
export {
  NEPTUNE_ROCKET_ENTITY_ID,
  neptuneStageToVisualEvent,
} from "${ROOT}/src/systems/endgame.ts";
export {
  SUPPLY_CRATE_BLOCK_ID,
  TIME_CAPSULE_BLOCK_ID,
  LIGHT_STICK_BLOCK_ID,
  DESK_BLOCK_ID,
  TRASH_CAN_BLOCK_ID,
  rollSupplyCrateLoot,
  rollTimeCapsuleReward,
} from "${ROOT}/src/systems/worldProps.ts";

// Parte 1C Vehículos exports
export {
  SEAMOTH_ENTITY_ID,
  PRAWN_ENTITY_ID,
  CYCLOPS_ENTITY_ID,
  MVB_ENTITY_ID,
  MVB_RECIPES,
  VEHICLE_BASE_STATS,
  VEHICLE_UPGRADES,
  PRAWN_CLAW_DAMAGE,
  PRAWN_GRAPPLE_MAX_RANGE_M,
  PRAWN_TORPEDO_MAX_PER_ARM,
  SEAMOTH_DEPTH_MK1_ID,
  SEAMOTH_DEPTH_MK2_ID,
  SEAMOTH_DEPTH_MK3_ID,
  PRAWN_DEPTH_MK1_ID,
  PRAWN_DEPTH_MK2_ID,
  CYCLOPS_DEPTH_MK1_ID,
  CYCLOPS_DEPTH_MK2_ID,
  CYCLOPS_DEPTH_MK3_ID,
  VEHICLE_HULL_REINFORCEMENT_ID,
  PRAWN_DRILL_ARM_ITEM_ID,
  PRAWN_GRAPPLE_ARM_ITEM_ID,
  PRAWN_PROPULSION_ARM_ITEM_ID,
  PRAWN_TORPEDO_ARM_ITEM_ID,
  computeVehicleCrushDepthMeters,
  computeCrushDamagePerSecond,
  computeVehicleMaxEnergy,
  computeHullCollisionDamage,
  computeCyclopsNoiseRadius,
  computeCyclopsEnergyRatePerSecond,
  applyCyclopsHullDamage,
  getCyclopsInteriorOrigin,
  computeCyclopsCameraWorldTransform,
  itemIdToPrawnArm,
  prawnArmToItemId,
} from "${ROOT}/src/config/vehicles.ts";
export { VehiclesSystem } from "${ROOT}/src/systems/vehicles.ts";
`;

await build({
  stdin: { contents: entrySource, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: OUT_BUNDLE,
  plugins: [stubPlugin],
});

const mod = await import(pathToFileURL(OUT_BUNDLE).href);

// ============================================================================
// PART A — ALL PARTE 2 TESTS (must remain 100% green)
// ============================================================================
assert.equal(mod.computeMaxOxygenSeconds(0), 45);
assert.equal(mod.computeMaxOxygenSeconds(30), 75);
assert.equal(mod.computeMaxOxygenSeconds(90), 135);
assert.equal(mod.computeMaxOxygenSeconds(180), 225);
assert.equal(mod.computeMaxOxygenSeconds(500), 225);
assert.equal(mod.getOxygenDrainMultiplierForDepth(0, false), 1.0);
assert.equal(mod.getOxygenDrainMultiplierForDepth(99, false), 1.0);
assert.equal(mod.getOxygenDrainMultiplierForDepth(100, false), 1.5);
assert.equal(mod.getOxygenDrainMultiplierForDepth(199, false), 2.0);
assert.equal(mod.getOxygenDrainMultiplierForDepth(200, false), 3.0);
assert.equal(mod.getOxygenDrainMultiplierForDepth(500, true), 1.0);

const after42Min = mod.stepVitalsTick(100, 100, 42 * 60);
assert.ok(Math.abs(after42Min.food) < 1e-6);
const after33Min = mod.stepVitalsTick(100, 100, 2000);
assert.ok(Math.abs(after33Min.water) < 1e-6);
assert.equal(mod.computeItemFreshnessRatio(0, 1000, 100), 0.5);

const part = mod.partitionDeathInventory(
  [
    { typeId: "pelagos:scanner", amount: 1 },
    { typeId: "pelagos:purple_tablet", amount: 1 },
    { typeId: "pelagos:titanium", amount: 5 },
    { typeId: "pelagos:kyanite", amount: 2 },
  ],
  { "pelagos:titanium": 2 },
  () => 0.0
);
const keptMap = Object.fromEntries(part.kept.map((e) => [e.typeId, e.amount]));
const lostMap = Object.fromEntries(part.lost.map((e) => [e.typeId, e.amount]));
assert.equal(keptMap["pelagos:titanium"], 3);
assert.equal(lostMap["pelagos:titanium"], 2);
assert.equal(lostMap["pelagos:kyanite"], 2);

const baseSwim = {
  inWater: true,
  atSurface: false,
  isSprinting: false,
  finsDeltaMps: 0,
  equippedTankDeltaMps: 0,
  extraUhcInInventory: 0,
  holdingSeaglide: false,
  holdingPenaltyTool: false,
  hasReinforcedSuit: false,
};
assert.equal(mod.computeCompositeSpeedMps(baseSwim), 5.75);
assert.equal(mod.computeCompositeSpeedMps({ ...baseSwim, atSurface: true }), 6.15);
assert.equal(mod.computeCompositeSpeedMps({ ...baseSwim, holdingSeaglide: true }), 11.0);
assert.equal(
  mod.computeCompositeSpeedMps({
    ...baseSwim,
    holdingSeaglide: true,
    equippedTankId: mod.OXYGEN_TANK_UHC_ITEM_ID,
  }),
  10.8
);
assert.equal(
  mod.computeCompositeSpeedMps({ ...baseSwim, holdingSeaglide: true, hasReinforcedSuit: true }),
  10.55
);

assert.equal(mod.computeSolarPanelEpm(0, 1), 15.3);
assert.equal(mod.computeSolarPanelEpm(45, 1), 12);
assert.equal(mod.computeSolarPanelEpm(100, 1), 9);
assert.equal(mod.computeSolarPanelEpm(150, 1), 6);
assert.equal(mod.computeSolarPanelEpm(200, 1), 3);
assert.equal(mod.computeSolarPanelEpm(201, 1), 0);
assert.equal(mod.computeThermalPlantEpm(25), 0);
assert.equal(mod.computeThermalPlantEpm(50), 33);
assert.equal(mod.computeThermalPlantEpm(100), 99);

function runFullBag(outcropId, expectedTotal, expectedCounts) {
  const cfg = mod.OUTCROPS.get(outcropId);
  let state = undefined;
  const counts = {};
  for (let i = 0; i < expectedTotal; i++) {
    const res = mod.drawWeightedShuffleBag(state, cfg.weightedBag, Math.random, cfg.nestedSubBag === true);
    state = res.remaining;
    counts[res.itemId] = (counts[res.itemId] ?? 0) + 1;
  }
  assert.deepEqual(counts, expectedCounts);
}
runFullBag("pelagos:limestone_outcrop", 2, { "pelagos:titanium": 1, "minecraft:raw_copper": 1 });
runFullBag("pelagos:sandstone_outcrop", 8, { "pelagos:lead": 3, "pelagos:silver": 3, "minecraft:raw_gold": 2 });
runFullBag("pelagos:shale_outcrop", 200, { "minecraft:raw_gold": 60, "minecraft:diamond": 77, "pelagos:lithium": 63 });
runFullBag("pelagos:reefback_barnacle", 10, { "minecraft:raw_copper": 9, "pelagos:silver": 1 });

// ============================================================================
// PART B — BLOQUE 3 TESTS (§1..§5)
// ============================================================================

// §3.1 — Exact 14 edible fish (raw/cooked/cured + freshness + Bio + Bladderfish +15 O2)
assert.equal(mod.EDIBLE_FISH_SPECS.length, 14, "Must have exactly 14 edible fish");
const expectedFishTable = [
  ["reginald", 25, -10, 44, 4, 44, -2, 490],
  ["peeper", 20, -15, 32, 5, 32, -2, 420],
  ["oculus", 11, -7, 30, 2, 30, -2, 630],
  ["hoverfish", 13, -9, 23, 3, 23, -2, 350],
  ["spadefish", 13, -6, 23, 3, 23, -2, 420],
  ["hoopfish", 12, -6, 23, 3, 23, -2, 280],
  ["spinefish", 7, -1, 23, 3, 23, -2, 280],
  ["boomerang", 12, -8, 21, 3, 21, -2, 280],
  ["holefish", 8, -5, 21, 3, 21, -2, 280],
  ["magmarang", 12, -3, 20, 3, 21, -2, 280],
  ["eyeye", 10, 0, 18, 10, 18, -2, 420],
  ["red_eyeye", 10, 0, 18, 9, 18, -2, 420],
  ["bladderfish", 9, -4, 16, 4, 16, -2, 210],
  ["garryfish", 4, -3, 13, 5, 13, -2, 420],
];
for (const [slug, rF, rW, cF, cW, sF, sW, bio] of expectedFishTable) {
  const raw = mod.CONSUMABLE_BY_ID.get(`pelagos:live_${slug}`);
  const cooked = mod.CONSUMABLE_BY_ID.get(`pelagos:cooked_${slug}`);
  const cured = mod.CONSUMABLE_BY_ID.get(`pelagos:cured_${slug}`);
  assert.ok(raw && cooked && cured, `Missing 3 variants for fish: ${slug}`);
  assert.equal(raw.food, rF);
  assert.equal(raw.water, rW);
  assert.equal(raw.perishable, false);
  assert.equal(mod.getBioreactorEnergyForItem(raw.itemId), bio);
  assert.equal(cooked.food, cF);
  assert.equal(cooked.water, cW);
  assert.equal(cooked.perishable, true);
  assert.equal(cured.food, sF);
  assert.equal(cured.water, sW);
  assert.equal(cured.perishable, false);
}
assert.equal(mod.CONSUMABLE_BY_ID.get("pelagos:live_bladderfish").instantOxygenSeconds, 15);
assert.ok(mod.CONSUMABLE_BY_ID.get("pelagos:enzyme_peeper"));

// §3.2 — 17 Useful Plants + Growth timing + Brain Coral O2
assert.equal(mod.PLANT_CROPS.length, 17, "Must have exactly 17 useful plants");
assert.equal(mod.PLANT_BY_ID.get("marblemelon").growthSeconds, 13 * 60);
assert.equal(mod.PLANT_BY_ID.get("bulbo_tree").growthSeconds, 26 * 60 + 40);
assert.equal(mod.PLANT_BY_ID.get("chinese_potato").growthSeconds, 10 * 60);
assert.equal(mod.PLANT_BY_ID.get("gel_sack").perishable, false);
assert.equal(mod.PLANT_BY_ID.get("gel_sack").bioreactorEnergy, 245);
assert.equal(mod.PLANT_BY_ID.get("brain_coral_sample").oxygenBubblesPerCycle, 3);

let cropSlot = { cropId: "chinese_potato", elapsedSeconds: 0, requiredSeconds: 600 };
let s1 = mod.stepCropSlot(cropSlot, 300);
assert.equal(s1.isMature, false);
assert.equal(s1.progressRatio, 0.5);
let s2 = mod.stepCropSlot(s1.slot, 300);
assert.equal(s2.isMature, true);
assert.equal(s2.progressRatio, 1);

// §3.3 — 16 ACU Eggs + Hatch days & Bioreactor energies
assert.equal(mod.ACU_EGGS.length, 16, "Must have exactly 16 ACU eggs");
assert.equal(mod.ACU_EGG_BY_ITEM_ID.get("pelagos:egg_crashfish").hatchSeconds, 1200);
assert.equal(mod.ACU_EGG_BY_ITEM_ID.get("pelagos:egg_crabsnake").hatchSeconds, 2400);
assert.equal(mod.ACU_EGG_BY_ITEM_ID.get("pelagos:egg_crabsnake").growthDays, 1.5);
assert.equal(mod.ACU_EGG_BY_ITEM_ID.get("pelagos:egg_reefback").hatchSeconds, 3600);
assert.equal(mod.getBioreactorEnergyForItem("pelagos:egg_crabsquid"), 259);
assert.equal(mod.getBioreactorEnergyForItem("pelagos:egg_reefback"), 280);
assert.equal(mod.getBioreactorEnergyForItem("pelagos:egg_stalker"), 105);

// §4.1 — Chair/Bench vitals freeze
const frozen = mod.stepVitalsTick(77, 64, 1000, true);
assert.equal(frozen.food, 77);
assert.equal(frozen.water, 64);
const notFrozen = mod.stepVitalsTick(77, 64, 1000, false);
assert.ok(notFrozen.food < 77 && notFrozen.water < 64);

// §4.1 — Bed skip night synced to 20-min SolarCycleSystem
const nextDawn = mod.computeNextDawnSeconds(1050); // 1050s is night (900..1200s)
assert.equal(nextDawn, 1260);
assert.ok(mod.computeSolarFactor(nextDawn, 0, 0) > 0.2, "Next dawn must be daytime");

// §4.1 — Battery & Power Cell Chargers exact 1:1 net transfer with FIFO grid
const chargeGrid = new mod.DefaultFifoPowerGrid();
chargeGrid.registerGenerator({
  id: "gen_base",
  kind: "bioreactor",
  baseId: "base_c",
  dimensionId: "minecraft:overworld",
  location: { x: 0, y: 40, z: 0 },
  createdAtTick: 1,
  capacity: 500,
  currentEnergy: 120,
  currentEpm: 50,
  isActive: true,
});
const batSlot = { itemId: "pelagos:battery", currentEnergy: 20, maxEnergy: 100 };
const transferred1 = mod.transferChargerEnergyOneToOne(chargeGrid, "base_c", batSlot, 50, false);
assert.equal(transferred1, 50);
assert.equal(batSlot.currentEnergy, 70);
assert.equal(chargeGrid.getBasePowerStats("base_c").stored, 70); // 120 - 50 = 70 (1:1 exact)
const transferred2 = mod.transferChargerEnergyOneToOne(chargeGrid, "base_c", batSlot, 100, false);
assert.equal(transferred2, 30); // capped at remaining 30 to reach 100
assert.equal(batSlot.currentEnergy, 100);
assert.equal(chargeGrid.getBasePowerStats("base_c").stored, 40); // 70 - 30 = 40 (1:1 exact)

assert.equal(mod.LOCKER_SLOT_CAPACITIES["pelagos:standing_locker"], 48);
assert.equal(mod.LOCKER_SLOT_CAPACITIES["pelagos:wall_locker"], 30);
assert.equal(mod.LOCKER_SLOT_CAPACITIES["pelagos:waterproof_locker"], 16);

// §1.1 & §1.2 — Lifepod 5, Medkit Fabricator, Radio POIs, Compass, Pinned Recipes
assert.equal(mod.LIFEPOD_STARTER_SUPPLIES.length, 3);
assert.equal(mod.MEDKIT_MIN_INTERVAL_SECONDS, 600);
assert.equal(mod.MEDKIT_MAX_INTERVAL_SECONDS, 1800);
let medState = { id: "m1", dimensionId: "minecraft:overworld", location: { x: 0, y: 62, z: 0 }, hasMedkit: false, elapsedSeconds: 0, targetSeconds: 900 };
medState = mod.stepMedkitFabricator(medState, 450);
assert.equal(medState.hasMedkit, false);
medState = mod.stepMedkitFabricator(medState, 500);
assert.equal(medState.hasMedkit, true);
assert.equal(mod.stepMedkitFabricator(medState, 500).elapsedSeconds, 900); // stays paused while full

assert.ok(mod.REFERENCE_POIS.length >= 16);
assert.ok(mod.RADIO_MILESTONES.some((m) => m.triggersSunbeamCountdown === true));
const scaledPcf = mod.scaleReferenceCoord({ x: 200, y: -1440, z: -222 }, { x: 0, y: 0, z: 0 }, 1.0, 5);
assert.equal(scaledPcf.x, 200);
assert.equal(scaledPcf.z, -222);

assert.equal(mod.getCompassHeading({ x: 0, y: 0, z: -1 }).cardinal, "N");
assert.equal(mod.getCompassHeading({ x: 1, y: 0, z: 0 }).cardinal, "E");
assert.equal(mod.getCompassHeading({ x: 0, y: 0, z: 1 }).cardinal, "S");
assert.equal(mod.getCompassHeading({ x: -1, y: 0, z: 0 }).cardinal, "O");

// Pinned recipes max 4
let pinned = [];
for (const id of ["battery", "scanner", "beacon", "compass"]) {
  pinned = mod.togglePinnedRecipeId(pinned, id).nextIds;
}
assert.equal(pinned.length, 4);
const fifth = mod.togglePinnedRecipeId(pinned, "thermoblade");
assert.equal(fifth.nextIds.length, 4);
assert.equal(fifth.replacedOldest, true);
assert.equal(fifth.nextIds[0], "scanner");
assert.equal(fifth.nextIds[3], "thermoblade");

const prog = mod.evaluateRecipeProgress(mod.PELAGOS_RECIPE_BY_ID.get("computer_chip"), {
  "pelagos:table_coral_sample": 1,
  "minecraft:gold_ingot": 1,
  "pelagos:copper_wire": 1,
});
assert.equal(prog.craftable, false);
assert.equal(prog.lines[0].missing, 1);

// §4.2 — Thermoblade 20+20 thermal split & Stillsuit cadence
const normalHit = mod.computeThermobladeDamage("pelagos:stalker");
assert.equal(normalHit.total, 40);
assert.equal(normalHit.heatIgnored, false);
const dragonHit = mod.computeThermobladeDamage("pelagos:sea_dragon");
assert.equal(dragonHit.total, 20);
assert.equal(dragonHit.heatIgnored, true);
const lizardHit = mod.computeThermobladeDamage("pelagos:lava_lizard");
assert.equal(lizardHit.total, 20);
assert.equal(lizardHit.heatIgnored, true);
assert.equal(mod.STILLSUIT_INTERVAL_SECONDS, 600);

// ============================================================================
// PART B2 — BLOQUE 4 TESTS (Fauna, Tuberias, Cajas/Pedestales/Enzimas, 22 Biomas, PDA Hardcore)
// ============================================================================

// §1 — Gasopod / Bleeder / Ampeel / Planta Tigre / Hook Parte 1
for (let i = 0; i < 50; i++) {
  const fuse = mod.rollGasPodFuseSeconds();
  assert.ok(fuse >= 3 && fuse <= 5, `Gas pod fuse out of [3,5]: ${fuse}`);
}
assert.equal(mod.FAUNA_DAMAGE.BLEEDER_TICK, 5);
assert.ok(mod.FAUNA_DAMAGE.BLEEDER_FOOD_DRAIN > 0);
assert.equal(mod.computeAmpeelDamage("bite"), 60); // 45 + 15
assert.equal(mod.computeAmpeelDamage("melee_thorns"), 15);
assert.equal(mod.computeTigerPlantThornDamage(false), 10);
assert.equal(mod.computeTigerPlantThornDamage(true), 0); // Traje Reforzado bloquea 100%

let baseHitTriggered = false;
mod.PelagosBridge.registerTigerPlantBaseHitListener(() => {
  baseHitTriggered = true;
});
mod.PelagosBridge.broadcastTigerPlantBaseHit("minecraft:overworld", { x: 1, y: 40, z: 1 }, 10);
assert.equal(baseHitTriggered, true);

// §2 — Cadena de Tuberias + Bombas de Aire
const netRes = mod.evaluateAirPipeNetwork(
  [{ id: "pump1", kind: "floating", dimensionId: "minecraft:overworld", location: { x: 0, y: 62, z: 0 } }],
  [
    { id: "p1", dimensionId: "minecraft:overworld", location: { x: 0, y: 60, z: 0 } },
    { id: "p2", dimensionId: "minecraft:overworld", location: { x: 0, y: 58, z: 0 } },
    { id: "p3", dimensionId: "minecraft:overworld", location: { x: 0, y: 56, z: 0 } },
    { id: "p_far", dimensionId: "minecraft:overworld", location: { x: 20, y: 50, z: 0 } },
  ]
);
assert.equal(netRes.pressurizedPipeIds.has("p1"), true);
assert.equal(netRes.pressurizedPipeIds.has("p2"), true);
assert.equal(netRes.pressurizedPipeIds.has("p3"), true);
assert.equal(netRes.pressurizedPipeIds.has("p_far"), false);
assert.deepEqual(netRes.terminalPipeIds, ["p3"]);
assert.equal(mod.PIPE_OXYGEN_RADIUS_BLOCKS, 4.0);

// §3 & §4 — Pedestales de Tablillas y Receta Enzimas de Eclosion
assert.equal(mod.requiredTabletItemForColor("purple"), "pelagos:purple_tablet");
assert.equal(mod.requiredTabletItemForColor("orange"), "pelagos:orange_tablet");
assert.equal(mod.requiredTabletItemForColor("blue"), "pelagos:blue_tablet");
assert.equal(mod.evaluatePedestalUnlock("purple", "pelagos:orange_tablet", false).ok, false);
assert.equal(mod.evaluatePedestalUnlock("purple", "pelagos:purple_tablet", false).ok, true);
assert.equal(mod.evaluatePedestalUnlock("purple", "pelagos:purple_tablet", true).ok, false);

const enzymeRecipe = mod.PELAGOS_RECIPE_BY_ID.get("hatching_enzymes");
assert.ok(enzymeRecipe, "Missing hatching_enzymes recipe");
assert.equal(enzymeRecipe.ingredients.length, 5);
assert.deepEqual(
  enzymeRecipe.ingredients.map((i) => i.itemId).sort(),
  [
    "pelagos:bulbo_sample",
    "pelagos:eye_stalk_seed",
    "pelagos:fungal_sample",
    "pelagos:ghost_weed_seed",
    "pelagos:sea_crown_seed",
  ]
);
assert.equal(mod.PELAGOS_RECIPE_BY_ID.get("pipe_x5").output.count, 5);

// §5.1 — Catalogo de 22 Biomas exactos
assert.equal(mod.PELAGOS_BIOMES.length, 22, "Must have exactly 22 biomes");
assert.equal(mod.PELAGOS_BIOME_BY_ID.get("sparse_reef").hasPredators, false);
assert.equal(mod.PELAGOS_BIOME_BY_ID.get("crater_edge_void").resourceSpawns.length, 0);
assert.equal(mod.resolveBiomeAt({ x: 2500, y: 30, z: 0 }, 160).id, "crater_edge_void");
assert.equal(mod.resolveBiomeAt({ x: 0, y: -50, z: 0 }, 1000).id, "inactive_lava_zone");
assert.equal(mod.resolveBiomeAt({ x: 0, y: -60, z: 0 }, 1400).id, "active_lava_zone");
const ilzTemp = mod.getBiomeAmbientTemperatureC(mod.PELAGOS_BIOME_BY_ID.get("inactive_lava_zone"), 1100);
assert.ok(ilzTemp >= 49.5 && ilzTemp <= 51.0, `ILZ temp expected 49.5..51, got ${ilzTemp}`);
const alzTemp = mod.getBiomeAmbientTemperatureC(mod.PELAGOS_BIOME_BY_ID.get("active_lava_zone"), 1450);
assert.ok(alzTemp >= 60.0 && alzTemp <= 70.5, `ALZ temp expected 60..70.5, got ${alzTemp}`);

// §5.2 — Silencio de alertas PDA en modo Extremo (Hardcore)
for (const alert of ["o2_30", "o2_10", "hunger_low", "thirst_low"]) {
  assert.equal(mod.shouldEmitPdaAlert(alert, "hardcore"), false, `Hardcore must silence ${alert}`);
  assert.equal(mod.shouldEmitPdaAlert(alert, "survival"), true, `Survival must emit ${alert}`);
}
for (const envAlert of ["radiation", "heat", "radio", "biome"]) {
  assert.equal(mod.shouldEmitPdaAlert(envAlert, "hardcore"), true);
}

// ============================================================================
// PART B3 — PARTE 1A TESTS (Grafos Integridad, Mamparos, Transmisores, Escáner, Estasis/Propulsión)
// ============================================================================

// §1.2 — Fórmula de integridad (+10 base, factor >100 m, sobre agua = 0)
assert.equal(mod.BASE_INITIAL_INTEGRITY, 10.0);
assert.equal(mod.computeDepthIntegrityFactor(0, true), 0);
assert.equal(mod.computeDepthIntegrityFactor(80, false), 1.0);
assert.equal(mod.computeDepthIntegrityFactor(100, false), 1.0);
assert.equal(mod.computeDepthIntegrityFactor(200, false), 1.1);
assert.equal(mod.computeDepthIntegrityFactor(600, false), 1.5);
assert.equal(mod.computePieceIntegrityDelta(-8, 600, false), -12);
assert.equal(mod.computePieceIntegrityDelta(-8, 0, true), 0);
assert.equal(mod.computePieceIntegrityDelta(7, 600, false), 7);

const deepPieces = [
  { id: "p_moon", blockTypeId: "pelagos:moonpool", dimensionId: "minecraft:overworld", location: { x: 0, y: 20, z: 0 }, depthMetersOverride: 200, isAboveWaterOverride: false },
  { id: "p_dome", blockTypeId: "pelagos:large_room_glass_dome", dimensionId: "minecraft:overworld", location: { x: 3, y: 20, z: 0 }, depthMetersOverride: 200, isAboveWaterOverride: false },
];
const gDeepLow = mod.evaluateAllBaseGraphs(deepPieces, []);
assert.equal(gDeepLow.length, 1);
// +10 + (-5 * 1.1) + (-8 * 1.1) = 10 - 5.5 - 8.8 = -4.3
assert.equal(gDeepLow[0].integrity, -4.3);
assert.equal(gDeepLow[0].maxDepthFactor, 1.1);

const gDeepReinforced = mod.evaluateAllBaseGraphs(
  [
    ...deepPieces,
    { id: "p_reinf", blockTypeId: "pelagos:reinforcement", dimensionId: "minecraft:overworld", location: { x: 6, y: 20, z: 0 }, depthMetersOverride: 200, isAboveWaterOverride: false },
  ],
  []
);
assert.equal(gDeepReinforced[0].integrity, 2.7); // -4.3 + 7 = +2.7

// Sobre agua: 0 penalización
const gAbove = mod.evaluateAllBaseGraphs(
  [{ id: "p_top", blockTypeId: "pelagos:large_room_glass_dome", dimensionId: "minecraft:overworld", location: { x: 0, y: 70, z: 0 }, depthMetersOverride: 0, isAboveWaterOverride: true }],
  []
);
assert.equal(gAbove[0].integrity, 10.0);
assert.equal(gAbove[0].isEntirelyAboveWater, true);

// §1.3 — Partición de inundación por Mamparos cerrados y drenaje tras reparar
const bulkheadBase = [
  { id: "roomA", blockTypeId: "pelagos:multipurpose_room", dimensionId: "minecraft:overworld", location: { x: 0, y: 40, z: 0 }, depthMetersOverride: 100, isAboveWaterOverride: false },
  { id: "bh", blockTypeId: "pelagos:bulkhead", dimensionId: "minecraft:overworld", location: { x: 4, y: 40, z: 0 }, isOpen: false, depthMetersOverride: 100, isAboveWaterOverride: false },
  { id: "roomB", blockTypeId: "pelagos:multipurpose_room", dimensionId: "minecraft:overworld", location: { x: 8, y: 40, z: 0 }, depthMetersOverride: 100, isAboveWaterOverride: false },
];
const breachA = [{ id: "br1", pieceId: "roomA", dimensionId: "minecraft:overworld", location: { x: 0, y: 41, z: 0 }, cause: "tiger_plant" }];

const gClosed = mod.evaluateAllBaseGraphs(bulkheadBase, breachA)[0];
const compA = gClosed.compartments.find((c) => c.pieceIds.includes("roomA"));
const compB = gClosed.compartments.find((c) => c.pieceIds.includes("roomB"));
assert.equal(compA.isFlooded, true, "RoomA with breach must be flooded");
assert.equal(compB.isFlooded, false, "RoomB behind closed Bulkhead must remain dry");

// Abrir Mamparo propaga inundación a RoomB
const bulkheadOpenBase = bulkheadBase.map((p) => (p.id === "bh" ? { ...p, isOpen: true } : p));
const gOpen = mod.evaluateAllBaseGraphs(bulkheadOpenBase, breachA)[0];
assert.equal(gOpen.compartments.length, 1);
assert.equal(gOpen.compartments[0].isFlooded, true);

// Reparar brecha con integridad >= 0 drena automáticamente
const gRepaired = mod.evaluateAllBaseGraphs(bulkheadBase, [])[0];
assert.equal(gRepaired.floodedCompartmentCount, 0);
assert.ok(gRepaired.integrity >= 0);

// §1.4 — Bloqueo de desconstrucción con contenedores ocupados o hijos dependientes
assert.equal(mod.evaluateDeconstructGuard(false, true).ok, false);
assert.equal(mod.evaluateDeconstructGuard(true, false).ok, false);
assert.equal(mod.evaluateDeconstructGuard(false, false).ok, true);

// §2.1 — Cadena de Transmisores (<=100 m / <=25 m) y orden estricto FIFO
assert.equal(mod.TRANSMITTER_MAX_HOP_METERS, 100);
assert.equal(mod.TRANSMITTER_ENDPOINT_MAX_METERS, 25);
const txRoute = mod.evaluateTransmitterNetwork(
  [
    { id: "tx1", dimensionId: "minecraft:overworld", location: { x: 20, y: 40, z: 0 } }, // 20m desde base
    { id: "tx2", dimensionId: "minecraft:overworld", location: { x: 110, y: 40, z: 0 } }, // 90m desde tx1
    { id: "tx_unlinked", dimensionId: "minecraft:overworld", location: { x: 250, y: 40, z: 0 } }, // 140m (>100m)
  ],
  [
    { id: "gen_remote", baseId: "standalone_4_0", dimensionId: "minecraft:overworld", location: { x: 130, y: 40, z: 0 } }, // 20m desde tx2
    { id: "gen_orphan", baseId: "standalone_9_0", dimensionId: "minecraft:overworld", location: { x: 260, y: 40, z: 0 } },
  ],
  [{ baseId: "base_main", dimensionId: "minecraft:overworld", location: { x: 0, y: 40, z: 0 } }]
);
assert.equal(txRoute.generatorToBaseId.get("gen_remote"), "base_main");
assert.equal(txRoute.generatorToBaseId.get("gen_orphan"), "standalone_9_0");

const graphGrid = new mod.GraphFifoPowerGrid();
graphGrid.registerGenerator({
  id: "g_first",
  kind: "solar",
  baseId: "base_main",
  dimensionId: "minecraft:overworld",
  location: { x: 2, y: 40, z: 0 },
  createdAtTick: 10,
  capacity: 75,
  currentEnergy: 75,
  currentEpm: 12,
  isActive: true,
});
graphGrid.registerGenerator({
  id: "g_second",
  kind: "thermal",
  baseId: "standalone_4_0",
  dimensionId: "minecraft:overworld",
  location: { x: 130, y: 40, z: 0 },
  createdAtTick: 50,
  capacity: 250,
  currentEnergy: 200,
  currentEpm: 60,
  isActive: true,
});
graphGrid.addTransmitter("minecraft:overworld", { x: 20, y: 40, z: 0 });
graphGrid.addTransmitter("minecraft:overworld", { x: 110, y: 40, z: 0 });
graphGrid.recomputeRouting([{ baseId: "base_main", dimensionId: "minecraft:overworld", location: { x: 0, y: 40, z: 0 } }]);
assert.equal(graphGrid.getBasePowerStats("base_main").generatorCount, 2);
assert.equal(graphGrid.consumeEnergy("base_main", 100), true);
assert.equal(graphGrid.getGenerator("g_first").currentEnergy, 0); // FIFO: primero construido se vació primero
assert.equal(graphGrid.getGenerator("g_second").currentEnergy, 175); // 25 restantes del segundo remoto

// §2.2 — Sala de Escáner (300 -> 500 m)
assert.equal(mod.computeScannerRoomParams([]).radiusMeters, 300);
assert.equal(mod.computeScannerRoomParams(["range", "range", "range", "range"]).radiusMeters, 500);
assert.equal(mod.computeScannerRoomParams(["speed", "speed", "range"]).radiusMeters, 350);
assert.equal(mod.computeScannerRoomParams(["speed", "speed", "range"]).sweepIntervalSeconds, 8);

// §3.1 & §3.2 — Rifle de Estasis (inmunidades) y Cañón de Propulsión
assert.deepEqual(mod.computeStasisBubbleParams(0), { radiusMeters: 4, durationSeconds: 6, energyCost: 5 });
assert.deepEqual(mod.computeStasisBubbleParams(3), { radiusMeters: 20, durationSeconds: 30, energyCost: 5 });
assert.equal(mod.canStasisFreezeEntity("pelagos:boneshark"), true);
assert.equal(mod.canStasisFreezeEntity("pelagos:warper"), false); // inmune en PelagosBridge
mod.PelagosBridge.registerStasisImmunePredicate((t, id) => t === "pelagos:crabsnake" && id === "hidden_1");
assert.equal(mod.canStasisFreezeEntity("pelagos:crabsnake", "hidden_1"), false);
assert.equal(mod.canStasisFreezeEntity("pelagos:crabsnake", "exposed_2"), true);

assert.equal(mod.canPropulsionCannonGrab("minecraft:item"), true);
assert.equal(mod.canPropulsionCannonGrab("pelagos:fish_peeper"), true);
assert.equal(mod.canPropulsionCannonGrab("pelagos:crashfish"), false); // Crashfish excluido
assert.equal(mod.canPropulsionCannonGrab("pelagos:reefback"), false);
assert.equal(mod.canPropulsionCannonGrab("pelagos:lava_larva"), true);
assert.equal(mod.canPropulsionCannonGrab("pelagos:ghost_leviathan_adult"), false);
assert.equal(mod.canPropulsionCannonGrab("pelagos:sea_dragon_leviathan"), false);

// ============================================================================
// PART B4 — PARTE 1B TESTS (Crabsquid, Warper, Lava Larva, Mesmer, Leviatanes + Void)
// ============================================================================

// §1.1 — Crabsquid: EMP 35 m / 5 s, CD 15 s normal vs 30 s Cyclops, huida 8 s tras 30 daño
assert.equal(mod.CRABSQUID_EMP_RADIUS_M, 35);
assert.equal(mod.CRABSQUID_EMP_DURATION_MS, 5000);
assert.equal(mod.CRABSQUID_BITE_DAMAGE, 40);
assert.equal(mod.getCrabsquidEmpCooldownSeconds(false), 15);
assert.equal(mod.getCrabsquidEmpCooldownSeconds(true), 30);

const flee1 = mod.stepCrabsquidDamageFlee(0, 15);
assert.equal(flee1.nextAccumulated, 15);
assert.equal(flee1.triggerFleeSeconds, 0);
const flee2 = mod.stepCrabsquidDamageFlee(flee1.nextAccumulated, 15);
assert.equal(flee2.nextAccumulated, 0);
assert.equal(flee2.triggerFleeSeconds, 8);

let part2EmpCalledWith = undefined;
mod.PelagosBridge.setPart2Api({
  getGameMode: () => "survival",
  getKharaaStage: () => 1,
  isKharaaCured: () => false,
  getSolarIntensity: () => 1,
  isEclipseActive: () => false,
  getEffectiveDepthMeters: () => 50,
  getAmbientTemperatureC: () => 20,
  isLocationIrradiated: () => false,
  isQepActive: () => true,
  isBlueprintUnlocked: () => true,
  rollLargeDepositKyanite: () => 2,
  spawnSeaTreaderShale: () => true,
  applyEmpDisable: (dimId, pos, radius, durationTicks) => {
    part2EmpCalledWith = { dimId, pos, radius, durationTicks };
    return 1;
  },
  getBiomeIdAt: () => "safe_shallows",
});
const empGrid = new mod.DefaultFifoPowerGrid();
empGrid.registerGenerator({
  id: "emp_gen_1",
  kind: "solar",
  baseId: "b_emp",
  dimensionId: "minecraft:overworld",
  location: { x: 10, y: 20, z: 0 },
  createdAtTick: 1,
  capacity: 75,
  currentEnergy: 50,
  currentEpm: 12,
  isActive: true,
});
mod.PelagosBridge.setPowerGridAdapter(empGrid);
const empRes = mod.triggerCrabsquidEmpPulse("minecraft:overworld", { x: 0, y: 20, z: 0 }, 1000, true);
assert.equal(empRes.radiusMeters, 35);
assert.equal(empRes.durationMs, 5000);
assert.equal(empRes.cooldownSeconds, 30);
assert.equal(empGrid.getGenerator("emp_gen_1").empDisabledUntilTick, 1100); // 5000ms = 100 ticks
assert.equal(part2EmpCalledWith.radius, 35);
assert.equal(part2EmpCalledWith.durationTicks, 100);

// §1.2 — Warper: pasivo Kharaa Etapa 1 y Curado, escalado garra E2-5, inmune Estasis, evade <100 HP, NO expulsa Cyclops
assert.deepEqual(mod.computeWarperCombatProfile(1), { hostile: false, clawDamage: 0, projectileDamage: 0 });
assert.deepEqual(mod.computeWarperCombatProfile("cured"), { hostile: false, clawDamage: 0, projectileDamage: 0 });
assert.deepEqual(mod.computeWarperCombatProfile(2), { hostile: true, clawDamage: 22, projectileDamage: 10 });
assert.deepEqual(mod.computeWarperCombatProfile(3), { hostile: true, clawDamage: 42, projectileDamage: 10 });
assert.deepEqual(mod.computeWarperCombatProfile(4), { hostile: true, clawDamage: 66, projectileDamage: 10 });
assert.deepEqual(mod.computeWarperCombatProfile(5), { hostile: true, clawDamage: 66, projectileDamage: 10 });
assert.equal(mod.PelagosBridge.isStasisImmune("pelagos:warper"), true);
assert.equal(mod.shouldWarperEvadeOnHit(40, 60), true); // <100 HP evade
assert.equal(mod.shouldWarperEvadeOnHit(99, 1), true);
assert.equal(mod.shouldWarperEvadeOnHit(100, 0), false); // burst >=100 kills

let activeMockVehicle = {
  kind: "cyclops",
  entityId: "veh_cyc_1",
  isImmuneToBrine: true,
  isImmuneToHeat: true,
  isImmuneToRadiation: false,
  providesOxygen: true,
  isValidCheckpoint: true,
};
mod.PelagosBridge.registerVehicleProvider({ getPlayerVehicle: () => activeMockVehicle });
const mockPlayer = { id: "p1", isSneaking: false };
const warpCyclops = mod.resolveWarperTeleportImpact(mockPlayer);
assert.equal(warpCyclops.ejectedVehicle, false, "Warper must NEVER eject from Cyclops");
assert.equal(warpCyclops.blockedByCyclops, true);
assert.equal(warpCyclops.canTeleportPlayer, false);

activeMockVehicle = { ...activeMockVehicle, kind: "seamoth", entityId: "veh_sea_1" };
const warpSeamoth = mod.resolveWarperTeleportImpact(mockPlayer);
assert.equal(warpSeamoth.ejectedVehicle, true, "Warper must eject from Seamoth");
assert.equal(warpSeamoth.canTeleportPlayer, true);

activeMockVehicle = { ...activeMockVehicle, kind: "prawn", entityId: "veh_prw_1" };
const warpPrawn = mod.resolveWarperTeleportImpact(mockPlayer);
assert.equal(warpPrawn.ejectedVehicle, true, "Warper must eject from P.R.A.W.N.");
activeMockVehicle = undefined;

// §1.3 — Lava Larva: drenaje 0.05 E/s, multiplicador 35x eléctrico, 44/12 sockets, despegue global con Escudo
assert.equal(mod.LAVA_LARVA_DRAIN_E_PER_SECOND, 0.05);
assert.equal(mod.computeLavaLarvaEnergyDrain(1, 10), 0.5);
assert.equal(mod.computeLavaLarvaEnergyDrain(4, 20), 4.0);
assert.equal(mod.computeLavaLarvaIncomingDamage(10, false), 10);
assert.equal(mod.computeLavaLarvaIncomingDamage(10, true), 350); // 35x eléctrico
assert.equal(mod.getMaxLavaLarvaSockets("cyclops"), 44);
assert.equal(mod.getMaxLavaLarvaSockets("prawn"), 12);

for (let i = 0; i < 12; i++) {
  assert.equal(mod.PelagosBridge.attachLavaLarvaToVehicle(`larva_p_${i}`, "prawn_test", 12), true);
}
assert.equal(mod.PelagosBridge.attachLavaLarvaToVehicle("larva_p_overflow", "prawn_test", 12), false); // tope 12 P.R.A.W.N.
let shieldEventVehicle = "";
mod.PelagosBridge.registerVehicleShieldListener((vid) => { shieldEventVehicle = vid; });
const detachedCount = mod.PelagosBridge.broadcastVehicleShieldActivated("prawn_test");
assert.equal(detachedCount, 12);
assert.equal(shieldEventVehicle, "prawn_test");
assert.equal(mod.PelagosBridge.getAttachedLavaLarvae("prawn_test").length, 0);

// §1.4 — Mesmer
assert.equal(mod.MESMER_BITE_DAMAGE, 35);
assert.equal(mod.isLookingAtTarget({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 5 }), true);
assert.equal(mod.isLookingAtTarget({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 5 }), false);

// §2.1 & §2.2 — Reaper: instant-kill <80 HP, 25 fijos sin respawn (10/8/7), reacción prioritaria a Señuelos
const roster = mod.createDefaultFixedLeviathanRoster();
const summary = mod.summarizeFixedRoster(roster);
assert.equal(summary.reaper.total, 25);
assert.equal(roster.filter((r) => r.kind === "reaper" && r.biomeId === "crash_zone").length, 10);
assert.equal(roster.filter((r) => r.kind === "reaper" && r.biomeId === "dunes").length, 8);
assert.equal(roster.filter((r) => r.kind === "reaper" && r.biomeId === "mountains").length, 7);
assert.equal(summary.ghostAdult.total, 3);
assert.equal(summary.ghostJuvenile.total, 3);
assert.equal(summary.ghostTotal.total, 6);
assert.equal(summary.seaDragon.total, 3);
assert.equal(summary.totalFixed, 34);

const levSys = new mod.LeviathansSystem({ isCreative: () => false });
assert.equal(levSys.markFixedLeviathanDead("reaper_crash_01"), true);
assert.equal(levSys.markFixedLeviathanDead("reaper_crash_01"), false); // ya muerto, no respawnea
assert.equal(levSys.getRosterSummary().reaper.alive, 24);
assert.equal(levSys.resetFixedRoster().reaper.alive, 25);

assert.deepEqual(mod.computeReaperPlayerAttack(79), { damage: 80, instantKill: true });
assert.deepEqual(mod.computeReaperPlayerAttack(80), { damage: 80, instantKill: false });
assert.deepEqual(mod.computeReaperPlayerAttack(100), { damage: 80, instantKill: false });
assert.equal(mod.canReaperDetectPlayer(30, false, 0), false); // ruido 0 sin LOS -> no detecta
assert.equal(mod.canReaperDetectPlayer(15, false, 20), true); // esfera de ruido 20 m -> detecta

const targetDecoy = mod.selectLeviathanTarget(
  { x: 0, y: 20, z: 0 },
  "minecraft:overworld",
  [{ id: "dec_1", dimensionId: "minecraft:overworld", location: { x: 20, y: 20, z: 0 }, radius: 32 }],
  [{ id: "p_near", location: { x: 6, y: 20, z: 0 }, noiseRadiusMeters: 20, hasLineOfSight: true }]
);
assert.equal(targetDecoy.kind, "decoy", "Leviathan must prioritize active Creature Decoy over player");

// §2.3 — Ghost Leviathan (daños exactos) + Spawner del Void (3 s -> 30-40 s -> máx. 3 -> despawn al salir)
assert.deepEqual(mod.GHOST_ADULT_DAMAGE, { player: 84, seamothPercent: 42, cyclops: 250 });
assert.deepEqual(mod.GHOST_JUVENILE_DAMAGE, { player: 55, seamothPercent: 27, cyclops: 220 });
assert.equal(mod.isVoidBiomeId("crater_edge_void"), true);
assert.equal(mod.isVoidBiomeId("crater_edge"), true);
assert.equal(mod.isVoidBiomeId("safe_shallows"), false);

let vState = mod.createVoidSpawnerState();
let vStep = mod.stepVoidGhostSpawner(vState, true, 2.5, () => 0.5);
assert.equal(vStep.spawnCount, 0); // aún < 3 s
vState = vStep.state;
vStep = mod.stepVoidGhostSpawner(vState, true, 0.5, () => 0.5); // 3.0 s exactos -> 1er Ghost!
assert.equal(vStep.spawnCount, 1);
vState = { ...vStep.state, activeGhostIds: ["vg_1"] };
assert.equal(vState.nextSpawnCountdownSeconds, 35); // 30 + 0.5 * 10 = 35 s (dentro de 30-40 s)

vStep = mod.stepVoidGhostSpawner(vState, true, 35, () => 0.0); // 2do Ghost (siguiente a 30 s)
assert.equal(vStep.spawnCount, 1);
vState = { ...vStep.state, activeGhostIds: ["vg_1", "vg_2"] };
assert.equal(vState.nextSpawnCountdownSeconds, 30);

vStep = mod.stepVoidGhostSpawner(vState, true, 30, () => 1.0); // 3er Ghost (tope 3)
assert.equal(vStep.spawnCount, 1);
vState = { ...vStep.state, activeGhostIds: ["vg_1", "vg_2", "vg_3"] };

vStep = mod.stepVoidGhostSpawner(vState, true, 120, () => 0.5); // ya hay 3 -> no supera tope
assert.equal(vStep.spawnCount, 0);

const vExit = mod.stepVoidGhostSpawner(vState, false, 0.5); // salir del Void -> despawn limpio
assert.equal(vExit.despawnAll, true);
assert.equal(vExit.state.inVoid, false);
assert.equal(vExit.state.activeGhostIds.length, 0);

// §2.4 — Sea Dragon: inmune al calor, mordida 100 instant-kill, garra 40/250, fuego 12-72 / 500 Cyclops
assert.equal(mod.PelagosBridge.isEntityHeatImmune("pelagos:sea_dragon_leviathan"), true);
assert.equal(mod.computeThermobladeDamage("pelagos:sea_dragon_leviathan").total, 20);
assert.equal(mod.computeThermobladeDamage("pelagos:sea_dragon_leviathan").heatIgnored, true);
assert.deepEqual(mod.computeSeaDragonAttack("bite", "player"), { damage: 100, instantKillPlayer: true });
assert.deepEqual(mod.computeSeaDragonAttack("claw", "player"), { damage: 40, instantKillPlayer: false });
assert.deepEqual(mod.computeSeaDragonAttack("claw", "cyclops"), { damage: 250, instantKillPlayer: false });
assert.deepEqual(mod.computeSeaDragonAttack("fireball", "cyclops"), { damage: 500, instantKillPlayer: false });
assert.equal(mod.computeSeaDragonAttack("fireball", "player", () => 0).damage, 12);
assert.equal(mod.computeSeaDragonAttack("fireball", "player", () => 1).damage, 72);

// §2.5 — Sea Treader: patada 40 daño frontal y generador de Esquisto infinito
assert.equal(mod.SEA_TREADER_KICK_DAMAGE, 40);
assert.equal(mod.isPlayerInFrontOfSeaTreader({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 10, z: 3 }), true);
assert.equal(mod.isPlayerInFrontOfSeaTreader({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 10, z: -3 }), false);

// ============================================================================
// PART B.6 — CIERRE DE SPAWNS, FLORA FISICA 3D, ACU DOCIL Y PROPS 3D
// ============================================================================
// 1. All 5 Parte 1B fauna have natural biome spawns + depth/cap rules
const allBiomeFaunaIds = new Set(mod.PELAGOS_BIOMES.flatMap((b) => b.faunaSpawns.map((s) => s.id)));
const allBiomeResIds = new Set(mod.PELAGOS_BIOMES.flatMap((b) => b.resourceSpawns.map((s) => s.id)));
for (const fid of [
  mod.CRABSQUID_ENTITY_ID,
  mod.WARPER_ENTITY_ID,
  mod.LAVA_LARVA_ENTITY_ID,
  mod.MESMER_ENTITY_ID,
  mod.SEA_TREADER_ENTITY_ID,
]) {
  assert.ok(allBiomeFaunaIds.has(fid), `Missing natural biome spawn for Parte 1B fauna: ${fid}`);
  assert.ok(mod.PART1B_FAUNA_SPAWN_RULES.has(fid), `Missing spawn cap/depth rule for: ${fid}`);
}
const stRule = mod.PART1B_FAUNA_SPAWN_RULES.get(mod.SEA_TREADER_ENTITY_ID);
assert.equal(stRule.herdMin, 2);
assert.equal(stRule.herdMax, 3);
assert.ok(mod.PELAGOS_BIOME_BY_ID.get("grassy_plateaus").faunaSpawns.some((s) => s.id === "pelagos:tiger_plant"));
assert.ok(mod.PELAGOS_BIOME_BY_ID.get("mushroom_forest").faunaSpawns.some((s) => s.id === "pelagos:tiger_plant"));

// 2. All 16 ACU Eggs have natural biome spawns
for (const egg of mod.ACU_EGGS) {
  assert.ok(allBiomeResIds.has(egg.itemId), `Missing natural biome spawn for ACU egg: ${egg.itemId}`);
}

// 3. ACU docile release spawns real entity with pelagos_tamed tag outside base & item inside base
assert.deepEqual(mod.resolveAcuReleaseAction("stalker", true), {
  mode: "spawn_tamed",
  entityId: "pelagos:stalker",
  tag: "pelagos_tamed",
});
assert.deepEqual(mod.resolveAcuReleaseAction("peeper", true), {
  mode: "spawn_tamed",
  entityId: "pelagos:fish_peeper",
  tag: "pelagos_tamed",
});
assert.deepEqual(mod.resolveAcuReleaseAction("stalker", false), {
  mode: "give_item",
  itemId: "pelagos:egg_stalker",
});

// 4. All 14 physical 3D flora blocks spawn naturally & cover all 5 Hatching Enzymes ingredients
assert.equal(mod.PHYSICAL_FLORA_NODE_IDS.length, 14);
const harvestedEnzymeIds = new Set();
for (const nodeId of mod.PHYSICAL_FLORA_NODE_IDS) {
  assert.ok(allBiomeResIds.has(nodeId), `Missing natural biome spawn for physical flora block: ${nodeId}`);
  const hand = mod.resolveFloraNodeHarvest(nodeId, undefined);
  const knife = mod.resolveFloraNodeHarvest(nodeId, "pelagos:marine_knife");
  assert.ok(hand && hand.amount >= 1, `Invalid hand harvest for ${nodeId}`);
  assert.ok(knife && knife.amount >= hand.amount, `Knife harvest must be >= hand harvest for ${nodeId}`);
  harvestedEnzymeIds.add(hand.itemId);
}
for (const enz of [
  "pelagos:sea_crown_seed",
  "pelagos:ghost_weed_seed",
  "pelagos:eye_stalk_seed",
  "pelagos:fungal_sample",
  "pelagos:bulbo_sample",
]) {
  assert.ok(harvestedEnzymeIds.has(enz), `Hatching Enzyme ingredient not obtainable from physical flora: ${enz}`);
}

// 5. Neptune 3D rocket stage mapping + Supply Crate & Time Capsule loot + natural spawns
assert.equal(mod.neptuneStageToVisualEvent(1), "pelagos:stage_1");
assert.equal(mod.neptuneStageToVisualEvent(2), "pelagos:stage_1");
assert.equal(mod.neptuneStageToVisualEvent(3), "pelagos:stage_2");
assert.equal(mod.neptuneStageToVisualEvent(4), "pelagos:stage_3");
assert.equal(mod.neptuneStageToVisualEvent(5), "pelagos:stage_4");
assert.ok(allBiomeResIds.has(mod.SUPPLY_CRATE_BLOCK_ID), "Missing natural biome spawn for supply_crate");
assert.ok(allBiomeResIds.has(mod.TIME_CAPSULE_BLOCK_ID), "Missing natural biome spawn for time_capsule");
assert.ok(mod.rollSupplyCrateLoot(() => 0.2).length === 3);
assert.ok(mod.rollTimeCapsuleReward(() => 0.1).items.some((i) => i.itemId === "pelagos:egg_cuddlefish"));

// ============================================================================
// PART B.7 — PARTE 1C: VEHICULOS (SEAMOTH, P.R.A.W.N. + 4 BRAZOS, CYCLOPS, MVB)
// ============================================================================
// 1. Crush Depths exactas
assert.equal(mod.computeVehicleCrushDepthMeters("seamoth", []), 200);
assert.equal(mod.computeVehicleCrushDepthMeters("seamoth", [mod.SEAMOTH_DEPTH_MK1_ID]), 300);
assert.equal(mod.computeVehicleCrushDepthMeters("seamoth", [mod.SEAMOTH_DEPTH_MK2_ID]), 500);
assert.equal(mod.computeVehicleCrushDepthMeters("seamoth", [mod.SEAMOTH_DEPTH_MK3_ID]), 900);
assert.equal(mod.computeVehicleCrushDepthMeters("prawn", []), 900);
assert.equal(mod.computeVehicleCrushDepthMeters("prawn", [mod.PRAWN_DEPTH_MK1_ID]), 1300);
assert.equal(mod.computeVehicleCrushDepthMeters("prawn", [mod.PRAWN_DEPTH_MK2_ID]), 1700);
assert.equal(mod.computeVehicleCrushDepthMeters("cyclops", []), 500);
assert.equal(mod.computeVehicleCrushDepthMeters("cyclops", [mod.CYCLOPS_DEPTH_MK1_ID]), 900);
assert.equal(mod.computeVehicleCrushDepthMeters("cyclops", [mod.CYCLOPS_DEPTH_MK2_ID]), 1300);
assert.equal(mod.computeVehicleCrushDepthMeters("cyclops", [mod.CYCLOPS_DEPTH_MK3_ID]), 1700);
assert.equal(mod.computeCrushDamagePerSecond(200, 200), 0);
assert.ok(mod.computeCrushDamagePerSecond(260, 200) > 0);

// 2. Energía Power Cells (Estándar 200 vs Ion 1000) y Hull Reinforcement
assert.equal(mod.computeVehicleMaxEnergy("seamoth", ["standard"]), 200);
assert.equal(mod.computeVehicleMaxEnergy("seamoth", ["ion"]), 1000);
assert.equal(mod.computeVehicleMaxEnergy("prawn", ["standard", "ion"]), 1200);
assert.equal(mod.computeVehicleMaxEnergy("cyclops", ["standard", "standard", "standard", "standard", "standard", "standard"]), 1200);
assert.equal(mod.computeVehicleMaxEnergy("cyclops", ["ion", "ion", "ion", "ion", "ion", "ion"]), 6000);
assert.equal(mod.computeHullCollisionDamage(40, []), 40);
assert.equal(mod.computeHullCollisionDamage(40, [mod.VEHICLE_HULL_REINFORCEMENT_ID]), 20);
assert.equal(mod.computeHullCollisionDamage(40, [mod.VEHICLE_HULL_REINFORCEMENT_ID, mod.VEHICLE_HULL_REINFORCEMENT_ID]), 10);

// 3. Cyclops: 1200 overshield + 300 casco real + Escudo bloquea + Ruido y Silent Running
const cycShieldBlocked = mod.applyCyclopsHullDamage(1200, 300, 500, true);
assert.equal(cycShieldBlocked.blockedByShield, true);
assert.equal(cycShieldBlocked.nextOvershield, 1200);
assert.equal(cycShieldBlocked.nextHullHp, 300);
const cycOvershieldAbsorb = mod.applyCyclopsHullDamage(1200, 300, 250, false);
assert.equal(cycOvershieldAbsorb.nextOvershield, 950);
assert.equal(cycOvershieldAbsorb.nextHullHp, 300);
assert.equal(cycOvershieldAbsorb.openedBreach, false);
const cycBreach = mod.applyCyclopsHullDamage(100, 300, 200, false);
assert.equal(cycBreach.nextOvershield, 0);
assert.equal(cycBreach.nextHullHp, 200);
assert.equal(cycBreach.openedBreach, true);

assert.equal(mod.computeCyclopsNoiseRadius("off", false), 0);
assert.ok(mod.computeCyclopsNoiseRadius("slow", false) < mod.computeCyclopsNoiseRadius("standard", false));
assert.ok(mod.computeCyclopsNoiseRadius("standard", false) < mod.computeCyclopsNoiseRadius("flank", false));
assert.ok(mod.computeCyclopsNoiseRadius("standard", true) < mod.computeCyclopsNoiseRadius("standard", false));
assert.ok(mod.computeCyclopsEnergyRatePerSecond("standard", false, false, true) < mod.computeCyclopsEnergyRatePerSecond("standard", false, false, false));
assert.ok(mod.computeCyclopsEnergyRatePerSecond("slow", false, true, false) >= 50);

// 4. Cyclops: Interior Instanciado aislado + 3 Cámaras Externas (Torre, Quilla, Hélice)
const int0 = mod.getCyclopsInteriorOrigin(0);
const int1 = mod.getCyclopsInteriorOrigin(1);
assert.equal(int0.y, 280);
assert.equal(int1.x - int0.x, 64);
const camBridge = mod.computeCyclopsCameraWorldTransform({ x: 100, y: 20, z: -50 }, 0, "bridge");
const camTower = mod.computeCyclopsCameraWorldTransform({ x: 100, y: 20, z: -50 }, 0, "conning_tower");
const camKeel = mod.computeCyclopsCameraWorldTransform({ x: 100, y: 20, z: -50 }, 0, "keel");
const camScrew = mod.computeCyclopsCameraWorldTransform({ x: 100, y: 20, z: -50 }, 0, "screw");
assert.ok(camTower.location.y > camBridge.location.y);
assert.ok(camKeel.location.y < camBridge.location.y);
assert.ok(camScrew.location.z > camBridge.location.z);
assert.equal(camScrew.rotation.y, 180);

// 5. MVB (4 recetas) y 4 Brazos P.R.A.W.N. + exclusividad Kyanite en outcrop.ts
assert.deepEqual(mod.MVB_RECIPES.map((r) => r.id), ["seamoth", "prawn_suit", "cyclops", "neptune_platform"]);
assert.equal(mod.PRAWN_CLAW_DAMAGE, 50);
assert.equal(mod.PRAWN_GRAPPLE_MAX_RANGE_M, 35);
assert.equal(mod.PRAWN_TORPEDO_MAX_PER_ARM, 6);
assert.equal(mod.itemIdToPrawnArm(mod.PRAWN_DRILL_ARM_ITEM_ID), "drill");
assert.equal(mod.itemIdToPrawnArm(mod.PRAWN_GRAPPLE_ARM_ITEM_ID), "grapple");
assert.equal(mod.itemIdToPrawnArm(mod.PRAWN_PROPULSION_ARM_ITEM_ID), "propulsion");
assert.equal(mod.itemIdToPrawnArm(mod.PRAWN_TORPEDO_ARM_ITEM_ID), "torpedo");
assert.equal(mod.prawnArmToItemId("drill"), mod.PRAWN_DRILL_ARM_ITEM_ID);
const outcropSrc = fs.readFileSync(path.join(ROOT, "src/systems/outcrop.ts"), "utf8");
assert.ok(outcropSrc.includes('vehicle?.kind !== "prawn"'), "large_deposit_kyanite must enforce P.R.A.W.N. drilling in Survival");

// 6. Contratos PelagosBridge para Parte 1C (Moonpool, Decoys, Shield, Lava Larva, Warper eject, Reaper grab)
const vehiclesSrc = fs.readFileSync(path.join(ROOT, "src/systems/vehicles.ts"), "utf8");
for (const hook of [
  "PelagosBridge.registerVehicleProvider(",
  "PelagosBridge.registerHabitatProvider(",
  "PelagosBridge.setVehicleCombatAdapter(",
  "PelagosBridge.getMoonpools()",
  "PelagosBridge.broadcastVehicleShieldActivated(",
  "PelagosBridge.registerFireExtinguishListener(",
  "PelagosBridge.registerEmpListener(",
  "PelagosBridge.registerLightSourceProvider(",
  "spawnDecoyAt(",
]) {
  assert.ok(vehiclesSrc.includes(hook), `Missing required PelagosBridge hook in vehicles.ts: ${hook}`);
}

// ============================================================================
// PART C — FULL PACK ASSET, COMPONENT, AND RECIPE INTEGRITY AUDIT
// ============================================================================
const itemTex = JSON.parse(fs.readFileSync(path.join(RP, "textures/item_texture.json"), "utf8")).texture_data;
const terrainTex = JSON.parse(fs.readFileSync(path.join(RP, "textures/terrain_texture.json"), "utf8")).texture_data;
const enLang = fs.readFileSync(path.join(RP, "texts/en_US.lang"), "utf8");
const esLang = fs.readFileSync(path.join(RP, "texts/es_ES.lang"), "utf8");

assert.equal(fs.existsSync(path.join(BP, "entities/player.json")), false);
assert.equal(fs.existsSync(path.join(RP, "entity/player.entity.json")), false);

const allDefinedPelagosIds = new Set();

function assertPngValid(relPath) {
  const full = path.join(RP, relPath.endsWith(".png") ? relPath : `${relPath}.png`);
  assert.ok(fs.existsSync(full), `Missing PNG: ${full}`);
  const header = fs.readFileSync(full).subarray(0, 8);
  assert.deepEqual([...header], [137, 80, 78, 71, 13, 10, 26, 10], `Invalid PNG: ${full}`);
}

const itemFiles = fs.readdirSync(path.join(BP, "items")).filter((f) => f.endsWith(".json"));
for (const f of itemFiles) {
  const j = JSON.parse(fs.readFileSync(path.join(BP, "items", f), "utf8"));
  const desc = j["minecraft:item"].description;
  const comps = j["minecraft:item"].components;
  allDefinedPelagosIds.add(desc.identifier);
  const iconKey = typeof comps["minecraft:icon"] === "string" ? comps["minecraft:icon"] : comps["minecraft:icon"]?.textures?.default;
  assert.ok(iconKey && itemTex[iconKey], `Item ${desc.identifier} missing icon in item_texture.json`);
  assertPngValid(itemTex[iconKey].textures);
  assert.ok(enLang.includes(`item.${desc.identifier}.name=`), `Missing en_US for ${desc.identifier}`);
  assert.ok(esLang.includes(`item.${desc.identifier}.name=`), `Missing es_ES for ${desc.identifier}`);
}

const blockFiles = fs.readdirSync(path.join(BP, "blocks")).filter((f) => f.endsWith(".json"));
for (const f of blockFiles) {
  const j = JSON.parse(fs.readFileSync(path.join(BP, "blocks", f), "utf8"));
  const desc = j["minecraft:block"].description;
  const comps = j["minecraft:block"].components;
  allDefinedPelagosIds.add(desc.identifier);
  for (const inst of Object.values(comps["minecraft:material_instances"] ?? {})) {
    assert.ok(terrainTex[inst.texture], `Block ${desc.identifier} missing texture ${inst.texture}`);
    assertPngValid(terrainTex[inst.texture].textures);
  }
  assert.ok(enLang.includes(`tile.${desc.identifier}.name=`), `Missing en_US for ${desc.identifier}`);
  assert.ok(esLang.includes(`tile.${desc.identifier}.name=`), `Missing es_ES for ${desc.identifier}`);
}

const entityFiles = fs.readdirSync(path.join(BP, "entities")).filter((f) => f.endsWith(".json"));
const EXPECTED_PART1C_VEHICLES = new Map([
  ["pelagos:seamoth", 200],
  ["pelagos:prawn_suit", 600],
  ["pelagos:cyclops", 1500],
  ["pelagos:mobile_vehicle_bay", 200],
]);
const EXPECTED_PART1B_HP = new Map([
  ["pelagos:crabsquid", 500],
  ["pelagos:warper", 100],
  ["pelagos:lava_larva", 100],
  ["pelagos:mesmer", 100],
  ["pelagos:reaper_leviathan", 5000],
  ["pelagos:ghost_leviathan_adult", 8000],
  ["pelagos:ghost_leviathan_juvenile", 8000],
  ["pelagos:sea_dragon_leviathan", 5000],
  ["pelagos:sea_treader", 3000],
]);
const seenPart1BEntities = new Set();
const seenPart1CEntities = new Set();
for (const f of entityFiles) {
  const j = JSON.parse(fs.readFileSync(path.join(BP, "entities", f), "utf8"));
  const desc = j["minecraft:entity"].description;
  const comps = j["minecraft:entity"].components ?? {};
  assert.equal(desc.is_experimental, false, `Entity ${desc.identifier} must have is_experimental: false`);
  if (EXPECTED_PART1C_VEHICLES.has(desc.identifier)) {
    seenPart1CEntities.add(desc.identifier);
    assert.equal(comps["minecraft:health"]?.max, EXPECTED_PART1C_VEHICLES.get(desc.identifier), `Unexpected HP for ${desc.identifier}`);
    assert.ok(enLang.includes(`entity.${desc.identifier}.name=`), `Missing en_US for ${desc.identifier}`);
    assert.ok(esLang.includes(`entity.${desc.identifier}.name=`), `Missing es_ES for ${desc.identifier}`);
  }
  if (EXPECTED_PART1B_HP.has(desc.identifier)) {
    seenPart1BEntities.add(desc.identifier);
    assert.equal(comps["minecraft:health"]?.max, EXPECTED_PART1B_HP.get(desc.identifier), `Unexpected HP for ${desc.identifier}`);
    assert.ok(enLang.includes(`entity.${desc.identifier}.name=`), `Missing en_US for ${desc.identifier}`);
    assert.ok(esLang.includes(`entity.${desc.identifier}.name=`), `Missing es_ES for ${desc.identifier}`);
  }
  const shortId = desc.identifier.replace("pelagos:", "");
  const clientPath = path.join(RP, "entity", `${shortId}.entity.json`);
  assert.ok(fs.existsSync(clientPath), `Missing RP client entity: ${clientPath}`);
  const cj = JSON.parse(fs.readFileSync(clientPath, "utf8"));
  assertPngValid(cj["minecraft:client_entity"].description.textures.default);
}
assert.equal(seenPart1BEntities.size, EXPECTED_PART1B_HP.size, "Missing one or more Parte 1B entity files");
assert.equal(seenPart1CEntities.size, EXPECTED_PART1C_VEHICLES.size, "Missing one or more Parte 1C vehicle entity files");
// Verify all 14 edible fish swimming entities exist
for (const fish of mod.EDIBLE_FISH_SPECS) {
  assert.ok(entityFiles.includes(`fish_${fish.slug}.json`), `Missing swimming entity for fish: ${fish.slug}`);
}

// Validate EVERY recipe in src/config/recipesCatalog.ts references valid pelagos:* IDs
for (const r of mod.PELAGOS_RECIPES) {
  for (const ing of r.ingredients) {
    if (ing.itemId.startsWith("pelagos:")) {
      assert.ok(allDefinedPelagosIds.has(ing.itemId), `Catalog recipe ${r.id} undefined ingredient: ${ing.itemId}`);
    }
  }
  if (r.output.itemId.startsWith("pelagos:")) {
    assert.ok(allDefinedPelagosIds.has(r.output.itemId), `Catalog recipe ${r.id} undefined output: ${r.output.itemId}`);
  }
  for (const ex of r.extraOutputs ?? []) {
    if (ex.itemId.startsWith("pelagos:")) {
      assert.ok(allDefinedPelagosIds.has(ex.itemId), `Catalog recipe ${r.id} undefined extra output: ${ex.itemId}`);
    }
  }
}

// Validate EVERY BP JSON recipe file references valid pelagos:* IDs
const recipeFiles = fs.readdirSync(path.join(BP, "recipes")).filter((f) => f.endsWith(".json"));
for (const f of recipeFiles) {
  const j = JSON.parse(fs.readFileSync(path.join(BP, "recipes", f), "utf8"));
  const walk = (v) => {
    if (typeof v === "string" && v.startsWith("pelagos:") && !v.endsWith("_recipe")) {
      assert.ok(allDefinedPelagosIds.has(v), `BP recipe ${f} references undefined ID: ${v}`);
    } else if (Array.isArray(v)) {
      v.forEach(walk);
    } else if (v && typeof v === "object") {
      for (const [k, val] of Object.entries(v)) {
        if (k !== "identifier") walk(val);
      }
    }
  };
  walk(j);
}

// Validate EVERY custom component key in BP items/blocks is registered in src/
const allSrcText = fs
  .readdirSync(path.join(ROOT, "src"), { recursive: true })
  .filter((f) => typeof f === "string" && f.endsWith(".ts"))
  .map((f) => fs.readFileSync(path.join(ROOT, "src", f), "utf8"))
  .join("\n");

for (const sub of ["items", "blocks"]) {
  const dir = path.join(BP, sub);
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const root = j["minecraft:item"] ?? j["minecraft:block"];
    for (const k of Object.keys(root.components ?? {})) {
      if (k.startsWith("pelagos:")) {
        assert.ok(allSrcText.includes(`"${k}"`), `Custom component "${k}" in ${sub}/${f} missing in src/`);
      }
    }
  }
}

console.log(
  `ALL TESTS PASSED! Verified Parte 1A + Parte 1B + Parte 1C + Parte 2 + Bloque 3 + Bloque 4 (Crabsquid/Warper/LavaLarva/Mesmer, Persistent 25/6/3 Leviathans + Void Spawner, Sea Treader, Base Graph/Integrity/Bulkheads, FIFO Transmitters, Scanner Room + Drones, Stasis/Propulsion/Repulsion, 22 biomes, 14 fish x3 + swimming, 17 crops, 16 ACU eggs, ${mod.PELAGOS_RECIPES.length} catalog recipes, ${itemFiles.length} BP items, ${blockFiles.length} BP blocks, ${entityFiles.length} entities, ${recipeFiles.length} BP recipes).`
);
