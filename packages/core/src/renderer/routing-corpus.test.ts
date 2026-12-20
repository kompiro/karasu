/**
 * Routing fences over **every view of every example** (TPL-1927).
 *
 * `routing-parity.test.ts` holds the dual metric on models chosen by hand.
 * A hand list fences the shapes it was written for: an example added later, a
 * drill-down level, a deploy view or a Group-by mode nobody listed is not
 * measured, and a new route shape that first appears there goes unnoticed.
 * Here `layout` is wrapped so every canvas the all-views bundle lays out is
 * measured, for every example under `examples/` and every Group-by mode
 * (`GROUP_BY_MODES`, a `Record` over the option's type). A new example, view
 * kind or mode is covered the day it exists (ADR-3038 D4).
 *
 * What is asserted on each canvas:
 *
 * - **every crossing carries a hop mark** (ADR-1859: crossings are neutralised
 *   by representation, not minimised). Measured per crossing, not per canvas:
 *   one marked crossing must not vouch for an unmarked one beside it.
 * - **no edge pierces a card or a frame** it does not belong to. The corpus has
 *   the degenerate canvases too (one frame, no frame under a Group-by mode, no
 *   infra or external), and the last test pins that it still does, so the zero
 *   is measured on them rather than assumed.
 * - **every arrowhead lies outside the card it points at** (TPL-3494): the card
 *   is drawn over the edges, so an arrowhead inside it is hidden.
 *
 * And on the SVG the bundle draws: **no crossing mark carries an `opacity`
 * attribute** (TPL-3090), so the CSS that dims a mark with its edges multiplies
 * the mark's own transparency instead of replacing it.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { LayoutEdge, LayoutResult } from "./layout-types.js";
import type { Point, Rect } from "./edge-geometry.js";
import { categoryOf } from "./category-collapse.js";
import {
  GROUP_BY_MODES,
  loadExampleCorpus,
  renderEveryView,
  type GroupByMode,
} from "./fixtures/example-corpus.js";
import {
  endpointsOf,
  ownCardPenetrations,
  pointsOf,
  totalPenetrations,
} from "./fixtures/routing-metrics.js";

const laidOut: LayoutResult[] = [];
vi.mock("./layout.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./layout.js")>();
  return {
    ...mod,
    layout: (...args: Parameters<typeof mod.layout>) => {
      const res = mod.layout(...args);
      laidOut.push(res);
      return res;
    },
  };
});
vi.mock("./deploy-layout.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./deploy-layout.js")>();
  return {
    ...mod,
    layoutDeploy: (...args: Parameters<typeof mod.layoutDeploy>) => {
      const res = mod.layoutDeploy(...args);
      laidOut.push(res);
      return res;
    },
  };
});

interface Canvas {
  where: string;
  mode: GroupByMode;
  res: LayoutResult;
}

const canvases: Canvas[] = [];
/** The all-views bundle of each example under each mode, as the renderer drew it. */
const bundles: { where: string; svg: string }[] = [];

// Resolves and renders the whole corpus once; 120 s leaves the same CI headroom as the tests.
beforeAll(async () => {
  for (const entry of await loadExampleCorpus()) {
    for (const mode of GROUP_BY_MODES) {
      laidOut.length = 0;
      bundles.push({ where: `${entry.name} [${mode}]`, svg: renderEveryView(entry, mode) });
      laidOut.forEach((res, i) =>
        canvases.push({ where: `${entry.name} [${mode}] #${i}`, mode, res }),
      );
    }
  }
}, 120_000);

/**
 * Strict-interior crossings between the edges `computeCrossingMarks` marks
 * (ghost and cyclic edges are peripheral and carry none by design). An
 * independent all-pairs count, so it does not inherit a pair the mark pass's
 * spatial index might skip.
 */
function crossingsOf(res: LayoutResult): { at: Point; edges: [number, number] }[] {
  const segs: { a: Point; b: Point; edge: number }[] = [];
  res.edges.forEach((e, edge) => {
    if (e.ghost || e.cyclic) return;
    const pts = pointsOf(e);
    for (let k = 0; k < pts.length - 1; k++) segs.push({ a: pts[k], b: pts[k + 1], edge });
  });
  const EPS = 1e-6;
  const out: { at: Point; edges: [number, number] }[] = [];
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const s = segs[i];
      const t = segs[j];
      if (s.edge === t.edge) continue;
      const rx = s.b.x - s.a.x;
      const ry = s.b.y - s.a.y;
      const sx = t.b.x - t.a.x;
      const sy = t.b.y - t.a.y;
      const denom = rx * sy - ry * sx;
      if (Math.abs(denom) < EPS) continue;
      const qx = t.a.x - s.a.x;
      const qy = t.a.y - s.a.y;
      const u = (qx * sy - qy * sx) / denom;
      const v = (qx * ry - qy * rx) / denom;
      const len1 = Math.hypot(rx, ry);
      const len2 = Math.hypot(sx, sy);
      // Touching at an endpoint is a join (a trunk elbow, a shared corner), not a crossing.
      if (u * len1 <= EPS || (1 - u) * len1 <= EPS || v * len2 <= EPS || (1 - v) * len2 <= EPS) {
        continue;
      }
      out.push({ at: { x: s.a.x + u * rx, y: s.a.y + u * ry }, edges: [s.edge, t.edge] });
    }
  }
  return out;
}

