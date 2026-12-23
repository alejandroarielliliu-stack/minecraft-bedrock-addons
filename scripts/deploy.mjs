import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runBuild } from "./build.mjs";
import { BP_DIR, PACK_DEPLOY_NAMES, RP_DIR, resolveComMojangDir } from "./config.mjs";

function copyDirectoryClean(sourceDir, targetDir) {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });

  fs.cpSync(sourceDir, targetDir, {
    recursive: true,
    filter: (src) => path.basename(src) !== ".gitkeep",
  });
}

export function deployPacks({ allowMissingMinecraft = false } = {}) {
  const resolved = resolveComMojangDir();

  if (!resolved.exists) {
    const msg = [
      "[deploy] No se encontró la carpeta local de Minecraft Bedrock (com.mojang).",
      "  Rutas comprobadas:",
      ...(resolved.checked ?? [{ source: resolved.source, path: resolved.path }]).map(
        (c) => `    - ${c.source}: ${c.path}`
      ),
      "  Instala y abre Minecraft Bedrock al menos una vez, o define la variable de entorno MINECRAFT_COM_MOJANG.",
    ].join("\n");

    if (allowMissingMinecraft) {
      console.warn(msg);
      return false;
    }

    throw new Error(msg);
  }

  const devBpRoot = path.join(resolved.path, "development_behavior_packs");
  const devRpRoot = path.join(resolved.path, "development_resource_packs");

  fs.mkdirSync(devBpRoot, { recursive: true });
  fs.mkdirSync(devRpRoot, { recursive: true });

  const targetBp = path.join(devBpRoot, PACK_DEPLOY_NAMES.bp);
  const targetRp = path.join(devRpRoot, PACK_DEPLOY_NAMES.rp);

  copyDirectoryClean(BP_DIR, targetBp);
  copyDirectoryClean(RP_DIR, targetRp);

  console.log(`[deploy] Origen detectado: ${resolved.source}`);
  console.log(`[deploy] BP desplegado -> ${targetBp}`);
  console.log(`[deploy] RP desplegado -> ${targetRp}`);
  return true;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const skipBuild = process.argv.includes("--skip-build");

  (async () => {
    if (!skipBuild) {
      await runBuild();
    }
    deployPacks();
  })().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
