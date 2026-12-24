import { world } from "@minecraft/server";

/**
 * Margen seguro por debajo del límite de 32,767 bytes por Dynamic Property en Bedrock.
 * Usar caracteres ASCII/UTF-8 acotados a <= 20,000 chars garantiza que incluso con texto
 * multibyte nunca se exceda el límite en mundos o Realms muy explorados.
 */
export const MAX_SHARD_CHARS = 20000;
export const MAX_SHARD_COUNT = 32;

/**
 * Lee una cadena potencialmente particionada en múltiples Dynamic Properties del mundo:
 *   - `<prefix>:count` -> número de fragmentos activos
 *   - `<prefix>:0`, `<prefix>:1`, ... -> fragmentos ordenados
 *
 * Si se pasa `legacyKey` y todavía no existen fragmentos, migra/lee de forma transparente
 * desde la clave monolítica anterior.
 */
export function loadShardedWorldString(prefix: string, legacyKey?: string): string {
  try {
    const countRaw = world.getDynamicProperty(`${prefix}:count`);
    if (typeof countRaw === "number" && Number.isInteger(countRaw) && countRaw > 0) {
      const safeCount = Math.min(countRaw, MAX_SHARD_COUNT);
      const parts: string[] = [];
      for (let i = 0; i < safeCount; i++) {
        const chunk = world.getDynamicProperty(`${prefix}:${i}`);
        if (typeof chunk === "string") {
          parts.push(chunk);
        }
      }
      return parts.join("");
    }
  } catch {
    // Continuar con respaldo legacy si falla la lectura particionada
  }

  if (legacyKey) {
    try {
      const legacy = world.getDynamicProperty(legacyKey);
      if (typeof legacy === "string") {
        return legacy;
      }
    } catch {
      // Ignorar si no existe
    }
  }

  return "";
}

/**
 * Persiste una cadena larga en Dynamic Properties del mundo dividiéndola en fragmentos
 * seguros de hasta `MAX_SHARD_CHARS` caracteres, limpiando fragmentos obsoletos y la
 * clave monolítica anterior (`legacyKey`) si existía.
 */
export function saveShardedWorldString(
  prefix: string,
  payload: string,
  legacyKey?: string
): boolean {
  try {
    const prevCountRaw = world.getDynamicProperty(`${prefix}:count`);
    const prevCount =
      typeof prevCountRaw === "number" && Number.isInteger(prevCountRaw) && prevCountRaw > 0
        ? Math.min(prevCountRaw, MAX_SHARD_COUNT)
        : 0;

    if (payload.length === 0) {
      for (let i = 0; i < prevCount; i++) {
        world.setDynamicProperty(`${prefix}:${i}`, undefined);
      }
      world.setDynamicProperty(`${prefix}:count`, 0);
      if (legacyKey) {
        world.setDynamicProperty(legacyKey, undefined);
      }
      return true;
    }

    const totalShards = Math.min(Math.ceil(payload.length / MAX_SHARD_CHARS), MAX_SHARD_COUNT);

    for (let i = 0; i < totalShards; i++) {
      const start = i * MAX_SHARD_CHARS;
      const slice = payload.slice(start, start + MAX_SHARD_CHARS);
      world.setDynamicProperty(`${prefix}:${i}`, slice);
    }

    for (let i = totalShards; i < prevCount; i++) {
      world.setDynamicProperty(`${prefix}:${i}`, undefined);
    }

    world.setDynamicProperty(`${prefix}:count`, totalShards);

    if (legacyKey) {
      world.setDynamicProperty(legacyKey, undefined);
    }

    return true;
  } catch {
    return false;
  }
}
