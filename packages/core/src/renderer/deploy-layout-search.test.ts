/**
 * The deploy view tells the width-budget search when widening cannot change it
 * (#2792). `searchWidthBudget` is wrapped so each test reads how many budgets a
 * view was placed for, and every run that claims `exhausted` is placed again at
 * every later candidate: a run that comes out different there was stopped too
 * early, and the diagram would have lost a smaller canvas (TPL-2593).
 *
 * The budget reaches the deploy placement through two wraps, the containers of a
 * block and the units inside one container, and each of the three kinds of block
 * (DAG layer, job band, unclassified) has to pass the answer on. The cut cases
 * below each leave one of those as the only reason to keep searching.
 */
import { isDeepStrictEqual } from "node:util";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeployNode, DeployNodeKind } from "../types/ast.js";
import { extractModelDeployView, type DeployViewSlice } from "../view/deploy-view-extract.js";
import { candidateWidthBudgets } from "./aspect-search.js";
import { layoutDeploy } from "./deploy-layout.js";
import { loadExampleCorpus } from "./fixtures/example-corpus.js";

const FLOOR = 1200;
const LADDER = candidateWidthBudgets(FLOOR);

const seen = { budgets: [] as number[], stoppedTooEarly: [] as number[], ignoreExhausted: false };
vi.mock("./aspect-search.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./aspect-search.js")>();
  const wrapped: typeof mod.searchWidthBudget = (place, size, opts) =>
    mod.searchWidthBudget(
      (budget) => {
        seen.budgets.push(budget);
        return place(budget);
      },
      (run) => {
        const measured = size(run);
        const budget = seen.budgets.at(-1)!;
        if (measured.exhausted) {
          for (const wider of mod.candidateWidthBudgets(opts.floor).filter((b) => b > budget)) {
            if (!isDeepStrictEqual(place(wider), run)) seen.stoppedTooEarly.push(budget);
          }
        }
        return seen.ignoreExhausted ? { ...measured, exhausted: false } : measured;
      },
      opts,
    );
  return { ...mod, searchWidthBudget: wrapped };
});

beforeEach(() => {
  seen.budgets = [];
  seen.stoppedTooEarly = [];
  seen.ignoreExhausted = false;
});

const LOC = { start: { line: 1, column: 0, offset: 0 }, end: { line: 1, column: 0, offset: 0 } };

function units(n: number, opts: { label?: string; kind?: DeployNodeKind } = {}): DeployNode[] {
  return Array.from({ length: n }, (_u, i) => ({
    kind: opts.kind ?? ("oci" as const),
    id: `u${i}`,
    label: opts.label,
    properties: {},
    loc: LOC,
  }));
}

/** `count` containers holding `held` units each, all in one block. */
function containers(
  count: number,
  held: () => DeployNode[],
  kindBand?: "job",
): DeployViewSlice["containers"] {
  return Array.from({ length: count }, (_c, i) => ({
    serviceId: `C${i}`,
    serviceLabel: `C${i}`,
    units: held(),
    ...(kindBand ? { kindBand } : {}),
  }));
}

function slice(partial: Partial<DeployViewSlice>): DeployViewSlice {
  return {
    deployLabel: "prod",
    containers: [],
    unclassifiedUnits: [],
    ghostEdges: [],
    ...partial,
  };
}

const WIDE =
  "A deploy unit whose label is long enough to fill half of the floor row budget by itself";

describe("layoutDeploy stops the width-budget search once widening is moot (#2792)", () => {
  it.each([
    ["an empty view", slice({})],
    ["one container", slice({ containers: containers(1, () => units(2)) })],
    // Nine containers break into rows of three on the column count alone.
    ["rows broken by the column count only", slice({ containers: containers(9, () => units(1)) })],
    ["a full unit grid that fits", slice({ containers: containers(1, () => units(12)) })],
    // Five units make rows of three and two: the last row is short, not cut.
    ["a unit grid with a short last row", slice({ containers: containers(1, () => units(5)) })],
    [
      "a layer, a job band and an unclassified row that all fit",
      slice({
        containers: [
          ...containers(2, () => units(1)),
          { ...containers(1, () => units(1, { kind: "job" }), "job")[0], serviceId: "J" },
        ],
        unclassifiedUnits: units(4),
      }),
    ],
  ])("places %s once", (_name, view) => {
    const result = layoutDeploy(view);
    expect(seen.budgets).toEqual([FLOOR]);
    expect(result.widthBound).toBe(false);
    expect(result.widthBudget).toBe(FLOOR);
    expect(seen.stoppedTooEarly).toEqual([]);
  });

  const wideUnits = () => units(9, { label: WIDE });
  it.each([
    [
      "containers of a layer",
      slice({ containers: containers(4, () => units(1, { label: WIDE })) }),
    ],
    ["units inside a layer's container", slice({ containers: containers(1, wideUnits) })],
    [
      "containers of the job band",
      slice({ containers: containers(4, () => units(1, { label: WIDE, kind: "job" }), "job") }),
    ],
    ["units inside the job band", slice({ containers: containers(1, wideUnits, "job") })],
    ["units of the unclassified container", slice({ unclassifiedUnits: wideUnits() })],
  ])("keeps searching while the budget cuts the %s", (_name, view) => {
    const result = layoutDeploy(view);
    expect(seen.budgets.length).toBeGreaterThan(1);
    expect(seen.budgets).toEqual(LADDER.slice(0, seen.budgets.length));
    expect(seen.stoppedTooEarly).toEqual([]);

    // The same view with every budget tried keeps the same one.
    seen.ignoreExhausted = true;
    const full = layoutDeploy(view);
    expect(result).toEqual(full);
  });

  it("settles on the canvas the whole ladder settles on, for every example", async () => {
    const views = (await loadExampleCorpus())
      .map((entry) => ({ name: entry.name, view: extractModelDeployView(entry.krsFile) }))
      .filter((v): v is { name: string; view: DeployViewSlice } => !!v.view);
    expect(views.length).toBeGreaterThan(10);

    const differing: string[] = [];
    let placedOnce = 0;
    for (const { name, view } of views) {
      seen.budgets = [];
      seen.ignoreExhausted = false;
      const result = layoutDeploy(view);
      if (seen.budgets.length === 1) placedOnce++;
      seen.ignoreExhausted = true;
      if (!isDeepStrictEqual(result, layoutDeploy(view))) differing.push(name);
    }
    expect(differing).toEqual([]);
    expect(seen.stoppedTooEarly).toEqual([]);
    expect(placedOnce).toBeGreaterThan(0);
  }, 60_000);
});
