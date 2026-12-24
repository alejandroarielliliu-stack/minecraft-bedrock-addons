export interface OutcropConfig {
  readonly bagKey: "limestone" | "sandstone" | "shale";
  readonly pool: readonly [string, ...string[]];
  readonly rareItems: readonly string[];
  readonly breakSound: "dig.stone" | "dig.deepslate";
}

export const OUTCROPS: ReadonlyMap<string, OutcropConfig> = new Map<string, OutcropConfig>([
  [
    "pelagos:limestone_outcrop",
    {
      bagKey: "limestone",
      pool: ["pelagos:titanium", "minecraft:raw_copper"],
      rareItems: [],
      breakSound: "dig.stone",
    },
  ],
  [
    "pelagos:sandstone_outcrop",
    {
      bagKey: "sandstone",
      pool: ["pelagos:silver", "minecraft:raw_gold", "pelagos:lead"],
      rareItems: ["minecraft:raw_gold"],
      breakSound: "dig.stone",
    },
  ],
  [
    "pelagos:shale_outcrop",
    {
      bagKey: "shale",
      pool: ["minecraft:diamond", "pelagos:lithium", "minecraft:raw_gold"],
      rareItems: ["minecraft:diamond", "pelagos:lithium"],
      breakSound: "dig.deepslate",
    },
  ],
]);
