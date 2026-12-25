// The units the rendering port is split into (#4257).
// Each names the function whose arguments are recorded while the TypeScript
// version runs, and turns a call into the value that is compared.

import { differences } from "./compare.ts";
import {
  captureLayout,
  captureRender,
  restoreRender,
  restoreShared,
  type Json,
} from "./render-call.ts";
import {
  captureBundle,
  captureCompile,
  captureDiff,
  compiled,
  deployPages,
  diffed,
  drawn,
  entityPages,
  orgPages,
  restoreModel,
  restoreModels,
  styles,
  systemPages,
  tables,
  type ModelModules,
} from "./model-calls.ts";
import { routing } from "./routing.ts";
import { svgParts } from "./svg.ts";
import { captureDeploy, captureDeployLayout, captureOrg, captureOrgTree } from "./view-calls.ts";

export type RenderUnit =
  | "crossing-marks"
  | "label-placement"
  | "routing"
  | "render"
  | "deploy"
  | "org"
  | "org-tree"
  | "team-graph"
  | "matrix"
  | "system-pages"
  | "entity-pages"
  | "deploy-pages"
  | "org-pages"
  | "tables"
  | "styles"
  | "compile"
  | "bundle"
  | "diff";

/**
 * `recorded`: a call the core tests or the drawn models made. `reviewed`: one that
 * draws a case of `reviewed-cases.json`. `mutated`: one of
 * those with coordinates, sizes or flags changed, or an item left out.
 * `generated`: made up by `generated.ts`.
 */
export interface RenderInput {
  unit: RenderUnit;
  kind: "recorded" | "reviewed" | "mutated" | "generated";
  /** Encoded by `encode.ts`. */
  args: unknown[];
  hidden: boolean;
}

/** What a side answered, encoded; `missing` for a unit it does not have. */
export type Answer = { value: unknown } | { error: string } | { missing: true };

/** One unit's entry point: the recorded arguments in, the compared value out. */
export type RenderSide = Partial<Record<RenderUnit, (args: unknown[]) => unknown>>;

type Function_ = (...args: unknown[]) => unknown;

interface PortSide {
  spans: readonly { from: number; to: number }[];
  depth: number | ((along: number) => number);
}
export type PortFrame = Record<"top" | "right" | "bottom" | "left", PortSide>;

/** What a unit needs of the core beside its entry point, from the same checkout. */
export interface CoreParts {
  /** The port frame of a rectangle; the routing asks whether a card has this very object. */
  bbox: PortFrame;
  /** The port frames of the shapes that declare one, by name. */
  shapes: ReadonlyMap<string, (width: number, height: number) => PortFrame>;
  /** The resolved styles of a model with no nodes and no sheet. */
  blankStyles: Record<string, unknown>;
  /** What the last `layout()` that `draw` runs answered, as it was then. */
  layoutOf: (draw: () => unknown) => unknown;
  /** The modules the units of the model call; the recording has no use for them. */
  model?: ModelModules;
}

type Capture = (
  args: unknown[],
  core: CoreParts,
) => { args: unknown[]; finish?: () => unknown[] } | undefined;

/** A function whose calls are recorded. */
interface Source {
  module: string;
  name: string;
  /** Not exported by its module: it is made so where it is called. */
  isPrivate?: boolean;
  capture?: Capture;
}

/** What a unit that draws gives, encoded: the SVG, and what else it answers. */
interface Drawing {
  svg: string;
  [field: string]: unknown;
}
/** The SVG has two decimals: half a step from the coordinates, and half from the rounding. */
const SVG_TOLERANCE = 0.02 + 1e-6;

/** Of a whole model: nothing but its SVG holds coordinates. */
const compareExactly = (expected: unknown, actual: unknown) => differences(expected, actual, 5, 0);
const compareDrawnModels = (expected: unknown, actual: unknown) =>
  compareDrawings(expected, actual, 0);

