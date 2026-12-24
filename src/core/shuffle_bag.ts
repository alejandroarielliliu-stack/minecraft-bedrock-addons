import type { OutcropConfig } from "../config/outcrop_config.js";

function readBag(value: unknown, pool: readonly string[]): string[] | undefined {
  if (typeof value !== "string") return undefined;

  try {
    const bag: unknown = JSON.parse(value);
    if (
      Array.isArray(bag) &&
      bag.length > 0 &&
      bag.length <= pool.length &&
      new Set(bag).size === bag.length &&
      bag.every((id) => pool.includes(id))
    ) {
      return bag;
    }
  } catch {
    // Una propiedad dañada se recupera al empezar un ciclo nuevo.
  }
  return undefined;
}

function shuffle(pool: readonly string[], random: () => number): string[] {
  const bag = [...pool];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [bag[i], bag[j]] = [bag[j]!, bag[i]!];
  }
  return bag;
}

/** Sin estado compartido ni dependencia de Bedrock. Solo baraja al iniciar un ciclo. */
export function drawOutcropItem(
  stored: unknown,
  pool: OutcropConfig["pool"],
  random: () => number
): { itemId: string; remaining: string } {
  const bag = readBag(stored, pool) ?? shuffle(pool, random);
  const itemId = bag.pop()!; // Tanto la bolsa validada como el pool tienen al menos un ítem.
  return { itemId, remaining: JSON.stringify(bag) };
}
