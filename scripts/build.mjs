import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { BP_SCRIPT_OUT, ROOT_DIR, SRC_ENTRY } from "./config.mjs";

export function createEsbuildOptions(overrides = {}) {
  return {
    entryPoints: [SRC_ENTRY],
    outfile: BP_SCRIPT_OUT,
    bundle: true,
    format: "esm",
    target: "es2022",
    platform: "neutral",
    mainFields: ["module", "main"],
    external: ["@minecraft/server", "@minecraft/server-ui"],
    sourcemap: false,
    minify: false,
    charset: "utf8",
    logLevel: "info",
    ...overrides,
  };
}

export function runTypecheck() {
  const tscEntry = path.join(ROOT_DIR, "node_modules", "typescript", "bin", "tsc");

  const result = spawnSync(process.execPath, [tscEntry, "--noEmit"], {
    cwd: ROOT_DIR,
    stdio: "inherit",
  });

  if (result.status !== 0) {
    throw new Error("La verificación de tipos de TypeScript falló.");
  }
}

export async function runBuild({ typecheck = true } = {}) {
  if (typecheck) {
    runTypecheck();
  }

  fs.mkdirSync(path.dirname(BP_SCRIPT_OUT), { recursive: true });
  await esbuild.build(createEsbuildOptions());
  console.log(`[build] Compilado correctamente -> ${path.relative(ROOT_DIR, BP_SCRIPT_OUT)}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const skipTypecheck = process.argv.includes("--no-typecheck");
  runBuild({ typecheck: !skipTypecheck }).catch((err) => {
    console.error(`[build] Error: ${err.message}`);
    process.exit(1);
  });
}
