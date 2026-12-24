// Rules changed in the TypeScript source to show that the inputs reach them
// (TPL-2598). `faults.ts` changes answers, which shows that the comparison sees
// a difference; a rule no input reaches would still pass. These are the ones an
// independent review found unseen, or seen by a single input.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

export const RULES: Record<string, Rule> = {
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
