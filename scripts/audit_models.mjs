import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const bpEntDir = path.join(root, "packs/behavior_pack/entities");
const bpBlockDir = path.join(root, "packs/behavior_pack/blocks");
const bpItemDir = path.join(root, "packs/behavior_pack/items");
const rp = path.join(root, "packs/resource_pack");

const entityIds = [
  "fish_peeper", "fish_bladderfish", "crashfish", "stalker", "gasopod",
  "reefback", "crabsquid", "warper", "crabsnake", "boneshark",
  "reaper_leviathan", "ghost_leviathan_adult", "ghost_leviathan_juvenile", "sea_dragon_leviathan", "sea_treader",
  "ampeel", "sand_shark", "lava_lizard", "river_prowler", "mesmer", "cuddlefish",
  "fish_boomerang", "fish_magmarang", "fish_eyeye", "fish_red_eyeye", "fish_garryfish",
  "fish_holefish", "fish_hoopfish", "fish_hoverfish", "fish_oculus", "fish_reginald",
  "fish_spadefish", "fish_spinefish", "rabbit_ray", "jellyray", "shuttlebug",
  "bleeder", "lava_larva", "cave_crawler", "blood_crawler",
  "camera_drone", "lifepod_5", "neptune_escape_rocket",
  // Parte 1C (4 wired 3D vehicle & MVB entities!)
  "seamoth", "prawn_suit", "cyclops", "mobile_vehicle_bay",
];

const customBlockIds = [
  // Tanda 5 (1)
  "tiger_plant",
  // Tanda 7 (10 wired 3D stations, generators & beacon!)
  "fabricator", "modification_station", "radio_console", "medkit_fabricator",
  "solar_panel", "thermal_plant", "bioreactor", "nuclear_reactor",
  "water_filtration_machine", "beacon_node",
  // Tanda 8 (5)
  "grav_trap_node", "waterproof_locker", "power_transmitter", "battery_charger", "power_cell_charger",
  // Tanda 9 (3)
  "floating_air_pump", "pipe", "floodlight",
  // Tanda 10 (9)
  "limestone_outcrop", "sandstone_outcrop", "shale_outcrop",
  "large_deposit_kyanite", "data_box",
  "tablet_pedestal_purple", "tablet_pedestal_orange", "tablet_pedestal_blue",
  "qep_terminal",
  // Tanda 11 (10 wired BP furniture/cultivation/aquarium blocks!)
  "standing_locker", "wall_locker", "interior_growbed", "exterior_growbed", "plant_pot",
  "small_aquarium", "chair", "bed", "coffee_machine", "vending_machine",
  // Tanda 13 (7 wired BP base/utility/deployable 3D blocks!)
  "pathfinder_disc", "creature_decoy_node", "bulkhead", "base_hatch",
  "reinforcement", "nuclear_waste_disposal", "wall_sign",
  // Phase 2 Audit Wiring (7 additional wired BP 3D blocks!)
  "base_air_pump", "acu_core", "alien_arch", "neptune_platform",
  "pcf_incubator", "scanner_room", "observatory",
  // Closure Pass (14 physical 3D flora blocks + 5 functional world/base props = 19!)
  "acid_mushroom_node", "deep_shroom_node", "gel_sack_node", "creepvine_node",
  "table_coral_node", "brain_coral_node", "bulb_bush_node", "sea_crown_node",
  "ghost_weed_node", "eye_stalk_node", "fungal_sample_node",
  "blood_oil_node", "marblemelon_node", "chinese_potato_node",
  "supply_crate", "time_capsule", "light_stick", "desk", "trash_can",
  // Parte 1C (Vehicle Upgrade Console 3D block <= 30x30x30!)
  "vehicle_upgrade_console",
];

const readyPropBlocks = [
  // Base geometries reused by attachables/eggs/variants
  "creepvine", "egg_ovoid", "egg_spiky", "egg_translucent",
];