function compareDrawings(expected: unknown, actual: unknown, tolerance?: number): string[] {
  const { svg: a, ...expectedRest } = expected as Drawing;
  const { svg: b, ...actualRest } = actual as Partial<Drawing>;
  const placed = differences(expectedRest, actualRest, 5, tolerance);
  if (a === b) return placed;
  const inSvg = differences(svgParts(a), svgParts(String(b)), 5, SVG_TOLERANCE);
  return [...placed, ...inSvg.map((difference) => `.svg${difference}`)];
}

/** Of two models: the SVG of each view and the one of all, the rest exactly. */
function compareDiffs(expected: unknown, actual: unknown): string[] {
  type Views = Drawing & { views?: Record<string, Drawing> };
  const [{ views: a, ...whole }, { views: b, ...own }] = [expected as Views, actual as Views];
  const names = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  return [
    ...compareDrawings(whole, own, 0),
    ...[...names].flatMap((name) => {
      const [x, y] = [a?.[name], b?.[name]];
      if (x === undefined || y === undefined) return [`.views.${name}: only on one side`];
      return compareDrawings(x, y, 0).map((difference) => `.views.${name}${difference}`);
    }),
  ].slice(0, 5);
}

const DRILL_DOWN = "renderer/drill-down-svg.ts";
const ALL_LAYERS = "renderer/all-layers-svg.ts";
const bundle = (module: string, name: string, viewPath = false): Source => ({
  module,
  name,
  capture: captureBundle(name, viewPath),
});

/** A unit asked about the model of a recorded call (`corpus.ts`), and never recorded itself. */
const ofModel = (answer: (file: any, core: ModelModules) => unknown) => ({
  run: (_: unknown, args: unknown[], core: CoreParts) =>
    answer(restoreModel(args)[0], modelOf(core)),
  compare: compareExactly,
});
function modelOf({ model }: CoreParts): ModelModules {
  if (model === undefined) throw new Error("the modules of the model are not loaded");
  return model;
}

export const RENDER_UNITS: Record<
  RenderUnit,
  Partial<Source> & {
    /**
     * Turns the arguments of a call into plain values, before it runs. What it
     * returns is encoded at once, and again by `finish` when the call is over,
     * for what only the call itself can tell. `undefined`: the call cannot be written
     * down and is left out. No `capture`: the arguments as they are.
     */
    capture?: Capture;
    /**
     * Beyond this many calls in a test file, ever fewer are written down: its
     * n-th only when n is a multiple of n / `often`. For a call that is slow to write.
     */
    often?: number;
    /** Another function whose calls give inputs too, written down as this unit's. */
    also?: readonly Source[];
    /** The calls of `also` count for `often` too. */
    alsoOften?: boolean;
    run: (entry: Function_, args: unknown[], core: CoreParts) => unknown;
    /** The differences of two encoded values, where `differences` alone will not do. */
    compare?: (expected: unknown, actual: unknown) => string[];
  }
