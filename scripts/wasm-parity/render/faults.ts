// Faults planted in the TypeScript side to show that the comparison sees each
// kind of mistake a port of the rendering can make (TPL-2598).
import type { RenderSide, RenderUnit } from "./units.ts";

type Json = Record<string, unknown>;
type Marks = { hops: Json[]; junctions: Json[]; trunks?: unknown[]; bands?: Json[] };
type Placed = { moved: Map<number, unknown>; deferred: number[] };

const marks = (change: (value: Marks) => void) => (value: unknown) => change(value as Marks);
const labels = (change: (value: Placed) => void) => (value: unknown) => change(value as Placed);

/** Moves the first coordinate found below `value`. */
function shift(value: unknown, by: number): boolean {
  if (value === null || typeof value !== "object") return false;
  if (value instanceof Map) return [...value.values()].some((v) => shift(v, by));
  const node = value as Json;
  if (typeof node.x === "number") {
    node.x += by;
    return true;
  }
  return Object.values(node).some((v) => shift(v, by));
}

export const RENDER_FAULTS: Record<
  string,
  { units: RenderUnit[]; plant: (value: unknown) => void }
> = {
  "a coordinate off by 0.05": {
    units: ["crossing-marks", "label-placement"],
    plant: (value) => void shift(value, 0.05),
  },
  "hops in another order": {
    units: ["crossing-marks"],
    plant: marks((m) => void m.hops.reverse()),
  },
  "a missing hop": { units: ["crossing-marks"], plant: marks((m) => void m.hops.pop()) },
  "a missing junction": { units: ["crossing-marks"], plant: marks((m) => void m.junctions.pop()) },
  "a missing trunk band": { units: ["crossing-marks"], plant: marks((m) => void m.bands?.pop()) },
  "a label left at its default anchor": {
    units: ["label-placement"],
    plant: labels(({ moved }) => {
      const [first] = moved.keys();
      if (first !== undefined) moved.delete(first);
    }),
  },
  "a deferred label drawn": {
    units: ["label-placement"],
    plant: labels(({ deferred }) => void deferred.pop()),
  },
  "labels answered in another order": {
    units: ["label-placement"],
    plant: labels((placed) => {
      placed.moved = new Map([...placed.moved].reverse());
    }),
  },
};

export function withRenderFault(side: RenderSide, name: string): RenderSide {
  const fault = RENDER_FAULTS[name];
  if (fault === undefined) throw new Error(`no fault named ${name}`);
  return Object.fromEntries(
    Object.entries(side).map(([unit, run]) => [
      unit,
      (args: unknown[]) => {
        const value = run(args);
        fault.plant(value);
        return value;
      },
    ]),
  );
}