const readyVisualSpecs = [
  { id: "seamoth", sockets: ["seat_pilot", "module_slot_l", "module_slot_r", "canopy_translucent", "headlights_glow", "propeller"], anims: ["animation.pelagos.seamoth.idle", "animation.pelagos.seamoth.drive"] },
  { id: "prawn_suit", sockets: ["seat_pilot", "arm_left", "arm_right", "canopy_translucent", "jets", "lights_glow"], anims: ["animation.pelagos.prawn_suit.idle", "animation.pelagos.prawn_suit.walk"] },
  { id: "cyclops", sockets: ["seat_helm", "camera_conning_tower", "camera_keel", "camera_screw", "docking_bay", "bay_door_l", "bay_door_r", "bridge_translucent", "propeller"], anims: ["animation.pelagos.cyclops.idle", "animation.pelagos.cyclops.drive"] },
  { id: "mobile_vehicle_bay", sockets: ["root", "platform", "holo_glow"], anims: ["animation.pelagos.mobile_vehicle_bay.idle"] },
  { id: "prawn_drill_arm", sockets: ["arm_socket", "drill_head"], anims: ["animation.pelagos.prawn_drill_arm.drill"] },
  { id: "prawn_grappling_arm", sockets: ["arm_socket", "muzzle_glow", "grapple_claw"], anims: ["animation.pelagos.prawn_grappling_arm.fire"] },
  { id: "prawn_propulsion_arm", sockets: ["arm_socket", "prongs_glow"], anims: ["animation.pelagos.prawn_propulsion_arm.active"] },
  { id: "prawn_torpedo_arm", sockets: ["arm_socket", "launch_tubes", "status_glow"], anims: ["animation.pelagos.prawn_torpedo_arm.fire"] },
  { id: "vehicle_upgrade_console", sockets: ["console", "screens_glow"], anims: [] },
  { id: "neptune_launch_platform", sockets: ["platform", "terminal_glow"], anims: [] },
  { id: "neptune_escape_rocket", sockets: ["gantry", "boosters", "fuel_reserve", "cockpit", "cockpit_glow"], anims: ["animation.pelagos.neptune_escape_rocket.stage_gantry", "animation.pelagos.neptune_escape_rocket.stage_boosters", "animation.pelagos.neptune_escape_rocket.stage_fuel", "animation.pelagos.neptune_escape_rocket.stage_complete"] },
  { id: "lifepod_5", sockets: ["root", "pod", "hatches_glow"], anims: ["animation.pelagos.lifepod_5.float"] },
  { id: "alien_arch", sockets: ["arch", "portal_vortex_translucent", "portal_core_glow"], anims: ["animation.pelagos.alien_arch.dormant", "animation.pelagos.alien_arch.active"] },
  { id: "alien_data_terminal", sockets: ["console", "hologram_glow"], anims: ["animation.pelagos.alien_data_terminal.idle"] },
  { id: "sea_emperor_egg_incubator", sockets: ["platform", "eggs_glow"], anims: ["animation.pelagos.sea_emperor_egg_incubator.idle"] },
  // Tanda 11 (2 large base structures)
  { id: "alien_containment", sockets: ["tank_frame", "tank_translucent", "lighting_glow"], anims: [] },
  { id: "scanner_room_console", sockets: ["projector", "holo_map_translucent", "screens_glow"], anims: ["animation.pelagos.scanner_room_console.idle"] },
  // Tanda 12 (2 tall flora trees + flora animations)
  { id: "bulbo_tree", sockets: ["tree"], anims: ["animation.pelagos.flora.sway", "animation.pelagos.brain_coral.pulse"] },
  { id: "lantern_tree", sockets: ["tree", "fruits_glow"], anims: ["animation.pelagos.lantern_tree.glow"] },
  // Tanda 13 (2 large visual structures + Tanda 13 animations)
  { id: "bulb_bush", sockets: ["bush", "bulbs_glow"], anims: ["animation.pelagos.egg.float", "animation.pelagos.pathfinder_disc.float"] },
  { id: "observatory", sockets: ["structure", "glass_translucent", "lights_glow"], anims: ["animation.pelagos.bulkhead.open", "animation.pelagos.base_hatch.open"] },
];

