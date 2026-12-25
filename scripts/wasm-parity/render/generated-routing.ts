// Canvases made up for the `routing` unit of the rendering check (#4257): rows of
// cards with a ghost band, routes already standing, wide labels, shapes and ids
// outside ASCII, in combinations the drawn models do not have.
import type { Draw } from "./generated.ts";
import { encode } from "./encode.ts";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
type Card = Rect & Record<string, unknown> & { id: string };
type Keyed = [key: string, card: Card];

const NAMES = ["A", "b", "🐦", "Ａ", "鴉", "c#top", "d", "é", "Z", "10", "9"];
const SHAPES = ["user", "cylinder", "queue", "hexagon", "cloud"];

function around(rects: Rect[], margin: number): Rect {
  const x = Math.min(...rects.map((r) => r.x)) - margin;
  const y = Math.min(...rects.map((r) => r.y)) - margin;
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) + margin - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) + margin - y,
  };
}

/** Rows of cards, top to bottom; with `band` the last row is the ghost band. */
function cardRows(
  { below, once, of }: Draw,
  band: boolean,
  wide: boolean,
): Keyed[][] {
  const count = band ? 2 + below(4) : 1 + below(5);
  let y = 60;
  let serial = 0;
  return Array.from({ length: count }, (_, row) => {
    let x = 40 + below(8) * 20;
    let bottom = y;
    const cards = Array.from({ length: 1 + below(6) }, (): Keyed => {
      const id = `${of(NAMES)}${serial++}`;
      const width = of(wide ? [300, 260, 340] : [100, 120, 160, 173.3]);
      const height = of([60, 60, 72, 100, 41.7]);
      const card: Card = {
        id,
        x,
        y,
        width,
        height,
        kind: "service",
        label: id,
      };
      if (band && row === count - 1)
        Object.assign(card, { ghost: true, ghostBand: "below" });
      else if (once(20))
        Object.assign(card, { ghost: true }, once(2) && { sourcePath: [id] });
      x += width + of([20, 28, 40, 40, 60, 110]);
      bottom = Math.max(bottom, y + height);
      // An expanded frame is kept under a key that is not its id.
      return [once(30) ? `${id}key` : id, card];
    });
    y = bottom + of([30, 40, 60, 90]);
    return cards;
  });
}

function edgeBetween([from, a]: Keyed, [to, b]: Keyed, { once, of }: Draw) {
  const middle = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  const down = a.y < b.y;
  const right = a.x < b.x;
  const [fromPoint, toPoint] =
    a.y === b.y
      ? [
          { x: right ? a.x + a.width : a.x, y: middle(a).y },
          { x: right ? b.x : b.x + b.width, y: middle(b).y },
        ]
      : [
          { x: middle(a).x, y: down ? a.y + a.height : a.y },
          { x: middle(b).x, y: down ? b.y : b.y + b.height },
        ];
  const edge: Record<string, unknown> = {
    from,
    to,
    fromPoint,
    toPoint,
    kind: of(["sync", "async"]),
  };
  if (a.ghostBand || b.ghostBand)
    Object.assign(edge, { ghost: true, band: true });
  else if (a.ghost || b.ghost) edge.ghost = true;
  else if (once(30)) edge.cyclic = true;
  return edge;
}

/** A route that stands on the canvas already, with verticals on the seats of a card. */
function standingRoute(card: Rect, up: boolean) {
  const [near, far] = up
    ? [card.y - 10, card.y - 80]
    : [card.y + card.height + 10, card.y + card.height + 80];
  return [-48, -24, 0, 24, 48].flatMap((by, i) =>
    (i % 2 === 0 ? [far, near] : [near, far]).map((y) => ({
      x: card.x + card.width / 2 + by,
      y,
    })),
  );
}

/** A route down the gutter beside the canvas, which the band's lanes have to stay beyond. */
function gutterRoute(
  canvas: Rect,
  right: boolean,
  out: number,
  from: number,
  to: number,
) {
  const x = right ? canvas.x + canvas.width + out : canvas.x - out;
  return [
    { x, y: from },
    { x, y: to },
  ];
}

