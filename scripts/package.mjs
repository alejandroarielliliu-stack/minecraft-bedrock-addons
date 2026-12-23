import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { runBuild } from "./build.mjs";
import { BP_DIR, DIST_DIR, PACK_DEPLOY_NAMES, ROOT_DIR, RP_DIR } from "./config.mjs";

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    (Math.floor(date.getSeconds() / 2) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function normalizeVersionTuple(version) {
  if (Array.isArray(version) && version.length === 3 && version.every((n) => Number.isInteger(n))) {
    return [...version];
  }
  return [1, 0, 0];
}

/**
 * Incrementa el último dígito (patch) en ambos manifest.json (BP y RP) y en package.json
 * para evitar el error "Pack duplicado detectado" al reinstalar en Android/Bedrock.
 */
function syncAndOptionallyBumpVersion({ bump }) {
  const bpManifestPath = path.join(BP_DIR, "manifest.json");
  const rpManifestPath = path.join(RP_DIR, "manifest.json");
  const pkgPath = path.join(ROOT_DIR, "package.json");

  const bpManifest = readJson(bpManifestPath);
  const rpManifest = readJson(rpManifestPath);
  const rpUuid = rpManifest?.header?.uuid;

  const bpVer = normalizeVersionTuple(bpManifest?.header?.version);
  const rpVer = normalizeVersionTuple(rpManifest?.header?.version);

  // Tomar siempre la versión más alta entre BP y RP para mantenerlos sincronizados
  const baseVer =
    bpVer[0] !== rpVer[0]
      ? bpVer[0] > rpVer[0]
        ? bpVer
        : rpVer
      : bpVer[1] !== rpVer[1]
        ? bpVer[1] > rpVer[1]
          ? bpVer
          : rpVer
        : bpVer[2] >= rpVer[2]
          ? bpVer
          : rpVer;

  const nextVer = bump ? [baseVer[0], baseVer[1], baseVer[2] + 1] : [...baseVer];
  const prevStr = baseVer.join(".");
  const nextStr = nextVer.join(".");

  const applyVersionToManifest = (manifest, versionTuple, targetRpUuid) => {
    manifest.header.version = [...versionTuple];
    if (Array.isArray(manifest.modules)) {
      for (const mod of manifest.modules) {
        if (Array.isArray(mod.version)) {
          mod.version = [...versionTuple];
        }
      }
    }
    if (targetRpUuid && Array.isArray(manifest.dependencies)) {
      for (const dep of manifest.dependencies) {
        if (dep.uuid === targetRpUuid) {
          dep.version = [...versionTuple];
        }
      }
    }
  };

  if (bump || bpVer.join(".") !== nextStr || rpVer.join(".") !== nextStr) {
    applyVersionToManifest(bpManifest, nextVer, rpUuid);
    applyVersionToManifest(rpManifest, nextVer, null);
    writeJson(bpManifestPath, bpManifest);
    writeJson(rpManifestPath, rpManifest);

    if (fs.existsSync(pkgPath)) {
      const pkg = readJson(pkgPath);
      pkg.version = nextStr;
      writeJson(pkgPath, pkg);
    }

    if (bump) {
      console.log(
        `[package] Versión incrementada automáticamente: ${prevStr} -> ${nextStr} (usa --no-bump para mantenerla)`
      );
    }
  }

  return nextStr;
}

function collectFiles(dir, zipPrefix, entries) {
  const items = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  for (const item of items) {
    if (item.name === ".gitkeep" || item.name.endsWith(".map")) {
      continue;
    }

    const fullPath = path.join(dir, item.name);
    const zipPath = `${zipPrefix}/${item.name}`.replace(/\\/g, "/");

    if (item.isDirectory()) {
      collectFiles(fullPath, zipPath, entries);
    } else if (item.isFile()) {
      const stat = fs.statSync(fullPath);
      const data = fs.readFileSync(fullPath);

      if (item.name.endsWith(".json")) {
        try {
          JSON.parse(data.toString("utf8"));
        } catch (err) {
          throw new Error(
            `JSON inválido en ${path.relative(ROOT_DIR, fullPath)}: ${err.message}`
          );
        }
      }

      entries.push({ zipPath, data, mtime: stat.mtime });
    }
  }
}

function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.zipPath, "utf8");
    const rawData = entry.data;
    const compressedData = rawData.length > 0 ? zlib.deflateRawSync(rawData, { level: 9 }) : rawData;
    const method = rawData.length > 0 ? 8 : 0;
    const crc = crc32(rawData);
    const { dosTime, dosDate } = toDosDateTime(entry.mtime);
    const flags = 0x0800; // UTF-8 filename

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressedData.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressedData);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressedData.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressedData.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

async function runPackage() {
  const args = process.argv.slice(2);
  const bump = !args.includes("--no-bump");
  const cleanDist = args.includes("--clean");

  await runBuild();
  const versionStr = syncAndOptionallyBumpVersion({ bump });

  const entries = [];
  collectFiles(BP_DIR, PACK_DEPLOY_NAMES.bp, entries);
  collectFiles(RP_DIR, PACK_DEPLOY_NAMES.rp, entries);

  fs.mkdirSync(DIST_DIR, { recursive: true });
  if (cleanDist) {
    for (const file of fs.readdirSync(DIST_DIR)) {
      if (file.endsWith(".mcaddon")) {
        fs.rmSync(path.join(DIST_DIR, file), { force: true });
      }
    }
  }

  const outPath = path.join(DIST_DIR, `pelagos_v${versionStr}.mcaddon`);
  const zipBuffer = buildZipBuffer(entries);
  fs.writeFileSync(outPath, zipBuffer);

  const sizeKb = (zipBuffer.length / 1024).toFixed(1);
  console.log(
    `[package] Empaquetado correctamente (${entries.length} archivos, ${sizeKb} KB) -> ${path.relative(ROOT_DIR, outPath)}`
  );
}

runPackage().catch((err) => {
  console.error(`[package] Error: ${err.message}`);
  process.exit(1);
});