> = {
  "crossing-marks": {
    module: "renderer/crossing-marks.ts",
    name: "computeCrossingMarks",
    run: (entry, args) => entry(...args),
  },
  "label-placement": {
    module: "renderer/label-placement.ts",
    name: "resolveLabelPlacements",
    // The pass answers twice: the moved anchors it returns, and `deferred`,
    // which it writes onto the labels the canvas leaves off.
    run: (entry, args) => {
      const moved = entry(...args);
      const labels = args[0] as { index: number; deferred?: boolean }[];
      return {
        moved,
        deferred: labels.filter((l) => l.deferred).map((l) => l.index),
      };
    },
  },
  routing: {
    module: "renderer/layout-edges.ts",
    name: "runRoutingChain",
    ...routing,
  },
  // The placement too, so that a wrong SVG is told from a wrong layout.
  render: {
    module: "renderer/svg-renderer.ts",
    name: "render",
    capture: captureRender,
    also: [{ module: "renderer/layout.ts", name: "layout", capture: captureLayout }],
    often: 40,
    run: (entry, args, core) => {
      const call = restoreRender(args);
      const diagnostics: unknown[] = [];
      call[6] = {
        ...(call[6] as object | undefined),
        diagnosticSink: diagnostics,
      };
      let svg: unknown;
      const placement = core.layoutOf(() => (svg = entry(...call)));
      return { placement, svg, diagnostics };
    },
    compare: compareDrawings,
  },
  deploy: {
    module: "renderer/deploy-renderer.ts",
    name: "renderDeploy",
    capture: captureDeploy,
    also: [
      {
        module: "renderer/deploy-layout.ts",
        name: "layoutDeploy",
        capture: captureDeployLayout,
      },
    ],
    often: 40,
    run: (entry, args) => {
      const [slice, looks, display, options] = args as [unknown, unknown, unknown, object?];
      const diagnostics: unknown[] = [];
      const svg = entry(slice, looks, display, {
        ...options,
        diagnosticSink: diagnostics,
      });
      return { svg, diagnostics };
    },
    compare: compareDrawings,
  },
  org: {
    module: "renderer/org-renderer.ts",
    name: "renderOrgView",
    capture: captureOrg,
    often: 40,
    run: (entry, args) => ({ svg: entry(...restoreShared(args)) }),
    compare: compareDrawings,
  },
  "org-tree": {
    module: "renderer/org-tree-renderer.ts",
    name: "renderOrgTreeView",
    capture: captureOrgTree,
    often: 40,
    run: (entry, args) => ({ svg: entry(...args) }),
    compare: compareDrawings,
  },
  "team-graph": {
    module: "renderer/team-dependency-graph.ts",
    name: "renderTeamDependencyGraph",
    often: 40,
    run: (entry, args) => ({ svg: entry(...args) }),
    compare: compareDrawings,
  },
  matrix: {
    module: "renderer/matrix-svg.ts",
    name: "renderMatrixAsSvg",
    often: 40,
    run: (entry, args) => ({ svg: entry(...args) }),
    compare: compareDrawings,
  },
  "system-pages": ofModel(systemPages),
  "entity-pages": ofModel(entityPages),
  "deploy-pages": ofModel(deployPages),
  "org-pages": ofModel(orgPages),
  tables: ofModel(tables),
  styles: {
    compare: compareExactly,
    run: (_, args, core) => {
      const [file, sheets, options] = restoreModel(args) as [Json, unknown[], Json];
      return styles(file, sheets, options, modelOf(core));
    },
  },
  compile: {
    module: "compile/compile.ts",
    name: "_compileFromPreparedInput",
    isPrivate: true,
    capture: captureCompile,
    often: 40,
    run: (entry, args, core) =>
      compiled(entry, restoreModel(args) as [Json, unknown[], Json], modelOf(core)),
    compare: compareDrawnModels,
  },
  bundle: {
    ...bundle(DRILL_DOWN, "buildAllViewsSvg"),
    also: [
      bundle(DRILL_DOWN, "buildDrillDownSvg"),
      bundle(DRILL_DOWN, "buildDrillDownSvgOrg"),
      bundle(DRILL_DOWN, "renderEntityView", true),
      bundle(ALL_LAYERS, "buildAllLayersSvg"),
      bundle(ALL_LAYERS, "buildAllLayersSvgOrg"),
    ],
    often: 20,
    alsoOften: true,
    run: (_, args, core) => drawn(restoreModel(args) as [Json, unknown[], Json], modelOf(core)),
    compare: compareDrawnModels,
  },
  // Its functions wait for files: `record.vitest.config.ts` records them its own way.
  diff: {
    capture: captureDiff,
    often: 40,
    run: (_, args, core) =>
      diffed(restoreModels(args) as [Json, unknown[], Json, Json], modelOf(core)),
    compare: compareDiffs,
  },
};

/** The units each comparison runs: `drawing` hands over a page, `model` a model, `diff` two. */
export const FAMILIES = {
  drawing: [
    ...["crossing-marks", "label-placement", "routing", "render", "deploy"],
    ...["org", "org-tree", "team-graph", "matrix"],
  ],
  model: [
    ...["system-pages", "entity-pages", "deploy-pages", "org-pages", "tables", "styles"],
    ...["compile", "bundle"],
  ],
  diff: ["diff"],
} as Record<string, RenderUnit[]>;
/** The units whose input is taken from a recorded call of another. */
export const DERIVED: readonly RenderUnit[] = FAMILIES.model!.slice(0, 6);
