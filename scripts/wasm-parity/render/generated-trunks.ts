// Three more canvases for the `routing` unit (#4257), after an independent review
// found rules that no drawn model and no canvas of generated-routing.ts reaches:
// trunks with ties, routes that stand already and share parts, and band edges with
// labels on their way. Many cards are kept under a key that is not their id.
import { encode } from "./encode.ts";
import type { Draw } from "./generated.ts";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
type Point = { x: number; y: number };
type Edge = Record<string, unknown> & {
  fromPoint: Point;
  toPoint: Point;
  waypoints?: Point[];
};
type Card = Rect & Record<string, unknown> & { id: string };

const IDS = ["b", "a", "🐦", "Ａ", "Z", "é", "10", "9", "c", "d", "ab", "_"];
const SHAPES = ["user", "cylinder", "queue", "hexagon", "cloud"];
const NO_BAND = { frames: [], titles: [], inner: [], beside: [] };
const frame = (id: string, box: Rect, more = {}) => ({
  id,
  label: "",
  ghost: false,
  ...box,
  ...more,
});
const group = (box: Rect) => frame("g", box, { group: true });

function shuffled<T>(items: T[], { below }: Draw): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = below(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** One column of cards, some with a neighbour in the row, whose edges run down the gutter. */
export function tiedTrunks(draw: Draw): unknown[] {
  const { below, once, of } = draw;
  const ids = shuffled(IDS, draw);
  const count = 5 + below(7);
  const cards: Card[] = [];
  const step = of([40, 60]);
  let y = 0;
  while (cards.length < count) {
    cards.push({
      id: ids[cards.length]!,
      x: 0,
      y,
      width: of([50, 80]),
      height: 20,
    });
    if (once(3) && cards.length < count) {
      cards.push({
        id: ids[cards.length]!,
        x: -120,
        y,
        width: 60,
        height: of([48, 64]),
      });
    }
    y += step + (once(5) ? 20 : 0);
  }
  const edges: Edge[] = [];
  const connect = (...[a, b]: (Card | undefined)[]) => {
    if (!a || !b || a === b) return;
    const x = 80 + of([28, 28, 52]);
    const fromPoint = { x: a.x + a.width, y: a.y + a.height / 2 };
    const toPoint = { x: b.x + b.width, y: b.y + b.height / 2 };
    edges.push({
      from: a.id,
      to: b.id,
      kind: of(["sync", "async"]),
      fromPoint,
      toPoint,
      ...(!once(5) && {
        waypoints: [
          { x, y: fromPoint.y },
          { x: once(20) ? x + 1 : x, y: toPoint.y },
        ],
      }),
      ...(once(20) && { cyclic: true }),
      ...(once(20) && { ghost: true }),
      ...(once(20) && { trunkId: of(["T", b.id]) }),
    });
  };
  const outward = once(2);
  for (const [i, hub] of cards.entries()) {
    if (!once(3)) continue;
    const by = of([1, 2]);
    // Ends at equal distances make spines of equal extent.
    const others = once(2)
      ? [cards[i + by], cards[i + 2 * by], cards[i - by]]
      : [of(cards), of(cards), of(cards)];
    for (const other of others)
      connect(...(outward ? [hub, other] : [other, hub]));
  }
  const nodes = new Map(
    cards.map((card) => [once(8) ? `${card.id}key` : card.id, card]),
  );
  const ports = new Map(
    [...nodes.keys()].map((key) => [
      key,
      { frame: once(2) ? "bbox" : { shape: "cylinder" }, keepOuts: [] },
    ]),
  );
  const box = { x: -130, y: -10, width: 220, height: y + 20 };
  const options = {
    grouped: !once(10),
    ...(once(2) && { ports }),
    band: NO_BAND,
  };
  return encode([
    nodes,
    shuffled(edges, draw),
    once(4) ? [] : [group(box)],
    options,
    [],
  ]) as unknown[];
}

/** Routes put together from few places, whose ends no card holds, so that they stay. */
export function standingRoutes({ below, once, of }: Draw): unknown[] {
  const cards: Card[] = [
    { id: "m", x: 0, y: 0, width: 200, height: 60 },
    { id: "n", x: of([0, 20]), y: 200, width: 200, height: 60 },
  ];
  if (once(3))
    cards.push({ id: "o", x: 260, y: of([0, 200]), width: 60, height: 60 });
  const right = cards.length > 2 ? 320 : 200;
  const rows = [80, 100, 120, 140, 160];
  const lanes = [right + 28, right + 52, -28, -52];
  const [ys, stubs] = [
    [of(rows), of(rows)],
    [50, 60, of([70, 80])],
  ];
  const ends = [
    { x: 50, y: 300 },
    { x: 60, y: -40 },
    { x: 50, y: -40 },
  ];
  const band = once(3);
  const edges: Edge[] = [];
  for (let i = 2 + below(9); i > 0; i--) {
    const x = of(lanes);
    const [first, second] = [of(ys), of(rows)];
    const waypoints = [
      ...(once(3) ? [] : [{ x: of(stubs), y: once(7) ? of(rows) : first }]),
      { x, y: first },
      { x, y: second },
      ...(once(3) ? [] : [{ x: of(stubs), y: once(7) ? of(rows) : second }]),
    ];
    if (once(10))
      waypoints.splice(below(waypoints.length), 0, {
        x: of(stubs),
        y: of(rows),
      });
    const edge: Edge = {
      from: of(["p", "q", "m"]),
      to: of(["q", "p", "n"]),
      kind: of(["sync", "sync", "async"]),
      fromPoint: { ...of(ends) },
      toPoint: { ...of(ends) },
      waypoints,
      ...(once(8) && { trunkId: of(["T", "p", ""]) }),
      ...(once(8) && { outTrunkId: of(["T", "q"]) }),
      ...(band && once(2) && { band: true, ghost: true }),
      ...(once(30) && { cyclic: true }),
    };
    edges.push(edge);
    // The same way in or out from another end.
    if (once(3))
      edges.push({
        ...structuredClone(edge),
        from: of(["p", "q"]),
        fromPoint: { ...of(ends) },
      });
  }
  const options = {
    grouped: once(2),
    ...(once(3) && {
      enclosure: { x: -60, y: -60, width: right + 130, height: 340 },
    }),
    band: NO_BAND,
  };
  const labels = Array.from({ length: below(4) }, () => ({
    x: below(right + 100) - 50,
    y: of([75, 95, 115]),
    width: 40,
    height: 16,
  }));
  const box = { x: -5, y: -5, width: right, height: 80 };
  const nodes = new Map(cards.map((card) => [card.id, card]));
  return encode([
    nodes,
    edges,
    once(3) ? [group(box)] : [],
    options,
    labels,
  ]) as unknown[];
}

/** Edges of a ghost band that have their routes, with labels, borders and titles on them. */
export function bandEdges({ below, once, of }: Draw): unknown[] {
  const cards: [string, Card][] = [];
  const add = (
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    more = {},
  ) =>
    cards.push([
      once(4) ? `${id}key` : id,
      { id, x, y, width, height, ...more },
    ]);
  const gap = of([60, 90, 130, 200]);
  const bandY = 60 + gap;
  const inBand = { ghost: true, ghostBand: "below" };
  add("a", 0, 0, of([60, 120, 200]), 60);
  add("b", of([220, 260]), 0, 120, of([60, 80]));
  if (once(2)) add("c", of([0, 100]), 60 + gap / 2, 40, 20);
  add("x", of([0, 30]), bandY, 120, 60, inBand);
  if (!once(3)) add("y", of([180, 240]), bandY, 120, 60, inBand);

  const edges: Edge[] = [];
  for (let i = 1 + below(7); i > 0; i--) {
    const [from, a] = of(cards);
    const [to, b] = once(8) ? ([from, a] as const) : of(cards);
    const banded =
      a.ghostBand !== undefined || b.ghostBand !== undefined || once(10);
    const [t, u] = [of([0.25, 0.5, 0.5, 0.7]), of([0.3, 0.5, 0.5, 0.8])];
    const edge: Edge = {
      from,
      to,
      kind: of(["sync", "async"]),
      fromPoint: { x: 0, y: 0 },
      toPoint: { x: 0, y: 0 },
      ...(banded && { band: true, ghost: !once(20) }),
      ...(once(12) && { cyclic: true }),
      ...(once(10) && { trunkId: of(["T", to]) }),
      ...(once(10) && { outTrunkId: of(["T", from]) }),
    };
    if (once(4)) {
      const lane = of([-28, -52, 408, 432]);
      const end = (r: Rect, at: number) => ({
        x: lane > 0 ? r.x + r.width : r.x,
        y: r.y + r.height * at,
      });
      [edge.fromPoint, edge.toPoint] = [end(a, t), end(b, u)];
      edge.waypoints = [
        { x: lane, y: edge.fromPoint.y },
        { x: lane, y: edge.toPoint.y },
      ];
    } else {
      const down = a.y <= b.y;
      const head = a === b || !down ? b.y + b.height : b.y;
      edge.fromPoint = { x: a.x + a.width * t, y: down ? a.y + a.height : a.y };
      edge.toPoint = { x: b.x + b.width * u, y: head };
      const y = of([
        edge.fromPoint.y + 14 * (1 + below(5)),
        head - 14 * (1 + below(4)),
      ]);
      const last = head - 14 * (1 + below(3));
      const x = of([-28, 200, 150, 400]);
      const slant = once(16) ? of([5, -9]) : 0;
      if (!once(4)) {
        edge.waypoints = once(4)
          ? [
              { x: edge.fromPoint.x, y },
              { x, y },
              { x, y: last },
              { x: edge.toPoint.x, y: last },
            ]
          : [
              { x: edge.fromPoint.x, y },
              { x: edge.toPoint.x + slant, y },
            ];
      }
    }
    edges.push(edge);
  }

  const labels = Array.from({ length: 1 + below(5) }, () => {
    const [width, height] = [of([10, 30, 60]), of([8, 16])];
    const { fromPoint, waypoints = [], toPoint } = of(edges);
    const path = [fromPoint, ...waypoints, toPoint];
    const i = below(path.length - 1);
    const [a, b] = [path[i]!, path[i + 1]!];
    const t = below(101) / 100;
    return {
      x: a.x + (b.x - a.x) * t - width * of([0.5, 0.2, 0.9]),
      y: a.y + (b.y - a.y) * t - height * of([0.5, 0.1]),
      width,
      height,
    };
  });
  const focusHeight = 90 + of([20, gap - 14, gap / 2, 30]);
  const focus = frame("focus", {
    x: -of([10, 28, 30]),
    y: -30,
    width: 432,
    height: focusHeight,
  });
  const bandBox = {
    x: -12,
    y: bandY - of([12, 14]),
    width: of([320, 384]),
    height: 84,
  };
  const outer = { x: -40, y: -40, width: 460, height: bandY + 120 };
  const ports = new Map(
    cards.map(([key, r]) => [
      key,
      {
        frame: once(2) ? "bbox" : { shape: of(SHAPES) },
        keepOuts: once(2)
          ? [{ x: r.x + r.width - of([30, 60]), y: r.y, width: 60, height: 20 }]
          : [],
      },
    ]),
  );
  const options = {
    grouped: once(3),
    ...(once(2) && { ports }),
    ...(once(2) && {
      enclosure: { x: -60, y: -60, width: 520, height: bandY + 160 },
    }),
    band: {
      frames: once(2) ? [frame("bf", bandBox, { ghostBand: "below" })] : [],
      ...(once(2) && { outer: frame("outer", outer, { ghost: true }) }),
      titles: once(2)
        ? [{ x: below(200), y: of([-26, 60, 70]), width: 60, height: 18 }]
        : [],
      inner: once(3) ? [] : [focus],
      beside: [],
    },
  };
  return encode([new Map(cards), edges, [], options, labels]) as unknown[];
}
