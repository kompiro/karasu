// The recorded calls, some of them changed, and which of them stay hidden (#4257).
import { createHash, createHmac } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { randomFrom, type Random } from "../corpus.ts";
import { generatedCalls } from "./generated.ts";
import { readLines } from "./lines.ts";
import { mutateModel, rulesOf, settingsFor } from "./model-mutations.ts";
import { mutateRender } from "./render-mutations.ts";
import { DERIVED, type RenderInput, type RenderUnit } from "./units.ts";
import { VIEW_MUTATIONS } from "./view-mutations.ts";

/** Changed copies made of each recorded call. */
const COPIES: Partial<Record<RenderUnit, number>> = {
  "crossing-marks": 3,
  "label-placement": 3,
  routing: 1,
  render: 1,
  deploy: 3,
  org: 3,
  "org-tree": 3,
  "team-graph": 4,
  matrix: 2,
  compile: 1,
  bundle: 1,
  diff: 2,
};
/** The units that are asked about a whole model. */
const OF_MODEL: readonly RenderUnit[] = ["compile", "bundle"];
/** Those, and the unit asked about two of them. */
const WITH_MODEL: readonly RenderUnit[] = [...OF_MODEL, "diff"];
const COORDINATES = new Set(["x", "y", "width", "height"]);
/** Whole, half and grid steps: what puts two things on the same line, or just off it. */
const STEPS = [1, -1, 0.5, 4, -4, 6, -8, 12, 16, -16, 24, 40, -40, 1 / 3];

type Item = Record<string, unknown>;

/**
 * What else a unit decides by. A call the program really makes has these in few
 * combinations, so rules about the others went unseen until they were changed too.
 */
const FIELDS: Partial<Record<RenderUnit, (items: Item[], random: Random) => void>> = {
  "crossing-marks": (edges, random) => {
    const ids = edges.flatMap((e) => [e.trunkId, e.outTrunkId]).filter((id) => id !== undefined);
    ids.push("", "t");
    for (const edge of edges) {
      const bends = (edge.waypoints as unknown[] | undefined)?.length ?? 0;
      if (random(6) === 0) edge.ghost = random(2) === 0;
      if (random(12) === 0) edge.band = random(2) === 0;
      if (random(20) === 0) edge.cyclic = random(2) === 0;
      if (bends === 0) continue;
      if (random(4) === 0) edge.trunkId = ids[random(ids.length)];
      if (random(4) === 0) edge.outTrunkId = ids[random(ids.length)];
      if (random(6) === 0) edge.trunkJoin = random(bends);
    }
  },
  "label-placement": (labels, random) => {
    for (const label of labels) {
      if (random(5) === 0) label.late = random(2) === 0;
      if (random(5) === 0) label.deferrable = random(2) === 0;
      if (random(8) === 0) label.eligible = random(2) === 0;
      if (random(8) === 0) label.fontSize = 8 + random(12);
    }
  },
};

/** The units whose input is a model's view: changed by what it says, not by coordinates. */
const MUTATE_VIEW: Partial<Record<RenderUnit, (args: unknown[], random: Random) => void>> = {
  render: mutateRender,
  ...VIEW_MUTATIONS,
};

