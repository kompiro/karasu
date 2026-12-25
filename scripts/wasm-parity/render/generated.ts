// Calls made up for the rendering check (#4257): few things on a coarse grid, so
// that edges share spines and boxes touch far more often than in a drawn model.
import { randomFrom } from "../corpus.ts";
import { routingCanvas } from "./generated-routing.ts";
import { bandEdges, standingRoutes, tiedTrunks } from "./generated-trunks.ts";
import type { RenderInput, RenderUnit } from "./units.ts";

type Point = { x: number; y: number };
type Call = Pick<RenderInput, "unit" | "args">;

export interface Draw {
  below: (count: number) => number;
  /** True once in `n`. */
  once: (n: number) => boolean;
  of: <T>(items: readonly T[]) => T;
  /** A coordinate on this call's grid. */
  at: () => number;
}

function drawFrom(seed: string): Draw {
  const below = randomFrom(seed);
  const of = <T>(items: readonly T[]): T => items[below(items.length)]!;
  const [step, range] = [of([1, 5, 10, 20]), of([4, 8, 20, 60])];
  return {
    below,
    of,
    once: (n) => below(n) === 0,
    at: () => below(range) * step,
  };
}

const times = <T>(count: number, make: () => T): T[] =>
  Array.from({ length: count }, make);

function crossingMarks({ below, once, of, at }: Draw): unknown[] {
  const spines = times(1 + below(3), () => ({
    x: at(),
    end: at(),
    entry: at(),
    id: of(["t", "u", ""]),
  }));
  const edge = (): Record<string, unknown> => {
    const { x, end, entry, id } = of(spines);
    const far = { x: at(), y: once(6) ? end : at() };
    const corner = { x, y: far.y };
    const head = { x, y: end };
    const shared = { x: entry, y: end };
    switch (below(5)) {
      case 0:
        return {
          fromPoint: far,
          waypoints: [corner, head],
          toPoint: shared,
          trunkId: id,
        };
      case 1:
        return {
          fromPoint: shared,
          waypoints: [head, corner],
          toPoint: far,
          outTrunkId: id,
        };
      case 2:
        // Lies on the row where a spine ends or an edge leaves it.
        return {
          fromPoint: { x: at(), y: far.y },
          toPoint: { x: at(), y: far.y },
        };
      case 3:
        return {
          fromPoint: { x: at(), y: at() },
          toPoint: { x: at(), y: at() },
        };
      default:
        return {
          fromPoint: far,
          waypoints: times(below(4), () => ({ x: at(), y: at() })),
          toPoint: shared,
        };
    }
  };
  const flagged = () => ({
    ...edge(),
    ...(once(10) && { ghost: true }),
    ...(once(10) && { band: true }),
    ...(once(20) && { cyclic: true }),
  });
  return [times(of([2, 5, 8, 14, 25]), flagged)];
}

function lineOf(index: number, points: Point[], halfStroke: number) {
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const [x, y] = [Math.min(...xs) - halfStroke, Math.min(...ys) - halfStroke];
  const width = Math.max(...xs) + halfStroke - x;
  const height = Math.max(...ys) + halfStroke - y;
  return { index, points, halfStroke, bounds: { x, y, width, height } };
}

function labelPlacement({ once, of, at }: Draw): unknown[] {
  const labels: unknown[] = [];
  const lines: unknown[] = [];
  const ghostLines: unknown[] = [];
  const fontSize = of([10, 12, 14, 16]);
  times(of([1, 2, 3, 5, 8]), () => {
    const from = { x: at(), y: at() };
    const to = once(3)
      ? { x: at(), y: at() }
      : once(2)
        ? { x: at(), y: from.y }
        : { x: from.x, y: at() };
    const late = once(3);
    const index = lines.length + ghostLines.length;
    (late ? ghostLines : lines).push(
      lineOf(index, [from, to], of([0.5, 1, 2])),
    );
    labels.push({
      index,
      anchor: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
      dir: { x: to.x - from.x, y: to.y - from.y },
      width: of([8, 20, 40, 100]),
      fontSize,
      eligible: !once(8),
      ...(once(2) && { deferrable: true }),
      ...(late && { late }),
    });
  });
  const rect = () => ({
    x: at(),
    y: at(),
    width: of([10, 40, 80]),
    height: of([10, 30, 60]),
  });
  const frame = () => {
    const { x, y } = { x: at(), y: at() };
    const [width, height] = [of([40, 100, 300]), of([40, 100, 300])];
    const corners = [
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height },
      { x, y },
    ];
    return {
      line: lineOf(-1, corners, of([0.5, 1])),
      pieces: [{ x, y, width, height }],
    };
  };
  const options = {
    ghostLines,
    ...(once(2) && { maxSteps: of([1, 2, 4, 8]) }),
  };
  return [
    labels,
    times(of([0, 1, 3, 8]), rect),
    lines,
    times(of([0, 1, 2, 4]), frame),
    options,
  ];
}

/**
 * A label whose seats are all taken but one, diagonally off it, where the corner
 * of a frame reaches in: the farthest a frame can matter.
 */
function cornerSeat({ below, once, of }: Draw): unknown[] {
  const [width, fontSize] = [of([4, 8, 12]), of([10, 12, 14])];
  const step = fontSize + 4;
  const centreY = -4 - fontSize / 2;
  const seats = [-1, 0, 1].flatMap((i) =>
    [-1, 0, 1].map((j) => [i, j] as const),
  );
  const nodes = seats.flatMap(([i, j]) =>
    (i === 1 && j === 1) || once(30)
      ? []
      : [{ x: i * step - 1, y: centreY + j * step - 1, width: 2, height: 2 }],
  );
  const [x, y, size] = [step + below(10), centreY + step + below(10), 200];
  const corners = [
    { x, y },
    { x: x + size, y },
    { x: x + size, y: y + size },
    { x, y: y + size },
    { x, y },
  ];
  const points = [
    { x: -100, y: 0 },
    { x: 100, y: 0 },
  ];
  const label = {
    index: 0,
    anchor: { x: 0, y: 0 },
    dir: { x: 200, y: 0 },
    width,
    fontSize,
    eligible: true,
  };
  const frame = {
    line: lineOf(-1, corners, 1),
    pieces: [{ x, y, width: size, height: size }],
  };
  return [[label], nodes, [lineOf(0, points, 0.5)], [frame], { maxSteps: 1 }];
}

const MAKERS: Partial<Record<RenderUnit, (draw: Draw) => unknown[]>> = {
  "crossing-marks": crossingMarks,
  "label-placement": (draw) =>
    draw.once(10) ? cornerSeat(draw) : labelPlacement(draw),
  routing: (draw) =>
    draw.of([
      routingCanvas,
      routingCanvas,
      tiedTrunks,
      standingRoutes,
      bandEdges,
    ])(draw),
};
const COUNT: Partial<Record<RenderUnit, number>> = { routing: 15_000 };
const USUAL_COUNT = 6000;

export function generatedCalls(): Call[] {
  return Object.entries(MAKERS).flatMap(([unit, make]) =>
    Array.from(
      { length: COUNT[unit as RenderUnit] ?? USUAL_COUNT },
      (_, i) => ({
        unit: unit as RenderUnit,
        args: make(drawFrom(`${unit} ${i}`)),
      }),
    ),
  );
}
