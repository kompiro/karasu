// The units the rendering port is split into (#4257).
// Each names the function whose arguments are recorded while the TypeScript
// version runs, and turns a call into the value that is compared.

export type RenderUnit = "crossing-marks" | "label-placement";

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

export const RENDER_UNITS: Record<
  RenderUnit,
  { module: string; name: string; run: (entry: Function_, args: unknown[]) => unknown }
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
};