type Side = "top" | "bottom" | "left" | "right";

/**
 * The longest arrowhead the built-in style sheet draws: `renderArrowMarker`
 * makes it 8 times the stroke width, and the widest built-in edge stroke is 2.5.
 */
const ARROW_LENGTH = 20;

const strictlyInside = (p: Point, r: Rect): boolean =>
  p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;

/**
 * Where an edge's arrowhead starts: the tip moved back by the arrow's length
 * along the last segment, which is the direction the marker is drawn in.
 *
 * A tip seated on a curved outline (a database, a queue) sits a little inside
 * the card's box by design (TPL-2385), so the tip is first moved out to the
 * nearest side of the box. An arrowhead that arrives from outside then starts
 * outside the box, and one that arrives through the card starts inside it.
 */
function arrowheadOf(
  e: LayoutEdge,
  card: Rect,
): { base: Point; side: Side; seated: boolean } | undefined {
  const pts = pointsOf(e);
  const tip = pts[pts.length - 1];
  // The last segment with a direction; a zero-length one has none to draw along.
  let k = pts.length - 2;
  while (k >= 0 && pts[k].x === tip.x && pts[k].y === tip.y) k--;
  if (k < 0) return undefined;
  const len = Math.hypot(tip.x - pts[k].x, tip.y - pts[k].y);
  const [dx, dy] = [(tip.x - pts[k].x) / len, (tip.y - pts[k].y) / len];
  const gaps: [Side, number][] = [
    ["left", tip.x - card.x],
    ["right", card.x + card.width - tip.x],
    ["top", tip.y - card.y],
    ["bottom", card.y + card.height - tip.y],
  ];
  const [side] = gaps.reduce((a, b) => (Math.abs(b[1]) < Math.abs(a[1]) ? b : a));
  const seated = strictlyInside(tip, card);
  const onBox = !seated
    ? tip
    : side === "left" || side === "right"
      ? { x: side === "left" ? card.x : card.x + card.width, y: tip.y }
      : { x: tip.x, y: side === "top" ? card.y : card.y + card.height };
  return {
    base: { x: onBox.x - dx * ARROW_LENGTH, y: onBox.y - dy * ARROW_LENGTH },
    side,
    seated,
  };
}

