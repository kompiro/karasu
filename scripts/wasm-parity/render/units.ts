// The units the rendering port is split into (#4257).
// Each names the function whose arguments are recorded while the TypeScript
// version runs, and turns a call into the value that is compared.

import { routing } from "./routing.ts";

export type RenderUnit = "crossing-marks" | "label-placement" | "routing";

/**
 * `recorded`: a call the core tests or the drawn models made. `mutated`: one of
 * those with coordinates, sizes or flags changed, or an item left out.
 * `generated`: made up by `generated.ts`.
 */
export interface RenderInput {
  unit: RenderUnit;
  kind: "recorded" | "mutated" | "generated";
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
}

export const RENDER_UNITS: Record<
  RenderUnit,
  {
    module: string;
    name: string;
    /**
     * Turns the arguments of a call into plain values, before it runs. What it
     * returns is encoded at once, and again by `finish` when the call is over,
     * for what only the call itself can tell. `undefined`: the call cannot be written
     * down and is left out. No `capture`: the arguments as they are.
     */
    capture?: (
      args: unknown[],
      core: CoreParts,
    ) => { args: unknown[]; finish?: () => unknown[] } | undefined;
    run: (entry: Function_, args: unknown[], core: CoreParts) => unknown;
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
      return { moved, deferred: labels.filter((l) => l.deferred).map((l) => l.index) };
    },
  },
  routing: { module: "renderer/layout-edges.ts", name: "runRoutingChain", ...routing },
};