const attachableIds = [
  "sea_propulsor", "scanner", "habitat_builder", "repair_tool", "laser_cutter", "stasis_rifle", "propulsion_cannon",
  "marine_knife", "thermoblade", "flashlight", "repulsion_cannon", "grav_trap",
  "purple_tablet", "orange_tablet", "blue_tablet", "ion_cube",
  // Tanda 13 (6 wired handheld attachables!)
  "pda", "flare", "fire_extinguisher", "air_bladder", "pathfinder", "creature_decoy",
  // Tanda 7 (1 wired handheld beacon attachable!)
  "beacon",
  // Parte 1C (4 wired 3D P.R.A.W.N. arm attachables!)
  "prawn_drill_arm", "prawn_grappling_arm", "prawn_propulsion_arm", "prawn_torpedo_arm",
  // Phase 2 Audit Wiring (3 wearable O2 tanks + 17 ACU eggs + 17 flora/crops = 37 attachables!)
  "o2_tank_high_capacity", "o2_tank_lightweight", "o2_tank_ultra",
  "egg_stalker", "egg_sand_shark", "egg_gasopod", "egg_rabbit_ray", "egg_spadefish",
  "egg_cuddlefish", "egg_shuttlebug", "creature_egg", "egg_boneshark", "egg_crabsnake",
  "egg_mesmer", "egg_crashfish", "egg_lava_lizard", "egg_jellyray", "egg_crabsquid",
  "egg_ampeel", "egg_reefback",
  "acid_mushroom", "deep_shroom", "gel_sack", "creepvine_sample", "creepvine_seed_cluster",
  "blood_oil", "bulbo_tree", "bulbo_sample", "lantern_fruit", "marblemelon",
  "chinese_potato", "sea_crown_seed", "brain_coral_sample", "ghost_weed_seed",
  "eye_stalk_seed", "fungal_sample", "table_coral_sample",
];

const extraTextures = [
  // Table Coral biome variants (2 extra)
  "textures/blocks/pelagos_table_coral_purple.png",
  "textures/blocks/pelagos_table_coral_green.png",
  // All 16 exact ACU Egg species textures
  "textures/blocks/pelagos_egg_stalker.png",
  "textures/blocks/pelagos_egg_sand_shark.png",
  "textures/blocks/pelagos_egg_gasopod.png",
  "textures/blocks/pelagos_egg_rabbit_ray.png",
  "textures/blocks/pelagos_egg_spadefish.png",
  "textures/blocks/pelagos_egg_cuddlefish.png",
  "textures/blocks/pelagos_egg_shuttlebug.png",
  "textures/blocks/pelagos_egg_boneshark.png",
  "textures/blocks/pelagos_egg_crabsnake.png",
  "textures/blocks/pelagos_egg_mesmer.png",
  "textures/blocks/pelagos_egg_crashfish.png",
  "textures/blocks/pelagos_egg_lava_lizard.png",
  "textures/blocks/pelagos_egg_jellyray.png",
  "textures/blocks/pelagos_egg_crabsquid.png",
  "textures/blocks/pelagos_egg_ampeel.png",
  "textures/blocks/pelagos_egg_reefback.png",
];

const animMap = new Set();
for (const f of fs.readdirSync(path.join(rp, "animations"))) {
  if (!f.endsWith(".json")) continue;
  const j = JSON.parse(fs.readFileSync(path.join(rp, "animations", f), "utf8"));
  for (const k of Object.keys(j.animations || {})) animMap.add(k);
}

const rcMap = new Set(["controller.render.armor"]);
for (const f of fs.readdirSync(path.join(rp, "render_controllers"))) {
  if (!f.endsWith(".json")) continue;
  const j = JSON.parse(fs.readFileSync(path.join(rp, "render_controllers", f), "utf8"));
  for (const k of Object.keys(j.render_controllers || {})) rcMap.add(k);
}

const geoMap = new Map();
for (const sub of ["models/entity", "models/blocks"]) {
  const dir = path.join(rp, sub);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith(".geo.json")) continue;
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    for (const g of j["minecraft:geometry"] || []) geoMap.set(g.description.identifier, `${sub}/${f}`);
  }
}

const terrain = JSON.parse(fs.readFileSync(path.join(rp, "textures/terrain_texture.json"), "utf8")).texture_data;
const errors = [];

