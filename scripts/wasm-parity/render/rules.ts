// Rules changed in the TypeScript source to show that the inputs reach them
// (TPL-2598). `faults.ts` changes answers, which shows that the comparison sees
// a difference; a rule no input reaches would still pass. These are the ones an
// independent review found unseen, or seen by a single input.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import cases from "./reviewed-cases.json" with { type: "json" };
import viewRules from "./reviewed-view-rules.json" with { type: "json" };
import reviewed from "./routing-rules.json" with { type: "json" };
import type { ReviewedCase } from "./reviewed-cases.ts";
import type { RenderInput, RenderUnit } from "./units.ts";

interface Rule {
  unit: RenderUnit;
  /** The inputs that have to notice it, where not all of the unit are asked. */
  kind?: RenderInput["kind"];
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

// The routing has far more inputs, and the made-up ones reach all of its rules.
const routing = (file: string, from: string, to: string): Rule => ({
  unit: "routing",
  kind: "generated",
  file: `renderer/${file}.ts`,
  from,
  to,
});

/** A rule of a view beside the system view. */
const view =
  (unit: RenderUnit, file: string) =>
  (from: string, to: string): Rule => ({
    unit,
    file: `renderer/${file}.ts`,
    from,
    to,
  });
const deploy = view("deploy", "deploy-layout");
const org = view("org", "org-renderer");
const orgTree = view("org-tree", "org-tree-layout");
const teamGraph = view("team-graph", "team-dependency-graph");
const matrix = view("matrix", "matrix-svg");

/**
 * Rules of the routing that an independent review found noticed too little (`line`
 * in the reference then), as far as the made-up canvases reach them now.
 */
const ofReview = Object.fromEntries(
  reviewed.map(({ line, file, from, to }, i) => [
    `${file}:${line} (${i})`,
    { unit: "routing" as const, kind: "generated" as const, file, from, to },
  ]),
);

/** The rule of each reviewed case. */
const ofCases = Object.fromEntries(
  (cases as ReviewedCase[]).map(({ name, file, from, to }, i) => [
    `case ${i}: ${name ?? file}`,
    { unit: "render" as const, kind: "reviewed" as const, file, from, to },
  ]),
);

/** The rules `reviewed-views.ts` calls the views for. */
const ofViews = Object.fromEntries(
  viewRules.map(({ unit, ...rule }, i) => [
    `${unit} ${i}: ${rule.file}`,
    { ...rule, unit: unit as RenderUnit, kind: "reviewed" as const },
  ]),
);

export const RULES: Record<string, Rule> = {
  ...ofCases,
  ...ofViews,
  ...ofReview,
  "fan-in and fan-out trunks share a key": crossing("`out:${", "`in:${"),
  "an empty trunk id is none": crossing(
    "edge.trunkId !== undefined && wps",
    "edge.trunkId && wps",
  ),
  "the source trunk wins over the target trunk": crossing(
    "if (edge.trunkId !== undefined && wps",
    "if (edge.outTrunkId === undefined && edge.trunkId !== undefined && wps",
  ),
  "bands sorted without their count": crossing(" || a.count - b.count", ""),
  "no count where two edges meet at the spine head": crossing(
    "|| headCount >= 2",
    "",
  ),
  "several counts on one point": crossing(
    "if (junctionSeen.has(key)) continue;",
    "",
  ),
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
  "no step just past a box": routing(
    "band-routing",
    "...past.sort(",
    "...[].sort(",
  ),
  "ids ordered by code point": routing(
    "edge-routing-groups",
    "return a.from < b.from ?",
    "const by = (p: string, q: string) => Buffer.compare(Buffer.from(p), Buffer.from(q));\n  if (a.from !== b.from || a.to !== b.to) return by(a.from, b.from) || by(a.to, b.to);\n  return a.from < b.from ?",
  ),
  "one container more in a row": deploy(
    "colInRow >= columnCount",
    "colInRow > columnCount",
  ),
  "a unit twice in a container": deploy(
    "if (griddedKeys.has(key)) return false;",
    "",
  ),
  "job containers stay on the graph": deploy(
    'classifiedGroups.filter((g) => g.kindBand !== "job")',
    "classifiedGroups",
  ),
  "no line upwards": deploy(
    "} else if (from.y > to.y) {",
    "} else if (false) {",
  ),
  "a wrap by width not reported": deploy(
    "if (!reachedColumnCap) widthBound = true;",
    "",
  ),
  "no room below the last row": deploy(
    "currentY = currentY - ROW_GAP + OUTER_PADDING;",
    "",
  ),
  "a schedule is no description": view("deploy", "deploy-unit-grid")(
    "p.runtime ?? p.type ?? p.image ?? p.schedule",
    "p.runtime ?? p.type ?? p.image",
  ),
  "three units are gridded": view("deploy", "deploy-unit-grid")(
    "units.length <= MAX_SINGLE_COLUMN_UNITS",
    "units.length < MAX_SINGLE_COLUMN_UNITS",
  ),
  "three owned nodes above the counts": org(
    "team.properties.owns.length > 3 && hasCountText ? 2 : 3",
    "3",
  ),
  "one diff state for teams of one id": org(
    "options?.teamDiffState?.get(team) ?? options;\n  const teamDiff = diffState?.nodeDiffState?.get(team.id);\n  const {",
    "options;\n  const teamDiff = diffState?.nodeDiffState?.get(team.id);\n  const {",
  ),
  "two members in the singular": org(
    'memberCount > 1 ? "s"',
    'memberCount > 2 ? "s"',
  ),
  "a team linked by its bare id": view("org", "org-card")(
    "path ? nodePathRefId(path) : team.id",
    "team.id",
  ),
  "no grid-columns for members": orgTree(
    "hint !== undefined && hint > 0 ? hint : MEMBERS_PER_ROW",
    "MEMBERS_PER_ROW",
  ),
  "members right below the sub-teams": orgTree(
    "childrenBlockHeight += V_GAP + mh;",
    "childrenBlockHeight += mh;",
  ),
  "a row of members lower than its team": orgTree(
    "return Math.max(TEAM_H, childrenBlockHeight);",
    "return childrenBlockHeight || TEAM_H;",
  ),
  "two dependencies of a pair on one curve": teamGraph(
    "rankOfPair.get(pair) ?? 0",
    "0",
  ),
  "a skipped column passed above": teamGraph(
    "const forward = gap > H_GAP;",
    "const forward = false;",
  ),
  "overlaps not counted": teamGraph(
    "(report.overlaps?.length ?? 0) > 0",
    "false",
  ),
  "a nested pair drawn in full": teamGraph(
    'dep.relation === "nested"',
    "false",
  ),
  "a write cell unmarked": matrix("if (cell.isWrite) return WRITE_FILL;", ""),
  "an undeclared cell unmarked": matrix(
    "!cell.declared && cell.recognized.size === 0 && !cell.hasUnknown",
    "false",
  ),
  "an emoji as wide as a kanji": matrix("code >= 0x20000", "code >= 0x10000"),
  "no note on rows left out": matrix(
    "if (matrix.omitted.rows > 0)",
    "if (false)",
  ),
  "unknown verbs in their first order": matrix(
    "Array.from(set).sort()",
    "Array.from(set)",
  ),
};

/** Copies the core at `from` to `into` with one text of `file` changed. */
function changedCore(
  from: string,
  into: string,
  change: Omit<Rule, "unit">,
): void {
  cpSync(from, into, {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts"),
  });
  // As in the checkout: without it the modules load in another way, past the hook on `layout()`.
  writeFileSync(join(into, "package.json"), '{ "type": "module" }');
  const file = join(into, change.file);
  const source = readFileSync(file, "utf8");
  if (source.split(change.from).length !== 2) {
    throw new Error(
      `${change.file} does not have "${change.from}" exactly once`,
    );
  }
  writeFileSync(
    file,
    source.replace(change.from, () => change.to),
  );
}

/** Copies the core at `from` to `into` with one rule changed. */
export function plantRule(from: string, into: string, name: string): void {
  const rule = RULES[name];
  if (rule === undefined) throw new Error(`no rule named ${name}`);
  changedCore(from, into, rule);
}

/** Copies the core at `from` to `into` with every text wider by the given share. */
export function widerText(from: string, into: string, share: number): void {
  changedCore(from, into, {
    file: "renderer/rendering-constants.ts",
    from: "export const CHAR_WIDTH = 9;",
    to: `export const CHAR_WIDTH = ${9 * (1 + share)};`,
  });
}
