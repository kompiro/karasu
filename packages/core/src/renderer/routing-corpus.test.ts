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
import type { LayoutEdge, LayoutNode, LayoutResult } from "./layout-types.js";
import type { Point, Rect } from "./edge-geometry.js";
import type { PortResolver, Side } from "./port-frame.js";
import { portResolver } from "./layout-edges.js";
import { FACET_DIM_OPACITY, knownFacetIds } from "./facet-overlay.js";
import { categoryOf } from "./category-collapse.js";
import {
  GROUP_BY_MODES,
  loadExampleCorpus,
  renderEveryComparison,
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
/**
 * What each logical canvas's cards offer an edge, from the options it was laid
 * out with: the outline insets the arrowhead check allows a tip.
 */
const portsOf = new WeakMap<LayoutResult, PortResolver | undefined>();
/**
 * The deploy canvases. Their edges run between containers, which are not in
 * `res.nodes`, and end on the container's box: a container is a rectangle.
 */
const deployCanvases = new WeakSet<LayoutResult>();
vi.mock("./layout.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./layout.js")>();
  return {
    ...mod,
    layout: (...args: Parameters<typeof mod.layout>) => {
      const res = mod.layout(...args);
      laidOut.push(res);
      portsOf.set(res, portResolver(args[1] ?? {}));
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
      deployCanvases.add(res);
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
/**
 * The all-views bundle of each example under each mode, as the renderer drew
 * it, and again with each of the example's facets selected for the overlay,
 * which is when the renderer dims crossing marks, and the compare-mode system
 * view of neighbouring examples, which is when marks carry a diff state.
 */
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
      // Only the SVG is kept: the geometry fences run on the plain renders.
      for (const facet of knownFacetIds(entry.krsFile)) {
        const svg = renderEveryView(entry, mode, [facet]);
        bundles.push({ where: `${entry.name} [${mode}] facet ${facet}`, svg });
      }
    }
  }
  for (const mode of GROUP_BY_MODES) {
    for (const { name, svg } of await renderEveryComparison(mode)) {
      bundles.push({ where: `compare ${name} [${mode}]`, svg });
    }
  }
  laidOut.length = 0;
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

/**
 * The longest arrowhead the built-in style sheet draws: `renderArrowMarker`
 * makes it 8 times the stroke width, and the widest built-in edge stroke is 2.5
 * (`edge[cyclic]`). Written out because neither number is exported: the factor
 * is inline in `renderArrowMarker` and the widths are CSS text in
 * `default-style.ts`. Any positive length finds a line that arrives through its
 * card; this one keeps the whole arrowhead in view.
 */
const ARROW_LENGTH = 20;

const strictlyInside = (p: Point, r: Rect): boolean =>
  p.x > r.x && p.x < r.x + r.width && p.y > r.y && p.y < r.y + r.height;

/** How far in a card's drawn outline sits at `along` (0..1) on `side`: 0 for a rectangle. */
function outlineDepth(
  ports: PortResolver | undefined,
  card: LayoutNode | undefined,
  side: Side,
  along: number,
): number {
  const frame = card && ports?.(card)?.frame[side];
  if (!frame) return 0;
  // Past the spans the shape covers, its outline is the box (`depthAt`).
  if (!frame.spans.some((s) => along >= s.from - 1e-9 && along <= s.to + 1e-9)) return 0;
  return typeof frame.depth === "function" ? frame.depth(along) : frame.depth;
}

/** How far a seated tip may sit from where its outline puts it, for float noise only. */
const SEAT_TOLERANCE = 0.5;

/**
 * Where an edge's arrowhead starts: the tip moved back by the arrow's length
 * along the last segment, which is the direction the marker is drawn in.
 *
 * A tip seated on a curved outline (a database, a queue) sits inside the card's
 * box by that shape's inset on its side (TPL-2385), so its arrowhead is allowed
 * that much more length: the base is stepped back from the real tip by the
 * arrow's length plus the inset. An arrowhead that arrives across the side then
 * starts as far outside the box as one on a rectangle, and one that runs along
 * the side or arrives through the card starts inside it. A tip deeper in the box
 * than its card's outline (any depth, on a rectangle) has its arrowhead under
 * the card already: `deep`. `inset` is the outline depth the tip was allowed.
 */
function arrowheadOf(
  e: LayoutEdge,
  card: Rect,
  depthAt: (side: Side, along: number) => number,
): { base: Point; side: Side; inset: number; deep: boolean } | undefined {
  const pts = pointsOf(e);
  const tip = pts[pts.length - 1];
  // The last segment with a direction; a zero-length one has none to draw along.
  let k = pts.length - 2;
  while (k >= 0 && pts[k].x === tip.x && pts[k].y === tip.y) k--;
  if (k < 0) return undefined;
  const len = Math.hypot(tip.x - pts[k].x, tip.y - pts[k].y);
  const [dx, dy] = [(tip.x - pts[k].x) / len, (tip.y - pts[k].y) / len];
  const sides = (["top", "bottom", "left", "right"] as const).map((side) => {
    const horizontal = side === "top" || side === "bottom";
    const along = horizontal ? (tip.x - card.x) / card.width : (tip.y - card.y) / card.height;
    const gap = {
      top: tip.y - card.y,
      bottom: card.y + card.height - tip.y,
      left: tip.x - card.x,
      right: card.x + card.width - tip.x,
    }[side];
    const inset = depthAt(side, along);
    return { side, gap, inset, slack: gap - inset };
  });
  const base = (back: number) => ({ x: tip.x - dx * back, y: tip.y - dy * back });
  if (!strictlyInside(tip, card)) {
    const { side } = sides.reduce((a, b) => (Math.abs(b.gap) < Math.abs(a.gap) ? b : a));
    return { base: base(ARROW_LENGTH), side, inset: 0, deep: false };
  }
  const on = sides
    .filter((s) => s.slack <= SEAT_TOLERANCE)
    .sort((a, b) => Math.abs(a.slack) - Math.abs(b.slack))[0];
  if (!on) {
    const { side } = sides.reduce((a, b) => (b.gap < a.gap ? b : a));
    return { base: base(ARROW_LENGTH), side, inset: 0, deep: true };
  }
  return { base: base(ARROW_LENGTH + on.gap), side: on.side, inset: on.inset, deep: false };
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
    let curved = 0;
    let deployMeasured = 0;
    for (const { where, res } of canvases) {
      const deploy = deployCanvases.has(res);
      for (const e of res.edges) {
        const node = endpointsOf(res, e)[1];
        const card: Rect | undefined =
          node ?? (deploy ? res.containers.find((c) => c.id === e.to) : undefined);
        if (!card) continue;
        if (deploy) deployMeasured++;
        const ports = portsOf.get(res);
        const head = arrowheadOf(e, card, (side, along) => outlineDepth(ports, node, side, along));
        if (!head) continue;
        sides.add(head.side);
        if (head.inset > SEAT_TOLERANCE) curved++;
        if (head.deep) hidden.push(`${where}: ${e.from} -> ${e.to} (tip inside its outline)`);
        else if (strictlyInside(head.base, card)) hidden.push(`${where}: ${e.from} -> ${e.to}`);
      }
    }
    expect(hidden).toEqual([]);
    // Arrowheads arrive at every side of a card, some tips sit inside the box
    // on a curved outline (allowed its inset, not their depth), and the deploy
    // edges, which end on containers, are measured too: the check is not
    // carried by one easy case.
    expect({ sides: [...sides].sort(), curved: curved > 0, deploy: deployMeasured > 0 }).toEqual({
      sides: ["bottom", "left", "right", "top"],
      curved: true,
      deploy: true,
    });
  });

  it("no crossing mark carries an opacity, which CSS dimming would replace (#3090, TPL-3090)", () => {
    const kinds = new Set<string>();
    const opaque: string[] = [];
    // The facet overlay dims a mark by wrapping it (`followEdges`).
    const dimWrapper = `<g opacity="${FACET_DIM_OPACITY}">`;
    let dimmed = 0;
    let compared = 0;
    for (const { where, svg } of bundles) {
      for (const m of svg.matchAll(/<(\w+)\b[^>]*\sdata-edges="[^"]*"[^>]*>/g)) {
        const [tag, name] = m;
        kinds.add(name);
        if (svg.slice(m.index - dimWrapper.length, m.index) === dimWrapper) dimmed++;
        // Only compare mode gives a mark a diff state.
        if (/\sdata-diff-state="/.test(tag)) compared++;
        // An `opacity` attribute, or an `opacity` declaration in `style`; the
        // stroke and fill opacities multiply with the CSS dim and are fine.
        const style = /\sstyle="([^"]*)"/.exec(tag)?.[1] ?? "";
        if (/\sopacity="/.test(tag) || /(?:^|;)\s*opacity\s*:/.test(style)) {
          opaque.push(`${where}: ${tag}`);
        }
      }
    }
    expect(opaque).toEqual([]);
    // The overlay renders reach marks it dims, the case the CSS-only corpus has none of.
    expect(dimmed).toBeGreaterThan(0);
    // The compare renders reach marks with a diff state, which no other render draws.
    expect(compared).toBeGreaterThan(0);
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

describe("an arrowhead on a curved outline is measured from its real tip (TPL-3494)", () => {
  // A 100 x 60 card whose top outline sits 10px inside the box.
  const card: Rect = { x: 0, y: 0, width: 100, height: 60 };
  const depthAt = (side: Side): number => (side === "top" ? 10 : 0);
  const edge = (from: Point, to: Point) =>
    ({ from: "A", to: "B", fromPoint: from, toPoint: to }) as LayoutEdge;

  it("one that arrives across the side starts outside the box", () => {
    const head = arrowheadOf(edge({ x: 50, y: -40 }, { x: 50, y: 10 }), card, depthAt);
    expect(head).toMatchObject({ side: "top", inset: 10, deep: false });
    expect(strictlyInside(head!.base, card)).toBe(false);
  });

  it("one that runs along the side starts inside the box", () => {
    const head = arrowheadOf(edge({ x: 60, y: 10 }, { x: 20, y: 10 }), card, depthAt);
    expect(head).toMatchObject({ side: "top", deep: false });
    expect(strictlyInside(head!.base, card)).toBe(true);
  });
});
