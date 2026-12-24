// Rules changed in the TypeScript source to show that the inputs reach them
// (TPL-2598). `faults.ts` changes answers, which shows that the comparison sees
// a difference; a rule no input reaches would still pass. These are the ones an
// independent review found unseen, or seen by a single input.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import reviewed from "./routing-rules.json" with { type: "json" };
import type { RenderUnit } from "./units.ts";

interface Rule {
  unit: RenderUnit;
  file: string;
  from: string;
  to: string;
}
const crossing = (from: string, to: string): Rule => ({
  unit: "crossing-marks",
  file: "renderer/crossing-marks.ts",
  from,
  to,
});
const label = (from: string, to: string, file = "label-placement"): Rule => ({
  unit: "label-placement",
  file: `renderer/${file}.ts`,
  from,
  to,
});

const routing = (file: string, from: string, to: string): Rule => ({
  unit: "routing",
  file: `renderer/${file}.ts`,
  from,
  to,
});

/**
 * Rules of the routing that an independent review found noticed too little (`line`
 * in the reference then), as far as the made-up canvases reach them now.
 */
const ofReview = Object.fromEntries(
  reviewed.map(({ line, file, from, to }, i) => [
    `${file}:${line} (${i})`,
    { unit: "routing" as const, file, from, to },
  ]),
);

export const RULES: Record<string, Rule> = {
  ...ofReview,
  "fan-in and fan-out trunks share a key": crossing("`out:${", "`in:${"),
  "an empty trunk id is none": crossing("edge.trunkId !== undefined && wps", "edge.trunkId && wps"),
  "the source trunk wins over the target trunk": crossing(
    "if (edge.trunkId !== undefined && wps",
    "if (edge.outTrunkId === undefined && edge.trunkId !== undefined && wps",
  ),
  "bands sorted without their count": crossing(" || a.count - b.count", ""),
  "no count where two edges meet at the spine head": crossing("|| headCount >= 2", ""),
  "several counts on one point": crossing("if (junctionSeen.has(key)) continue;", ""),
  "labels placed in list order": label("|| a.index - b.index,", ","),
  "ghost labels not placed last": label(
    "Number(a.late === true) - Number(b.late === true) || ",
    "",
  ),
  "a costlier near seat taken": label(
    "near.cost < COLLISION_COST && near.cost <= seat.cost",
    "near.cost < COLLISION_COST",
  ),
  "frames looked for too near": label(
    "maxShift * Math.SQRT2 + Math.hypot(box.width / 2 + h",
    "maxShift + Math.hypot(box.width / 2 + h",
  ),
  "touching boxes overlap": label(
    "a.x < b.x + b.width - 1e-6",
    "a.x < b.x + b.width + 1e-6",
    "label-geometry",
  ),
  "stub seats near the middle only": routing(
    "edge-routing-groups",
    'seats === "whole-side" ? Math.ceil(box.width / 2 / TRUNK_LANE_GAP) : 3',
    "3",
  ),
  "a box kept under another key has ports": routing(
    "edge-routing-groups",
    "asNode === node ? ports?.(asNode) : undefined",
    "ports?.(node)",
  ),
  "band lanes on a held corridor, right": routing(
    "edge-routing-gutter-lanes",
    "Number.isFinite(heldRight)",
    "false",
  ),
  "band lanes on a held corridor, left": routing(
    "edge-routing-gutter-lanes",
    "Number.isFinite(heldLeft)",
    "false",
  ),
  "a port slides on any outline": routing(
    "band-routing",
    "if (!onOutline(",
    "if (false && !onOutline(",
  ),
  "no step just past a box": routing("band-routing", "...past.sort(", "...[].sort("),
  "ids ordered by code point": routing(
    "edge-routing-groups",
    "return a.from < b.from ?",
    "const by = (p: string, q: string) => Buffer.compare(Buffer.from(p), Buffer.from(q));\n  if (a.from !== b.from || a.to !== b.to) return by(a.from, b.from) || by(a.to, b.to);\n  return a.from < b.from ?",
  ),
};

/** Copies the core at `from` to `into` with one rule changed. */
export function plantRule(from: string, into: string, name: string): void {
  const rule = RULES[name];
  if (rule === undefined) throw new Error(`no rule named ${name}`);
  cpSync(from, into, { recursive: true, filter: (path) => !path.endsWith(".test.ts") });
  const file = join(into, rule.file);
  const source = readFileSync(file, "utf8");
  if (source.split(rule.from).length !== 2) {
    throw new Error(`${rule.file} does not have "${rule.from}" exactly once`);
  }
  writeFileSync(
    file,
    source.replace(rule.from, () => rule.to),
  );
}