const allBpEntCount = fs.readdirSync(bpEntDir).filter((f) => f.endsWith(".json")).length;
if (entityIds.length !== allBpEntCount) errors.push(`Entity count mismatch: ${entityIds.length} vs ${allBpEntCount}`);
for (const id of entityIds) {
  const bpFile = path.join(bpEntDir, id + ".json");
  const ceFile = path.join(rp, "entity", id + ".entity.json");
  if (!fs.existsSync(bpFile)) errors.push("Missing BP entity: " + id);
  if (!fs.existsSync(ceFile)) { errors.push("Missing CE entity: " + id); continue; }
  const bp = JSON.parse(fs.readFileSync(bpFile, "utf8"));
  const ce = JSON.parse(fs.readFileSync(ceFile, "utf8"))["minecraft:client_entity"].description;
  const bpId = bp["minecraft:entity"].description.identifier;
  if (bpId !== "pelagos:" + id || ce.identifier !== bpId) errors.push(`ID mismatch: ${id}`);
  for (const gId of Object.values(ce.geometry || {})) {
    const gf = geoMap.get(gId);
    if (!gf) errors.push(`Missing geo ${gId} for ${id}`);
    else if (JSON.parse(fs.readFileSync(path.join(rp, gf), "utf8")).format_version !== "1.12.0") errors.push(`Bad format_version in ${gf}`);
  }
  for (const tex of Object.values(ce.textures || {})) {
    if (!fs.existsSync(path.join(rp, tex + ".png"))) errors.push(`Missing tex ${tex}.png for ${id}`);
  }
  for (const aId of Object.values(ce.animations || {})) {
    if (!animMap.has(aId)) errors.push(`Missing anim ${aId} for ${id}`);
  }
  for (const rc of ce.render_controllers || []) {
    const k = typeof rc === "string" ? rc : Object.keys(rc)[0];
    if (!rcMap.has(k)) errors.push(`Missing RC ${k} for ${id}`);
  }
}

for (const id of customBlockIds) {
  const b = JSON.parse(fs.readFileSync(path.join(bpBlockDir, `${id}.json`), "utf8"))["minecraft:block"];
  const gId = b.components["minecraft:geometry"];
  const gf = geoMap.get(gId);
  if (!gf) { errors.push(`Missing block geo ${gId} for ${id}`); continue; }
  const gj = JSON.parse(fs.readFileSync(path.join(rp, gf), "utf8"));
  if (gj.format_version !== "1.12.0") errors.push(`Bad format_version in ${gf}`);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const bone of gj["minecraft:geometry"][0].bones) {
    for (const c of bone.cubes || []) {
      minX = Math.min(minX, c.origin[0]); maxX = Math.max(maxX, c.origin[0] + c.size[0]);
      minY = Math.min(minY, c.origin[1]); maxY = Math.max(maxY, c.origin[1] + c.size[1]);
      minZ = Math.min(minZ, c.origin[2]); maxZ = Math.max(maxZ, c.origin[2] + c.size[2]);
    }
  }
  if (maxX - minX > 30 || maxY - minY > 30 || maxZ - minZ > 30) {
    errors.push(`Block ${id} exceeds 30x30x30 bounds: ${(maxX - minX).toFixed(1)}x${(maxY - minY).toFixed(1)}x${(maxZ - minZ).toFixed(1)}`);
  }
  const texKey = b.components["minecraft:material_instances"]["*"].texture;
  const texRel = terrain[texKey]?.textures;
  if (!texRel || !fs.existsSync(path.join(rp, texRel + ".png"))) errors.push(`Missing block texture ${texKey}`);
}

for (const pid of readyPropBlocks) {
  const gf = geoMap.get(`geometry.pelagos.${pid}`);
  if (!gf || !fs.existsSync(path.join(rp, `textures/blocks/pelagos_${pid}.png`))) {
    errors.push(`Missing ready 3D block prop: ${pid}`);
    continue;
  }
  const gj = JSON.parse(fs.readFileSync(path.join(rp, gf), "utf8"));
  if (gj.format_version !== "1.12.0") errors.push(`Bad format_version in ${gf}`);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const bone of gj["minecraft:geometry"][0].bones) {
    for (const c of bone.cubes || []) {
      minX = Math.min(minX, c.origin[0]); maxX = Math.max(maxX, c.origin[0] + c.size[0]);
      minY = Math.min(minY, c.origin[1]); maxY = Math.max(maxY, c.origin[1] + c.size[1]);
      minZ = Math.min(minZ, c.origin[2]); maxZ = Math.max(maxZ, c.origin[2] + c.size[2]);
    }
  }
  if (maxX - minX > 30 || maxY - minY > 30 || maxZ - minZ > 30) {
    errors.push(`Ready prop/flora ${pid} exceeds 30x30x30 bounds: ${(maxX - minX).toFixed(1)}x${(maxY - minY).toFixed(1)}x${(maxZ - minZ).toFixed(1)}`);
  }
}

