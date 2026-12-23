import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";
import { createEsbuildOptions } from "./build.mjs";
import { BP_DIR, BP_SCRIPT_OUT, RP_DIR } from "./config.mjs";
import { deployPacks } from "./deploy.mjs";

let deployTimer = null;

function scheduleDeploy(reason) {
  if (deployTimer) {
    clearTimeout(deployTimer);
  }

  deployTimer = setTimeout(() => {
    deployTimer = null;
    console.log(`[watch] Cambio detectado (${reason}). Desplegando packs...`);
    deployPacks({ allowMissingMinecraft: true });
  }, 200);
}

async function startWatch() {
  fs.mkdirSync(path.dirname(BP_SCRIPT_OUT), { recursive: true });

  const deployPlugin = {
    name: "deploy-on-rebuild",
    setup(build) {
      build.onEnd((result) => {
        if (result.errors.length > 0) {
          console.error(`[watch] Compilación con ${result.errors.length} error(es). Despliegue omitido.`);
          return;
        }
        scheduleDeploy("src/ TypeScript");
      });
    },
  };

  const ctx = await esbuild.context(
    createEsbuildOptions({
      plugins: [deployPlugin],
    })
  );

  await ctx.watch();
  console.log("[watch] Escuchando cambios en src/ y packs/ (Ctrl+C para detener)...");

  const watchers = [];

  for (const [label, dir] of [
    ["behavior_pack", BP_DIR],
    ["resource_pack", RP_DIR],
  ]) {
    const watcher = fs.watch(dir, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      const normalized = filename.replace(/\\/g, "/");
      // Ignorar la salida compilada de esbuild para evitar bucles
      if (label === "behavior_pack" && (normalized === "scripts/main.js" || normalized === "scripts/main.js.map")) {
        return;
      }
      if (path.basename(normalized) === ".gitkeep") {
        return;
      }
      scheduleDeploy(`${label}/${normalized}`);
    });
    watchers.push(watcher);
  }

  const shutdown = async () => {
    console.log("\n[watch] Deteniendo modo desarrollo...");
    for (const watcher of watchers) {
      watcher.close();
    }
    await ctx.dispose();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startWatch().catch((err) => {
  console.error(`[watch] Error: ${err.message}`);
  process.exit(1);
});
