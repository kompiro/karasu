import { describe, expect, it } from "vitest";
import { compile, renderEntityView, type CompileOptions } from "../index.js";
import {
  countPolylineCrossings,
  segmentCrossesRect,
  type Point,
  type Rect,
} from "./edge-geometry.js";
import { rectsOverlap } from "./label-geometry.js";
import type { ContainerRect, LayoutEdge } from "./layout-types.js";
import { estimateTextWidth } from "./rendering-constants.js";
import { LOOP_REACH, LOOP_STEP, loopArrowBox, routeSelfLoops } from "./self-loop.js";

/** The largest arrowhead the built-in styles draw (a cyclic edge's, 8 × 2.5px). */
const ARROW = 20;

const attr = (tag: string, name: string): string | undefined =>
  tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];

interface Drawn {
  from: string;
  to: string;
  label: string | undefined;
  /** What the canvas shows of the label: a long one is cut short. */
  shown: string;
  points: Point[];
  text: Point | undefined;
}

/** Every edge of an SVG with the points of its visible stroke. */
function edgesOf(svg: string): Drawn[] {
  return [...svg.matchAll(/<g [^>]*data-edge-from="[^"]*"[^>]*>/g)].map((m) => {
    const body = svg.slice(m.index, svg.indexOf("</g>", m.index));
    const stroke = body.match(/<(?:line|polyline|path) [^>]*marker-end[^>]*>/)![0];
    const pairs = attr(stroke, "points") ?? attr(stroke, "d")?.replace(/[ML]/g, "").trim();
    const numbers = (pairs ?? ["x1", "y1", "x2", "y2"].map((n) => attr(stroke, n)).join(" "))
      .split(/[\s,]+/)
      .map(Number);
    const points: Point[] = [];
    for (let i = 0; i < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
    const [, text, shown] = body.match(/(<text [^>]*>)([^<]*)/) ?? [];
    return {
      from: attr(m[0], "data-edge-from")!,
      to: attr(m[0], "data-edge-to")!,
      label: attr(m[0], "data-edge-label"),
      shown: shown ?? "",
      points,
      text:
        text === undefined ? undefined : { x: Number(attr(text, "x")), y: Number(attr(text, "y")) },
    };
  });
}

/** The box of a drawn card, or of an expanded service's frame. */
function boxOf(svg: string, marker: string): Rect {
  const at = svg.indexOf(marker);
  expect(at).toBeGreaterThan(-1);
  const rect = svg.slice(at).match(/<rect [^>]*>/)![0];
  const [x, y, width, height] = ["x", "y", "width", "height"].map((n) => Number(attr(rect, n)));
  return { x, y, width, height };
}

const runs = (points: Point[]): [Point, Point][] => points.slice(1).map((p, i) => [points[i], p]);
const enters = (points: Point[], rect: Rect): boolean =>
  runs(points).some(([a, b]) => segmentCrossesRect(a, b, rect));

/** The line and its whole arrowhead lie outside the card. */
function expectLoopBeside(edge: Drawn, card: Rect): void {
  expect(edge.points).toHaveLength(5);
  expect(enters(edge.points, card)).toBe(false);
  const [corner, end] = edge.points.slice(-2);
  expect(corner.y).toBe(end.y);
  expect(Math.abs(corner.x - end.x)).toBeGreaterThanOrEqual(ARROW);
}

/** The text of an edge's label, from its cap height to its descenders. */
function labelBoxOf(e: Drawn): Rect {
  const width = estimateTextWidth(e.shown, 11 * 0.6);
  return { x: e.text!.x - width / 2, y: e.text!.y - 9, width, height: 11 };
}

/** The label lies on the canvas, and the loop it names does not run through it. */
function expectLabelReadable(edge: Drawn, svg: string): void {
  const box = labelBoxOf(edge);
  const [x, y, width, height] = svg
    .match(/viewBox="([^"]*)"/)![1]
    .split(" ")
    .map(Number);
  expect(box.x).toBeGreaterThanOrEqual(x);
  expect(box.y).toBeGreaterThanOrEqual(y);
  expect(box.x + box.width).toBeLessThanOrEqual(x + width);
  expect(box.y + box.height).toBeLessThanOrEqual(y + height);
  expect(enters(edge.points, box)).toBe(false);
}

function systemSvg(krs: string, options: CompileOptions = {}): string {
  const result = compile(krs, { diagramType: "system", interactive: false, ...options });
  if (result.diagramType !== "system") throw new Error("expected a system diagram");
  return result.svg;
}

const SHOP = `
system Shop {
  service Catalog {
    domain Products {
      entity Category {
        table ShopDB.categories
        Category -> Category "parent"
      }
    }
  }
  database ShopDB {
    table categories {}
    categories -> categories "parent"
  }
}
`;

