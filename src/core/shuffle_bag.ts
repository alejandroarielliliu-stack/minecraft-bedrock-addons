import type { OutcropConfig, WeightedBagEntry } from "../config/outcrop_config.js";

function shuffleArray<T>(items: T[], random: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

/**
 * Construye una bolsa de 8 elementos anidada (Arenisca: 3 Plomo, 3 Plata, 2 Oro)
 * asegurando que las 2 sub-bolsas de 4 contengan al menos 1 de cada mineral,
 * eliminando rachas largas de un mismo recurso.
 */
function buildNestedSandstoneBag(
  weighted: readonly WeightedBagEntry[],
  random: () => number
): string[] {
  const firstHalf: string[] = [];
  const secondHalf: string[] = [];
  let extraInFirst = random() < 0.5;
  for (const entry of weighted) {
    // Repartir los sobrantes impares entre ambas mitades, no todos al final.
    const odd = entry.count % 2 !== 0;
    const half = Math.floor(entry.count / 2) + Number(odd && extraInFirst);
    if (odd) extraInFirst = !extraInFirst;
    const rem = entry.count - half;
    for (let i = 0; i < half; i++) firstHalf.push(entry.itemId);
    for (let i = 0; i < rem; i++) secondHalf.push(entry.itemId);
  }
  return [...shuffleArray(firstHalf, random), ...shuffleArray(secondHalf, random)];
}

function buildCompactCounts(weighted: readonly WeightedBagEntry[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of weighted) {
    counts[entry.itemId] = entry.count;
  }
  return counts;
}

function parseCounts(
  raw: unknown,
  weighted: readonly WeightedBagEntry[]
): Record<string, number> | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    const obj = parsed as Record<string, unknown>;
    const validIds = new Set(weighted.map((w) => w.itemId));
    const counts: Record<string, number> = {};
    let total = 0;
    for (const [key, val] of Object.entries(obj)) {
      if (!validIds.has(key) || typeof val !== "number" || !Number.isInteger(val) || val < 0) {
        return undefined;
      }
      counts[key] = val;
      total += val;
    }
    return total > 0 ? counts : undefined;
  } catch {
    return undefined;
  }
}

function parseExplicitBag(
  raw: unknown,
  weighted: readonly WeightedBagEntry[]
): string[] | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return undefined;
    const validIds = new Set(weighted.map((w) => w.itemId));
    const maxLen = weighted.reduce((acc, w) => acc + w.count, 0);
    if (parsed.length > maxLen) return undefined;
    if (parsed.every((id) => typeof id === "string" && validIds.has(id))) {
      return parsed as string[];
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Extrae 1 ítem de un Shuffle-Bag determinista sin rachas largas (Parte 2 §3.1):
 *  - Bolsas pequeñas/anidadas (Caliza 2, Arenisca 8 anidada, Reefback 10): array barajado explícito.
 *  - Bolsas grandes (Esquisto 200): conteo compacto `{ itemId: remaining }` muestreado sin reemplazo
 *    (matemáticamente idéntico a una bolsa de 200 elementos y < 80 bytes en Dynamic Properties).
 */
export function drawWeightedShuffleBag(
  stored: unknown,
  weighted: readonly [WeightedBagEntry, ...WeightedBagEntry[]],
  random: () => number = Math.random,
  nestedSubBag = false
): { itemId: string; remaining: string } {
  const totalSize = weighted.reduce((acc, w) => acc + w.count, 0);

  // Bolsas grandes (ej. Esquisto 200): almacenamiento compacto por conteos restantes
  if (totalSize > 24 && !nestedSubBag) {
    const counts = parseCounts(stored, weighted) ?? buildCompactCounts(weighted);
    let totalRemaining = 0;
    for (const val of Object.values(counts)) totalRemaining += val;

    let roll = Math.floor(random() * totalRemaining);
    let chosen = weighted[0].itemId;
    for (const entry of weighted) {
      const c = counts[entry.itemId] ?? 0;
      if (roll < c) {
        chosen = entry.itemId;
        counts[entry.itemId] = c - 1;
        break;
      }
      roll -= c;
    }
    return { itemId: chosen, remaining: JSON.stringify(counts) };
  }

  // Bolsas pequeñas o anidadas (Caliza 2, Arenisca 8 anidada, Reefback 10)
  let bag = parseExplicitBag(stored, weighted);
  if (!bag) {
    if (nestedSubBag) {
      bag = buildNestedSandstoneBag(weighted, random);
    } else {
      const expanded: string[] = [];
      for (const entry of weighted) {
        for (let i = 0; i < entry.count; i++) expanded.push(entry.itemId);
      }
      bag = shuffleArray(expanded, random);
    }
  }

  const itemId = bag.pop()!;
  return { itemId, remaining: JSON.stringify(bag) };
}

/** Compatibilidad directa con firma previa de `drawOutcropItem`. */
export function drawOutcropItem(
  stored: unknown,
  pool: OutcropConfig["pool"],
  random: () => number
): { itemId: string; remaining: string } {
  const weighted = pool.map((itemId) => ({ itemId, count: 1 })) as [
    WeightedBagEntry,
    ...WeightedBagEntry[],
  ];
  return drawWeightedShuffleBag(stored, weighted, random, false);
}

/**
 * Parte 2 §3.1 — Grandes Depósitos (Taladro P.R.A.W.N.):
 *   Cianita da 11 chunks por depósito, cada uno con 25% de doble gota (11..22 total).
 */
export function rollLargeDepositKyanite(random: () => number = Math.random): number {
  let total = 0;
  for (let chunk = 0; chunk < 11; chunk++) {
    total += 1;
    if (random() < 0.25) {
      total += 1;
    }
  }
  return total;
}