export function routingCanvas(draw: Draw): unknown[] {
  const { below, once, of } = draw;
  const band = !once(3);
  const wide = once(3);
  const rows = cardRows(draw, band, wide);
  const nodes = rows.flat();
  const own = (band ? rows.slice(0, -1) : rows).map((row) =>
    row.map(([, card]) => card),
  );
  const cards = own.flat();
  const canvas = around(cards, 0);
  const all = nodes.map(([, card]) => card);
  const grouped = once(3);

  const edges: Record<string, unknown>[] = [];
  for (let i = 1 + below(once(3) ? 40 : 14); i > 0; i--) {
    const from = of(nodes);
    // Edges into one card make the trunks.
    const shared = edges.length > 0 && below(5) < 2 ? of(edges).to : undefined;
    const to = nodes.find(([key]) => key === shared) ?? of(nodes);
    if (from[1] === to[1]) continue;
    const edge = edgeBetween(from, to, draw);
    if (!edge.ghost && once(wide ? 3 : 12)) {
      edge.waypoints = once(3)
        ? gutterRoute(canvas, once(2), 20 + below(6) * 12, from[1].y, to[1].y)
        : standingRoute(of(cards), once(2));
    }
    edges.push(edge);
  }

  const ports = nodes
    .filter(() => once(2))
    .map(
      ([key, r]) =>
        [
          key,
          {
            frame: once(2) ? { shape: of(SHAPES) } : "bbox",
            keepOuts: once(2)
              ? [{ x: r.x + r.width - 40, y: r.y, width: 40, height: 20 }]
              : [],
          },
        ] as const,
    );
  const focus = { id: "focus", label: "f", ghost: false, ...around(cards, 30) };
  const outer = { id: "outer", label: "o", ghost: true, ...around(all, 35) };
  const beside: unknown[] = [];
  if (band && once(2)) {
    const width = 160;
    const x = once(2) ? outer.x + outer.width + 40 : outer.x - 40 - width;
    beside.push({
      id: "side",
      label: "",
      ghost: true,
      x,
      y: 60,
      width,
      height: 120,
    });
    const card: Card = {
      id: "side0",
      x: x + 20,
      y: 80,
      width: 120,
      height: 60,
      ghost: true,
    };
    const target = nodes[0]!;
    nodes.push(["side0", card]);
    edges.push({
      from: "side0",
      to: target[0],
      ghost: true,
      fromPoint: { x: card.x, y: 110 },
      toPoint: { x: target[1].x, y: 80 },
    });
  }
  const labels = Array.from({ length: below(10) }, () => ({
    x: outer.x + below(Math.ceil(outer.width)),
    y: outer.y + below(Math.ceil(outer.height)),
    width: of([40, 80, 150, 300]),
    height: 16,
  }));
  const bandFrame = { id: "bf", label: "", ghost: false, ghostBand: "below" };
  const options = {
    grouped,
    ...(!once(4) && { ports: new Map(ports) }),
    ...(once(2) && { enclosure: focus }),
    ...(once(20) && {
      expandedFrames: new Map([
        [
          "ex",
          {
            id: "g0",
            label: "",
            ghost: false,
            x: 0,
            y: 0,
            width: 30,
            height: 30,
          },
        ],
      ]),
    }),
    band: {
      frames:
        band && once(2)
          ? [
              {
                ...bandFrame,
                ...around(
                  rows.at(-1)!.map(([, r]) => r),
                  12,
                ),
              },
            ]
          : [],
      ...(!once(5) && { outer }),
      titles: [{ x: focus.x + 12, y: focus.y + 4, width: 60, height: 18 }],
      inner: [focus],
      beside,
    },
  };
  const groupFrames = grouped
    ? own.map((row, i) => ({
        id: `g${i}`,
        label: "",
        ghost: false,
        group: true,
        ...around(row, 10),
      }))
    : [];
  return encode([
    new Map(nodes),
    edges,
    groupFrames,
    options,
    labels,
  ]) as unknown[];
}