describe("an edge from a card to itself is drawn beside it (#4098, TPL-3494)", () => {
  const ROW = `
system S {
  service A {}
  service B {}
  A -> A "retries"
  A -> B "calls"
}
`;

  it("goes around the corner on the system view, clear of the line to the neighbour", () => {
    const svg = systemSvg(ROW);
    const [loop, calls] = edgesOf(svg);
    const a = boxOf(svg, 'data-node-id="A"');
    expectLoopBeside(loop, a);
    expect(enters(loop.points, boxOf(svg, 'data-node-id="B"'))).toBe(false);
    // Up from the top side, and back on the right side above the line to B.
    expect(loop.points[0].y).toBe(a.y);
    expect(loop.points[4].x).toBe(a.x + a.width);
    expect(loop.points[4].y).toBeLessThan(calls.points[0].y);
    // The label of the line to B keeps off the loop's arrowhead.
    const head = { x: loop.points[4].x, y: loop.points[4].y - 10, width: ARROW, height: ARROW };
    expect(rectsOverlap(labelBoxOf(calls), head)).toBe(false);
    // The label stands on the loop's top run.
    expect(loop.text!.x).toBe((loop.points[1].x + loop.points[2].x) / 2);
    expect(loop.text!.y).toBeLessThan(loop.points[1].y);
  });

  it("keeps the loops and their labels off cards, lines and labels of a busy view", () => {
    const svg = systemSvg(`
system Shop {
  user Buyer {}
  service Web {}
  service Order {}
  service Stock {}
  service Billing {}
  Buyer -> Web "browses"
  Buyer -> Order "orders"
  Buyer -> Stock "checks"
  Web -> Order "places orders"
  Order -> Stock "reserves"
  Order -> Order "retries failed orders"
  Order --> Order "polls"
  Stock -> Stock "recounts"
  Stock -> Billing "bills"
}
`);
    const edges = edgesOf(svg);
    const loops = edges.filter((e) => e.from === e.to);
    expect(loops).toHaveLength(3);
    const cards = ["Buyer", "Web", "Order", "Stock", "Billing"].map((id) =>
      boxOf(svg, `data-node-id="${id}"`),
    );
    for (const loop of loops) {
      for (const card of cards) {
        expect(enters(loop.points, card)).toBe(false);
        expect(rectsOverlap(labelBoxOf(loop), card)).toBe(false);
      }
      expectLabelReadable(loop, svg);
      for (const other of edges.filter((e) => e !== loop)) {
        expect(countPolylineCrossings(loop.points, [other.points])).toBe(0);
        expect(enters(other.points, labelBoxOf(loop))).toBe(false);
        expect(rectsOverlap(labelBoxOf(loop), labelBoxOf(other))).toBe(false);
      }
    }
  });

  it.each([
    [
      "wider than the room beside the last card",
      `service Web {} service Order {}
Web -> Order "places"
Order -> Order "retries the whole failed batch of orders"`,
    ],
    [
      "of a sync and an async loop on one card",
      `service Order {}
Order -> Order "retries failed orders"
Order --> Order "polls for order status"`,
    ],
    [
      "beside a pair of edges drawn as one",
      `service A {} service B {} service C {}
A -> B "calls"
B -> A "answers"
C -> A "x"
A -> A "retries failed orders"
B -> B "retries failed orders"`,
    ],
    [
      "around a bottom corner, and beside an edge into the card",
      `user U {} service A {} service B {}
U -> A "x"
U -> B "y"
A -> B "calls"
B -> A "answers"
A -> A "retries failed orders"
A --> A "polls for order status"
B -> B "retries failed orders"`,
    ],
  ])("keeps a label whole and clear of its own loop: one %s", (_, body) => {
    const svg = systemSvg(`system S { ${body} }`);
    const loops = edgesOf(svg).filter((e) => e.from === e.to);
    expect(loops.length).toBeGreaterThan(0);
    for (const loop of loops) expectLabelReadable(loop, svg);
  });

  it("keeps its arrowhead off those of the edges to and from a neighbour", () => {
    const pairs = ["A -> B", "A --> B"].flatMap((out) =>
      ["B -> A", "B --> A"].flatMap((back) => [
        [out, back],
        [back, out],
      ]),
    );
    for (const pair of pairs) {
      for (const own of ["A -> A", "A --> A"]) {
        const body = [...pair, own].map((edge) => `${edge} "x"`).join("\n");
        const edges = edgesOf(systemSvg(`system S { service A {} service B {}\n${body} }`));
        const end = edges.find((e) => e.from === e.to)!.points[4];
        for (const other of edges.filter((e) => e.from !== e.to)) {
          for (const p of other.points.filter((q) => q.x === end.x)) {
            expect(Math.abs(p.y - end.y)).toBeGreaterThanOrEqual(ARROW - 2);
          }
        }
      }
    }
  });

  it("writes the label of a loop around a bottom corner right below it", () => {
    const [, polls] = edgesOf(systemSvg('system S { service A {} A -> A "one" A --> A "two" }'));
    const run = polls.points[1].y;
    expect(run).toBeGreaterThan(polls.points[0].y);
    expect(labelBoxOf(polls).y).toBeGreaterThan(run);
    expect(labelBoxOf(polls).y - run).toBeLessThan(8);
  });

  it.each(["label-offset: 0 -2px", "label-position: 0.4"])(
    "keeps the label below a loop around a bottom corner under `%s`",
    (rule) => {
      const svg = systemSvg('system S { service A {} A -> A "one" A --> A "polls order status" }', {
        styleSource: `edge { ${rule}; }`,
      });
      expectLabelReadable(edgesOf(svg)[1], svg);
    },
  );

  it("keeps the ghost band's lines off the label of a loop", () => {
    const svg = systemSvg(
      `system S {
  service Main {
    domain A { A --> C "calls" A -> D "x" A -> S.Z.P "x" }
    domain B { B -> B "places orders" B -> S.Z.P "x" }
    domain C { C -> C "retries failed orders" }
    domain D { D -> C "x" D -> S.Z.Q "x" }
  }
  service Z { domain P { P -> S.Main.C "in" } domain Q {} }
}`,
      { viewPath: ["S", "Main"] },
    );
    const edges = edgesOf(svg);
    const loops = edges.filter((e) => e.from === e.to);
    expect(loops).toHaveLength(2);
    for (const loop of loops) {
      for (const other of edges.filter((e) => e !== loop)) {
        expect(enters(other.points, labelBoxOf(loop))).toBe(false);
      }
    }
  });

  it("ends the loops of a hexagon, whose side is one point, on different sides", () => {
    const long = "polls the status of every open order";
    const svg = systemSvg(`system S { service A {} A -> A "one" A --> A "${long}" }`, {
      styleSource: "service { shape: hexagon; }",
    });
    const [one, two] = edgesOf(svg);
    expect(two.points[4].x).toBeLessThan(one.points[4].x);
    // The canvas makes room on the left for the second one's label.
    expectLabelReadable(two, svg);
  });

  it("draws an async one the same way", () => {
    const svg = systemSvg(ROW.replace("A -> A", "A --> A"));
    expectLoopBeside(edgesOf(svg)[0], boxOf(svg, 'data-node-id="A"'));
  });

  it("draws a table's on the page of its database", () => {
    const svg = systemSvg(SHOP, { viewPath: ["Shop", "ShopDB"] });
    expectLoopBeside(edgesOf(svg)[0], boxOf(svg, 'data-node-id="categories"'));
  });

  it("draws an entity's in the entity view", () => {
    const { svg } = renderEntityView(SHOP, ["Shop", "Catalog", "Products"]);
    expectLoopBeside(edgesOf(svg)[0], boxOf(svg, 'data-node-id="Category"'));
  });

  it("draws a path into the source's own content on the root of several systems", () => {
    const svg = systemSvg(`
system S {
  service A { domain D {} }
  A -> S.A.D "own content"
  A -> A "retries"
}
system T { service X {} }
`);
    const a = boxOf(svg, 'data-node-id="A"');
    const loops = edgesOf(svg);
    expect(loops.map((e) => e.label).sort()).toEqual(["own content", "retries"]);
    for (const loop of loops) expectLoopBeside(loop, a);
    expect(loops[0].points).not.toEqual(loops[1].points);
  });

  it.each(["->", "-->"])("draws the same loop on a service expanded in place (%s)", (arrow) => {
    const svg = systemSvg(
      `system S { service A { domain D {} domain E {} } service B {}
A ${arrow} A "retries"
A -> B "calls" }`,
      { expandedContainers: new Set(["A"]) },
    );
    const frame = boxOf(svg, 'data-container-id="__group_A__"');
    expectLoopBeside(
      edgesOf(svg).find((e) => e.to === "A")!,
      frame,
    );
  });

  it("starts and ends on the outline of a card that is not a box", () => {
    const svg = systemSvg(`system S { queue Jobs {} database DB { table t {} }
Jobs -> Jobs "requeue"
DB -> DB "vacuum" }`);
    const ends = edgesOf(svg).map(({ from, points }) => {
      expect(points).toHaveLength(5);
      const [exit, up, , bend, end] = points;
      // How far inside the card's box the outline is met: on the top, on the right.
      return { from, top: exit.y - up.y - LOOP_REACH, right: bend.x - end.x - LOOP_REACH };
    });
    // A queue's right end is round, and so is a cylinder's top; the other side is straight.
    const [queue, cylinder] = ends;
    expect(queue).toMatchObject({ from: "Jobs", top: 0 });
    expect(queue.right).toBeGreaterThan(1);
    expect(cylinder).toMatchObject({ from: "DB", right: 0 });
    expect(cylinder.top).toBeGreaterThan(1);
  });
});