/** Changes what `FIELDS` names, and the order of the first list. */
function mutateFields(call: Pick<RenderInput, "unit" | "args">, random: Random): void {
  const [items] = call.args;
  if (!Array.isArray(items)) return;
  FIELDS[call.unit]?.(items as Item[], random);
  if (FIELDS[call.unit] === undefined || random(2) === 0) return;
  for (let i = items.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
}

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

/**
 * The inputs of the units that are asked about the model of a call, one for each
 * different model, and a call of `compile()` for each that only a bundle drew.
 */
function* derivedCalls(calls: readonly RenderInput[]): Generator<RenderInput> {
  const seen = new Set<string>();
  const digest = (...parts: unknown[]) =>
    createHash("md5").update(JSON.stringify(parts)).digest("base64");
  for (const { unit, args, kind, hidden } of calls) {
    const [file, sheets, options] = args as [unknown, unknown, Record<string, unknown>];
    const { theme, annotationBadgeLabels, displayMode } = options;
    const look = { theme, annotationBadgeLabels, displayMode };
    const own = { kind, hidden };
    // A changed model is drawn whole; its parts are asked about for every other one.
    const isAsked = kind !== "mutated" || digest(args) < "V";
    if (unit === "bundle") {
      const random = randomFrom(digest(args));
      const settings = { ...look, ...settingsFor(file, random) };
      yield {
        ...own,
        unit: "compile",
        args: [file, sheets, settings],
        kind: "mutated",
      };
    }
    if (isAsked && !seen.has(digest(file, sheets, look))) {
      seen.add(digest(file, sheets, look));
      yield { ...own, unit: "styles", args: [file, sheets, look] };
    }
    if (!isAsked || seen.has(digest(file))) continue;
    seen.add(digest(file));
    for (const derived of DERIVED) {
      if (derived !== "styles") yield { ...own, unit: derived, args: [file] };
    }
  }
}

export function buildRenderCorpus(
  recorded: string,
  key: string,
  units: readonly RenderUnit[],
): RenderInput[] {
  const lines = new Set<string>();
  const starts = units.map((unit) => `{"unit":"${unit}"`);
  for (const file of readdirSync(recorded)) {
    for (const line of readLines(join(recorded, file))) {
      if (starts.some((start) => line.startsWith(start))) lines.add(line);
    }
  }
  // Workers finish in any order; the inputs are numbered by content instead.
  const byDigest = [...lines]
    .map((line) => ({
      line,
      digest: createHash("md5").update(line).digest("hex"),
    }))
    .sort((a, b) => (a.digest < b.digest ? -1 : 1));
  const isHidden = (text: string) =>
    createHmac("sha256", key).update(text).digest().readUInt32LE(0) % 10 === 0;
  const generated = generatedCalls()
    .filter(({ unit }) => units.includes(unit))
    .map((call): RenderInput => ({
      ...call,
      kind: "generated",
      hidden: isHidden(JSON.stringify(call)),
    }));
  const ofModels = byDigest.flatMap(({ line }) => {
    const call = JSON.parse(line) as RenderInput;
    return WITH_MODEL.includes(call.unit) ? [call] : [];
  });
  const mutateCall = mutateModel(rulesOf(ofModels));
  const fromProgram = byDigest.flatMap(({ line, digest }) => {
    const { reviewed, ...call } = JSON.parse(line) as Pick<RenderInput, "unit" | "args"> & {
      reviewed?: boolean;
    };
    // The rules are planted by what these show, so none is hidden or changed.
    if (reviewed) return [{ ...call, kind: "reviewed" as const, hidden: false }];
    // A changed call is hidden with the one it was made from.
    // So is every call about one model.
    const isOfModel = WITH_MODEL.includes(call.unit);
    const hidden = isHidden(isOfModel ? JSON.stringify(call.args[0]) : line);
    const random = randomFrom(`${process.env.KARASU_PARITY_SEED ?? ""}${digest}`);
    const out: RenderInput[] = [{ ...call, kind: "recorded", hidden }];
    const seen = new Set([JSON.stringify(call.args)]);
    for (let copy = 0; copy < (COPIES[call.unit] ?? 0); copy++) {
      const args = WITH_MODEL.includes(call.unit)
        ? structuredClone(call.args)
        : (mutate(call.args, random) as unknown[]);
      const changed = { unit: call.unit, args };
      const mutateView = WITH_MODEL.includes(call.unit) ? mutateCall : MUTATE_VIEW[call.unit];
      if (call.unit === "diff" && copy === 0) {
        // The first copy changes the model before, whose settings are not asked for.
        mutateCall([args[3], args[1], {}], random);
      } else if (mutateView) mutateView(changed.args, random);
      // One copy keeps everything but the coordinates.
      else if (copy > 0) mutateFields(changed, random);
      const text = JSON.stringify(changed.args);
      if (seen.has(text)) continue;
      seen.add(text);
      out.push({ ...changed, kind: "mutated", hidden });
    }
    return out;
  });
  const ofModel = fromProgram.filter(({ unit }) => OF_MODEL.includes(unit));
  return [...fromProgram, ...derivedCalls(ofModel), ...generated];
}

/** The same arguments with every coordinate moved by about a billionth. */
export function nudged(args: unknown, seed: string): unknown {
  const random = randomFrom(seed);
  const walk = (value: unknown): unknown => {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(walk);
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) =>
        typeof v === "number" && COORDINATES.has(key)
          ? [key, v + (random(2001) - 1000) * 1e-12]
          : [key, walk(v)],
      ),
    );
  };
  return walk(args);
}