// Each test walks every view of every example. Under coverage instrumentation
// on a CI runner that outlasts vitest's 5 s default, hence the explicit budget.
describe("routing over every view of every example (TPL-1927)", { timeout: 60_000 }, () => {
  it("lays out a corpus that exercises the router in every mode", () => {
    const perMode = GROUP_BY_MODES.map((mode) => {
      const ofMode = canvases.filter((c) => c.mode === mode);
      return {
        mode,
        many: ofMode.length > 100,
        crosses: ofMode.some((c) => crossingsOf(c.res).length > 0),
      };
    });
    expect(perMode).toEqual(GROUP_BY_MODES.map((mode) => ({ mode, many: true, crosses: true })));
  });

  it("no edge runs through a card it ends on (#4019)", () => {
    const through = canvases.flatMap(({ where, res }) =>
      ownCardPenetrations(res).map((e) => `${where}: ${e.from} -> ${e.to}`),
    );
    expect(through).toEqual([]);
  });

  it("every crossing carries a hop mark, so it reads as 'not connected'", () => {
    const unmarked: string[] = [];
    for (const { where, res } of canvases) {
      const hops = res.crossingMarks?.hops ?? [];
      const crossings = crossingsOf(res);
      // Where three or more edges cross at one point, the mark pass keeps one
      // arc there, hosted by whichever of those edges it chose; that arc marks
      // every pair at the point. So a crossing's own edges are its pair, or, at
      // such a point, every edge that crosses there.
      const spot = (p: Point) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
      const cluster = new Map<string, { pairs: number; edges: Set<number> }>();
      for (const { at, edges } of crossings) {
        const c = cluster.get(spot(at)) ?? { pairs: 0, edges: new Set<number>() };
        c.pairs++;
        for (const k of edges) c.edges.add(k);
        cluster.set(spot(at), c);
      }
      for (const { at, edges } of crossings) {
        const c = cluster.get(spot(at))!;
        const hosts = c.pairs > 1 ? c.edges : new Set(edges);
        // The arc rides one of the two crossing edges and lies along it: the
        // crossing sits on the arc's axis (no offset across it) and within its
        // half-width along it. A clustered arc spans its crossings, so the
        // half-width is half their spread plus the radius.
        const marked = hops.some((h) => {
          if (!hosts.has(h.edge)) return false;
          const rad = (h.angle * Math.PI) / 180;
          const dx = at.x - h.x;
          const dy = at.y - h.y;
          const along = Math.abs(dx * Math.cos(rad) + dy * Math.sin(rad));
          const across = Math.abs(-dx * Math.sin(rad) + dy * Math.cos(rad));
          return across <= 1e-3 && along <= h.halfWidth + 1e-3;
        });
        if (!marked) {
          const [a, b] = edges.map((k) => `${res.edges[k].from}->${res.edges[k].to}`);
          unmarked.push(`${where}: ${a} x ${b} at (${at.x}, ${at.y})`);
        }
      }
    }
    expect(unmarked).toEqual([]);
  });

  it("no edge pierces a card or a frame it does not belong to", () => {
    // `totalPenetrations` skips an edge whose endpoint it cannot find, so an
    // endpoint spelled in a way `endpointsOf` does not resolve would go
    // unmeasured. None may be.
    const unresolved = canvases.flatMap(({ where, res }) =>
      res.edges
        .filter((e) => !e.ghost && !e.cyclic && endpointsOf(res, e).includes(undefined))
        .map((e) => `${where}: ${e.from}->${e.to}`),
    );
    const pierced = canvases
      .map(({ where, res }) => [where, totalPenetrations(res)] as const)
      .filter(([, n]) => n > 0);
    expect({ unresolved, pierced }).toEqual({ unresolved: [], pierced: [] });
  });

  it("every arrowhead lies outside the card it points at (#3494, TPL-3494)", () => {
    const hidden: string[] = [];
    const sides = new Set<Side>();
    let seated = 0;
    for (const { where, res } of canvases) {
      for (const e of res.edges) {
        const card = endpointsOf(res, e)[1];
        if (!card) continue;
        const head = arrowheadOf(e, card);
        if (!head) continue;
        sides.add(head.side);
        if (head.seated) seated++;
        if (strictlyInside(head.base, card)) hidden.push(`${where}: ${e.from} -> ${e.to}`);
      }
    }
    expect(hidden).toEqual([]);
    // Arrowheads arrive at every side of a card, and some tips sit inside the
    // box on a curved outline, so the check is not carried by one easy case.
    expect({ sides: [...sides].sort(), seated: seated > 0 }).toEqual({
      sides: ["bottom", "left", "right", "top"],
      seated: true,
    });
  });

  it("no crossing mark carries an opacity attribute, which CSS dimming would replace (#3090, TPL-3090)", () => {
    const kinds = new Set<string>();
    const opaque: string[] = [];
    for (const { where, svg } of bundles) {
      for (const [tag, name] of svg.matchAll(/<(\w+)\b[^>]*\sdata-edges="[^"]*"[^>]*>/g)) {
        kinds.add(name);
        if (/\sopacity="/.test(tag)) opaque.push(`${where}: ${tag}`);
      }
    }
    expect(opaque).toEqual([]);
    // Every kind of mark is drawn somewhere in the corpus: hop paths, count
    // chips with their numerals, and trunk bands.
    expect([...kinds]).toEqual(expect.arrayContaining(["circle", "path", "polyline", "text"]));
  });

  it("the corpus holds the degenerate canvases, so the zero above covers them", () => {
    const routes = (c: Canvas) => c.res.edges.some((e) => !e.ghost && !e.cyclic);
    const frames = (c: Canvas) => c.res.containers.filter((r) => r.group).length;
    const grouped = canvases.filter((c) => c.mode !== "none" && routes(c));
    expect(
      grouped.some((c) => frames(c) === 1),
      "one frame",
    ).toBe(true);
    expect(
      grouped.some((c) => frames(c) === 0),
      "no frame under a Group-by mode",
    ).toBe(true);
    expect(
      canvases.some(
        (c) => routes(c) && [...c.res.nodes.values()].every((n) => categoryOf(n) === null),
      ),
      "no infra or external",
    ).toBe(true);
  });
});
