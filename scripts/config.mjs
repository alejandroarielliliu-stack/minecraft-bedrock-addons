import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, "..");
export const SRC_ENTRY = path.join(ROOT_DIR, "src", "main.ts");
export const PACKS_DIR = path.join(ROOT_DIR, "packs");
export const BP_DIR = path.join(PACKS_DIR, "behavior_pack");
export const RP_DIR = path.join(PACKS_DIR, "resource_pack");
export const BP_SCRIPT_OUT = path.join(BP_DIR, "scripts", "main.js");
export const DIST_DIR = path.join(ROOT_DIR, "dist");

export const PACK_DEPLOY_NAMES = {
  bp: "pelagos_bp",
  rp: "pelagos_rp",
};

/**
 * Resuelve la ruta de la carpeta `com.mojang` de Minecraft Bedrock en Windows.
 * Prioridad:
 *   1. Variable de entorno MINECRAFT_COM_MOJANG
 *   2. Ruta clásica UWP (%LOCALAPPDATA%\Packages\Microsoft.MinecraftUWP_8wekyb3d8bbwe\LocalState\games\com.mojang)
 *   3. Ruta moderna GDK (%APPDATA%\Minecraft Bedrock\Users\Shared\games\com.mojang)
 */
export function resolveComMojangDir() {
  const custom = process.env.MINECRAFT_COM_MOJANG?.trim();
  if (custom) {
    return { path: custom, source: "MINECRAFT_COM_MOJANG", exists: fs.existsSync(custom) };
  }

  const localAppData = process.env.LOCALAPPDATA ?? "";
  const appData = process.env.APPDATA ?? "";

  const candidates = [
    {
      source: "UWP (Microsoft Store)",
      path: path.join(
        localAppData,
        "Packages",
        "Microsoft.MinecraftUWP_8wekyb3d8bbwe",
        "LocalState",
        "games",
        "com.mojang"
      ),
    },
    {
      source: "GDK (Minecraft Bedrock)",
      path: path.join(appData, "Minecraft Bedrock", "Users", "Shared", "games", "com.mojang"),
    },
  ];

  for (const candidate of candidates) {
    if (candidate.path && fs.existsSync(candidate.path)) {
      return { ...candidate, exists: true };
    }
  }

  return {
    path: candidates[0].path,
    source: "No detectada (UWP/GDK)",
    exists: false,
    checked: candidates,
  };
}