describe("routeSelfLoops picks a free corner", () => {
  const card: Rect = { x: 200, y: 200, width: 160, height: 66 };
  const loop = (): LayoutEdge => ({
    from: "A",
    to: "A",
    label: undefined,
    fromPoint: { x: 0, y: 0 },
    toPoint: { x: 0, y: 0 },
  });
  const line = (...points: Point[]): LayoutEdge => ({
    from: "X",
    to: "Y",
    label: undefined,
    fromPoint: points[0],
    toPoint: points[1],
  });
  const frame = (rect: Rect, label: string): ContainerRect => ({
    id: label,
    label,
    ghost: false,
    ...rect,
  });
  /** Which corner the loop goes around, from its farthest point. */
  const cornerOf = (edge: LayoutEdge): string => {
    const [, out] = edge.waypoints!;
    return `${out.y < card.y ? "top" : "bottom"}-${out.x > card.x ? "right" : "left"}`;
  };
  const route = (
    count: number,
    others: { lines?: LayoutEdge[]; cards?: Rect[]; frames?: ContainerRect[] } = {},
  ): LayoutEdge[] => {
    const loops = Array.from({ length: count }, loop);
    routeSelfLoops(
      [...loops, ...(others.lines ?? [])],
      [card, ...(others.cards ?? [])],
      others.frames ?? [],
      () => ({ rect: card }),
    );
    return loops;
  };

  it("takes the top right one when nothing is in the way", () => {
    expect(route(1).map(cornerOf)).toEqual(["top-right"]);
  });

  it("goes to another one when a line leaves the card there", () => {
    const up = line({ x: 345, y: 200 }, { x: 345, y: 0 });
    expect(route(1, { lines: [up] }).map(cornerOf)).toEqual(["bottom-right"]);
    const beside = line({ x: 360, y: 215 }, { x: 600, y: 215 });
    expect(route(1, { lines: [beside] }).map(cornerOf)).toEqual(["bottom-right"]);
  });

  it("would rather end near another line than nest around a loop", () => {
    // Lines that end within 20px of where a loop around another corner would.
    const near = [
      line({ x: 360, y: 236 }, { x: 600, y: 236 }),
      line({ x: 200, y: 228 }, { x: 0, y: 228 }),
      line({ x: 200, y: 238 }, { x: 0, y: 238 }),
    ];
    expect(route(2, { lines: near }).map(cornerOf)).toEqual(["top-right", "bottom-right"]);
  });

  it("goes to the other side when a card stands too close", () => {
    const near = { x: 380, y: 180, width: 160, height: 100 };
    expect(route(1, { cards: [near] }).map(cornerOf)).toEqual(["top-left"]);
  });

  it("keeps off a frame's title and, where another corner allows it, its border", () => {
    const titled = frame({ x: 184, y: 170, width: 260, height: 200 }, "x".repeat(40));
    expect(route(1, { frames: [titled] }).map(cornerOf)).toEqual(["bottom-right"]);
    const tight = frame({ x: 100, y: 100, width: 276, height: 300 }, "T");
    expect(route(1, { frames: [tight] }).map(cornerOf)).toEqual(["top-left"]);
    const both = frame({ x: 184, y: 100, width: 192, height: 300 }, "T");
    expect(route(1, { frames: [both] }).map(cornerOf)).toEqual(["top-right"]);
  });

  it("gives each loop a corner of its own, and nests only when all four are taken", () => {
    const loops = route(5);
    expect(loops.map(cornerOf)).toEqual([
      "top-right",
      "bottom-right",
      "top-left",
      "bottom-left",
      "top-right",
    ]);
    const [inner, outer] = [loops[0], loops[4]].map((e) => e.waypoints![1]);
    expect(outer).toEqual({ x: inner.x + LOOP_STEP, y: inner.y - LOOP_STEP });
  });

  it("covers the whole arrowhead, a thick one past the bend, on either side", () => {
    const [right, , left] = route(3);
    expect(loopArrowBox(right, 1).width).toBe(LOOP_REACH);
    expect(loopArrowBox(right, 4)).toMatchObject({ x: 360, width: 32, height: 32 });
    expect(loopArrowBox(left, 4)).toMatchObject({ x: 168, width: 32, height: 32 });
  });

  it("leaves the other edges as they are", () => {
    const other = line({ x: 360, y: 233 }, { x: 420, y: 233 });
    const before = structuredClone(other);
    route(1, { lines: [other] });
    expect(other).toEqual(before);
  });
});
