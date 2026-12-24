// The recorded calls, some of them changed, and which of them stay hidden (#4257).
import { createHash, createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomFrom } from "../corpus.ts";
import type { RenderInput } from "./units.ts";

const COORDINATES = new Set(["x", "y", "width", "height"]);
/** Whole, half and grid steps: what puts two things on the same line, or just off it. */
const STEPS = [1, -1, 0.5, 4, -4, 6, -8, 12, 16, -16, 24, 40, -40, 1 / 3];

/** The same call with about one coordinate in `rarity` moved and, now and then, an item left out. */
function mutate(args: unknown, random: (below: number) => number): unknown {
  const rarity = [3, 12, 60][random(3)] ?? 3;
  const walk = (value: unknown, depth: number): unknown => {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) {
      const items = value.map((v) => walk(v, depth + 1));
      // Only a list of edges, labels or cards: a line with one point left is no line.
      if (depth === 1 && items.length > 2 && random(4) === 0) items.splice(random(items.length), 1);
      return items;
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => {
        if (typeof v !== "number" || !COORDINATES.has(key) || random(rarity) !== 0)
          return [key, walk(v, depth + 1)];
        const moved = v + (STEPS[random(STEPS.length)] ?? 0);
        return [key, key === "width" || key === "height" ? Math.max(1, moved) : moved];
      }),
    );
  };
  return walk(args, 0);
}

export function buildRenderCorpus(recorded: string, key: string): RenderInput[] {
  const lines = new Set<string>();
  for (const file of readdirSync(recorded)) {
    for (const line of readFileSync(join(recorded, file), "utf8").split("\n")) {
      if (line !== "") lines.add(line);
    }
  }
  // Workers finish in any order; the inputs are numbered by content instead.
  const byDigest = [...lines]
    .map((line) => ({ line, digest: createHash("md5").update(line).digest("hex") }))
    .sort((a, b) => (a.digest < b.digest ? -1 : 1));
  return byDigest.flatMap(({ line, digest }) => {
    const call = JSON.parse(line) as Pick<RenderInput, "unit" | "args">;
    // A changed call is hidden with the one it was made from.
    const hidden = createHmac("sha256", key).update(line).digest().readUInt32LE(0) % 10 === 0;
    const changed = mutate(call.args, randomFrom(digest)) as unknown[];
    return [
      { ...call, kind: "recorded" as const, hidden },
      ...(JSON.stringify(changed) === JSON.stringify(call.args)
        ? []
        : [{ unit: call.unit, args: changed, kind: "mutated" as const, hidden }]),
    ];
  });
}