for (const v of readyVisualSpecs) {
  const gf = geoMap.get(`geometry.pelagos.${v.id}`);
  if (!gf) { errors.push(`Missing visual geo geometry.pelagos.${v.id}`); continue; }
  const gj = JSON.parse(fs.readFileSync(path.join(rp, gf), "utf8"));
  if (gj.format_version !== "1.12.0") errors.push(`Bad format_version in ${gf}`);
  const boneNames = new Set(gj["minecraft:geometry"][0].bones.map((b) => b.name));
  for (const s of v.sockets) {
    if (!boneNames.has(s)) errors.push(`Missing socket bone "${s}" in ${v.id}`);
  }
  if (!fs.existsSync(path.join(rp, "textures/entity", `pelagos_${v.id}.png`))) errors.push(`Missing tex pelagos_${v.id}.png`);
  for (const a of v.anims) {
    if (!animMap.has(a)) errors.push(`Missing anim ${a}`);
  }
}

for (const id of attachableIds) {
  const bpItemFile = path.join(bpItemDir, `${id}.json`);
  const attFile = path.join(rp, "attachables", `pelagos_${id}.json`);
  if (!fs.existsSync(bpItemFile)) errors.push(`Missing BP item for attachable: ${id}`);
  if (!fs.existsSync(attFile)) { errors.push(`Missing attachable JSON: ${id}`); continue; }
  const bpId = JSON.parse(fs.readFileSync(bpItemFile, "utf8"))["minecraft:item"].description.identifier;
  const att = JSON.parse(fs.readFileSync(attFile, "utf8"))["minecraft:attachable"].description;
  if (att.identifier !== bpId) errors.push(`Attachable ID mismatch: ${att.identifier} != ${bpId}`);
  for (const gId of Object.values(att.geometry || {})) {
    const gf = geoMap.get(gId);
    if (!gf) errors.push(`Missing attachable geo ${gId}`);
    else if (JSON.parse(fs.readFileSync(path.join(rp, gf), "utf8")).format_version !== "1.12.0") errors.push(`Bad format_version in ${gf}`);
  }
  for (const tex of Object.values(att.textures || {})) {
    if (tex === "textures/misc/enchanted_actor_glint") continue;
    if (!fs.existsSync(path.join(rp, tex + ".png"))) errors.push(`Missing attachable tex ${tex}.png`);
  }
  for (const aId of Object.values(att.animations || {})) {
    if (!animMap.has(aId)) errors.push(`Missing attachable anim ${aId}`);
  }
  for (const rc of att.render_controllers || []) {
    if (!rcMap.has(rc)) errors.push(`Missing attachable RC ${rc}`);
  }
}

for (const relTex of extraTextures) {
  if (!fs.existsSync(path.join(rp, relTex))) errors.push(`Missing variant/egg texture: ${relTex}`);
}

if (errors.length > 0) {
  console.error("AUDIT ERRORS:\n" + errors.join("\n"));
  process.exit(1);
}
const total = entityIds.length + customBlockIds.length + readyPropBlocks.length + readyVisualSpecs.length + attachableIds.length;
console.log(
  `CROSS-REF AUDIT PASSED: ${entityIds.length}/${allBpEntCount} BP entities + ${customBlockIds.length} wired 3D blocks + ${readyPropBlocks.length} ready props/flora/eggs + ${readyVisualSpecs.length} visual structures/vehicles/arms + ${attachableIds.length} handheld attachables = ${total}/${total} 3D assets (+ ${extraTextures.length} egg/coral variant textures) verified cleanly.`
);
