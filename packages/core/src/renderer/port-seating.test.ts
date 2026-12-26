import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { extractView } from "../view/view-extract.js";
import { resolveStyles } from "../resolver/style-resolver.js";
import { getBuiltinStyleSheet } from "../builtins/default-style.js";
import { layout } from "./layout.js";
import { render } from "./svg-renderer.js";
import "./shapes.js";
import type { LayoutNode, LayoutResult, Rect } from "./layout-types.js";

/**
 * #2422 end to end: what the shapes declare has to survive the routing chain.
 * Every candidate pass re-anchors the edges it reroutes, so these run through
 * the whole `layout()` rather than the port pass alone.
 */

const MODEL = `system S {
  user Customer [human] { label "Customer" description "buys things" }
  service Shop { label "Shop" description "sells things" }
  service Billing { label "Billing" description "charges cards" }
  database Db { label "Orders" table t }
  storage Media { label "Media" bucket b }
  queue Events { label "Events" queue-item e }
  Customer -> Shop "buy"
  Customer -> Billing "pay"
  Shop -> Db "read"
  Shop -> Media "store"
  Shop -> Events "publish"
  Billing -> Db "write"
  Db -> Customer "notify"
}`;

function layoutOf(source: string, withStyles = true): LayoutResult {
  const parsed = Parser.parse(source);
  const styles = resolveStyles(parsed.value.systems, [getBuiltinStyleSheet()]);
  const slice = extractView(parsed.value.systems, []);
  return layout(slice, {
    shapeForNode: withStyles
      ? (id) => {
          const style = styles.nodes.get(id) ?? styles.defaultNodeStyle;
          return typeof style.shape === "string" ? style.shape : style.shape.url;
        }
      : undefined,
  });
}

/** Every endpoint, with the node it lands on. */
/**
 * A card by the id an edge endpoint names; the multi-system root keys its Map
 * by (system, id) and keeps the bare id on the card (#2917).
 */
function nodeOf(res: LayoutResult, id: string): LayoutNode | undefined {
  return res.nodes.get(id) ?? [...res.nodes.values()].find((n) => n.id === id);
}

function endpoints(res: LayoutResult): { node: LayoutNode; point: { x: number; y: number } }[] {
  const out: { node: LayoutNode; point: { x: number; y: number } }[] = [];
  for (const edge of res.edges) {
    if (edge.ghost || edge.cyclic) continue;
    const from = nodeOf(res, edge.from);
    const to = nodeOf(res, edge.to);
    if (from) out.push({ node: from, point: edge.fromPoint });
    if (to) out.push({ node: to, point: edge.toPoint });
  }
  return out;
}

function inside(rect: Rect, p: { x: number; y: number }): boolean {
  return p.x > rect.x && p.x < rect.x + rect.width && p.y > rect.y && p.y < rect.y + rect.height;
}

/**
 * Whether a point is on the drawn outline of a medallion card: `user`, `cylinder`, `queue`, `cloud`.
 * The straight borders count only between the 8px rounded corners, where no port belongs.
 */
function onMedallionCard(card: Rect, p: { x: number; y: number }): boolean {
  const medR = Math.min(13, card.height * 0.18);
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
  const dx = p.x - (card.x + card.width / 2);
  const top = card.y + medR;
  if (near(p.x, card.x) || near(p.x, card.x + card.width)) {
    return p.y >= top + 7.5 && p.y <= card.y + card.height - 7.5;
  }
  const betweenCorners = Math.abs(dx) <= card.width / 2 - 7.5;
  if (near(p.y, card.y + card.height)) return betweenCorners;
  if (p.y < top - 0.5) return near(Math.hypot(dx, p.y - top), medR);
  return near(p.y, top) && Math.abs(dx) >= medR - 0.5 && betweenCorners;
}

describe("ports land on the drawn outline", () => {
  // A top port is on the medallion's crown or on the card's border clear of the
  // medallion; a side port is on the card, below that border (#4376).
  it.each(["Customer", "Db", "Media", "Events"])(
    "seats every endpoint of %s on its card or its medallion",
    (id) => {
      const res = layoutOf(MODEL);
      const card = nodeOf(res, id)!;
      const arrivals = endpoints(res).filter((e) => e.node.id === id);
      expect(arrivals.length).toBeGreaterThan(0);
      expect(arrivals.filter(({ point }) => !onMedallionCard(card, point))).toEqual([]);
    },
  );

  it("leaves a diagram of plain boxes exactly where it was", () => {
    const boxes = `system S {
  service A { label "A" }
  service B { label "B" }
  service C { label "C" }
  A -> B "x"
  A -> C "y"
}`;
    const framed = layoutOf(boxes);
    const bare = layoutOf(boxes, false);
    expect(framed.edges.map((e) => [e.fromPoint, e.toPoint])).toEqual(
      bare.edges.map((e) => [e.fromPoint, e.toPoint]),
    );
  });
});

/**
 * #2385: an actor's edges left the bounding box while its figure was drawn 30%
 * narrower, so a side-anchored edge began 67px clear of the actor, floating in
 * blank canvas. Both ends of that gap have since moved — the figure became a
 * full-width card (#2412) and the ports moved onto the declared outline
 * (#2422) — which is exactly why the guard has to read the SVG. Measuring the
 * endpoints against the bounding box would pass whether or not the drawing
 * agrees with it; these read the `rect` the renderer emitted.
 */
describe("an actor's ports agree with the figure it draws", () => {
  /** An actor with a target on each side (the client-mcp shape) and one below. */
  const ACTOR = `system S {
  user Agent [ai] { label "Agent" }
  service Core { label "Core" }
  service Left [external] { label "Left" }
  service Right [external] { label "Right" }
  Agent -> Left "tool-use"
  Agent -> Right "tool-use"
  Agent -> Core "use"
}`;

  function svgOf(source: string): string {
    const parsed = Parser.parse(source);
    const styles = resolveStyles(parsed.value.systems, [getBuiltinStyleSheet()]);
    return render(extractView(parsed.value.systems, []), styles);
  }

  // `\b` would let `width` match inside `stroke-width`, which reads the right
  // number today only because `width` happens to be emitted first.
  function num(tag: string, name: string): number {
    const m = new RegExp(`(?:^|\\s)${name}="(-?[\\d.]+)"`).exec(tag);
    if (!m) throw new Error(`no ${name} in ${tag}`);
    return Number(m[1]);
  }

  /** The markup of one node's group, up to wherever the next node starts. */
  function nodeGroup(svg: string, id: string): string {
    const start = svg.indexOf(`data-node-id="${id}"`);
    expect(start, `no node group for ${id}`).toBeGreaterThan(-1);
    const next = svg.indexOf("data-node-id=", start + 1);
    return svg.slice(start, next === -1 ? undefined : next);
  }

  function firstTag(group: string, name: string): string {
    const m = new RegExp(`<${name} [^>]*>`).exec(group);
    if (!m) throw new Error(`no <${name}> drawn`);
    return m[0];
  }

  /** Endpoints of the drawn connectors that terminate on `id`. */
  function drawnEndpointsOn(svg: string, id: string): { x: number; y: number }[] {
    const out: { x: number; y: number }[] = [];
    const re =
      /data-edge-from="([^"]+)" data-edge-to="([^"]+)"[^>]*>(<line [^>]*>|<polyline [^>]*>)/g;
    for (const [, from, to, shape] of svg.matchAll(re)) {
      const ends = shape.startsWith("<line")
        ? [
            { x: num(shape, "x1"), y: num(shape, "y1") },
            { x: num(shape, "x2"), y: num(shape, "y2") },
          ]
        : (() => {
            const pts = /points="([^"]+)"/
              .exec(shape)![1]
              .split(" ")
              .map((p) => {
                const [x, y] = p.split(",").map(Number);
                return { x, y };
              });
            return [pts[0], pts[pts.length - 1]];
          })();
      if (from === id) out.push(ends[0]);
      if (to === id) out.push(ends[1]);
    }
    return out;
  }

  it("starts every edge on the drawn card, never in the empty strip around it", () => {
    const svg = svgOf(ACTOR);
    const group = nodeGroup(svg, "Agent");
    const card = firstTag(group, "rect");
    const rect = {
      x: num(card, "x"),
      y: num(card, "y"),
      width: num(card, "width"),
      height: num(card, "height"),
    };

    const eps = 0.5;
    const ends = drawnEndpointsOn(svg, "Agent");
    expect(ends).toHaveLength(3);
    for (const p of ends) {
      const onSide = Math.abs(p.x - rect.x) < eps || Math.abs(p.x - (rect.x + rect.width)) < eps;
      const onCap = Math.abs(p.y - rect.y) < eps || Math.abs(p.y - (rect.y + rect.height)) < eps;
      const withinX = p.x >= rect.x - eps && p.x <= rect.x + rect.width + eps;
      const withinY = p.y >= rect.y - eps && p.y <= rect.y + rect.height + eps;
      expect(
        (onSide && withinY) || (onCap && withinX),
        `port at ${p.x},${p.y} is off the card drawn at ${rect.x},${rect.y} ${rect.width}x${rect.height}`,
      ).toBe(true);
    }
    // The reported case: a target to the side, entered from the card's border.
    expect(ends.filter((p) => Math.abs(p.x - rect.x) < eps)).toHaveLength(1);
    expect(ends.filter((p) => Math.abs(p.x - (rect.x + rect.width)) < eps)).toHaveLength(1);

    // Landing on the card is a stronger claim than landing on the bounding box
    // only while the two differ, so the difference is measured rather than
    // assumed: the drawn card stays inside the box and is strictly smaller
    // somewhere. A figure that grows to fill its box would leave the assertions
    // above passing as the bbox test they exist to replace, and fails here.
    const box = layoutOf(ACTOR).nodes.get("Agent")!;
    expect(rect.x).toBeGreaterThanOrEqual(box.x - eps);
    expect(rect.y).toBeGreaterThanOrEqual(box.y - eps);
    expect(rect.x + rect.width).toBeLessThanOrEqual(box.x + box.width + eps);
    expect(rect.y + rect.height).toBeLessThanOrEqual(box.y + box.height + eps);
    expect(
      rect.x > box.x + eps ||
        rect.y > box.y + eps ||
        rect.width < box.width - eps ||
        rect.height < box.height - eps,
      `the card fills its bounding box (${box.x},${box.y} ${box.width}x${box.height}), so the ports above were only checked against the box`,
    ).toBe(true);
  });
});

describe("ports keep out of the card's own chrome", () => {
  // Found by eye on the guide diagrams: a lone vertical edge came out slanted
  // because its port slid sideways for a chip. The clearance is worth a few
  // pixels, not a diagonal in a diagram whose language is right angles.
  it("does not tilt a lone straight edge to clear a chip", () => {
    const pair = `system S {
  service Up { label "Up" }
  service Down { label "Down" }
  Up -> Down "x"
}`;
    const parsed = Parser.parse(pair);
    const styles = resolveStyles(parsed.value.systems, [getBuiltinStyleSheet()]);
    const slice = extractView(parsed.value.systems, []);
    const res = layout(slice, {
      shapeForNode: (id) => {
        const style = styles.nodes.get(id) ?? styles.defaultNodeStyle;
        return typeof style.shape === "string" ? style.shape : style.shape.url;
      },
      // A lane wide enough to cover the middle of the top edge, which is where
      // this edge lands.
      chipZoneFor: (node) => ({
        x: node.x + node.width * 0.25,
        y: node.y,
        width: node.width * 0.75,
        height: 24,
      }),
    });
    const edge = res.edges[0];
    expect(edge.waypoints ?? []).toHaveLength(0);
    expect(edge.fromPoint.x).toBeCloseTo(edge.toPoint.x, 6);
  });

  // A fan-in puts ports across the whole top edge, including the corner the
  // chip and the buttons occupy — without a keep-out the rightmost lands there.
  const FAN_IN = `system S {
  service A { label "A" }
  service B { label "B" }
  service C { label "C" }
  service D { label "D" }
  database Store { label "Store" table t }
  A -> Store "w"
  B -> Store "w"
  C -> Store "w"
  D -> Store "w"
}`;

  it("never lands inside a corner lane", () => {
    const parsed = Parser.parse(FAN_IN);
    const styles = resolveStyles(parsed.value.systems, [getBuiltinStyleSheet()]);
    const slice = extractView(parsed.value.systems, []);
    // A generous lane: the whole right half of every card's top band. Ports
    // must move out of it, which is what the renderer's real (narrower) zone
    // asks for too. Stated as a function of the card, because `layout` shifts
    // every coordinate at the end — a rectangle captured while it ran would
    // describe a place the finished diagram does not have.
    const laneOf = (node: LayoutNode): Rect => ({
      x: node.x + node.width / 2,
      y: node.y,
      width: node.width / 2,
      height: 24,
    });
    const res = layout(slice, {
      shapeForNode: (id) => {
        const style = styles.nodes.get(id) ?? styles.defaultNodeStyle;
        return typeof style.shape === "string" ? style.shape : style.shape.url;
      },
      chipZoneFor: laneOf,
    });

    const arrivals = endpoints(res).filter((e) => e.node.id === "Store");
    expect(arrivals).toHaveLength(4);
    for (const { node, point } of endpoints(res)) {
      expect(
        inside(laneOf(node), point),
        `${node.id} port at ${point.x},${point.y} is under the lane`,
      ).toBe(false);
    }
  });
});

describe("the multi-system root view seats ports too (#2515)", () => {
  // #2452 gave every card outline-seated endpoints, but `layoutMultipleSystems`
  // passed no port resolver, so the root view kept bbox anchors while the same
  // system's drill-down view got the outline (TPL-219: a view state that
  // behaves differently across surfaces). Two arrivals per store, because a
  // lone endpoint lands at the horizontal centre where the medallion touches
  // the bbox edge anyway and so cannot tell the two apart.
  const TWO_SYSTEMS = `
system Shop {
  service Orders { label "Orders" }
  service Catalog { label "Catalog" }
  database ShopDb { label "Shop DB" table t }
  Orders -> ShopDb "persists"
  Catalog -> ShopDb "reads"
}
system Billing {
  service Invoicing { label "Invoicing" }
  service Ledger { label "Ledger" }
  database BillingDb { label "Billing DB" table t }
  Invoicing -> BillingDb "persists"
  Ledger -> BillingDb "posts"
}`;

  it("puts database endpoints on the card's border in the root view", () => {
    const res = layoutOf(TWO_SYSTEMS);
    // Two systems, so this is the multi-system path.
    expect(res.containers.filter((c) => !c.ghost).length).toBe(2);

    for (const dbId of ["ShopDb", "BillingDb"]) {
      // The root Map is keyed by (system, id) (#2917); read the card by its bare id.
      const db = [...res.nodes.values()].find((n) => n.id === dbId)!;
      const arrivals = endpoints(res).filter((e) => e.node.id === dbId);
      expect(arrivals.length, `${dbId} arrivals`).toBe(2);
      for (const { point } of arrivals) {
        // The arrivals sat on the box's edge before the resolver reached this
        // path; the card's border runs a medallion radius below it.
        expect(point.y, `${dbId} port off the bbox edge`).toBeGreaterThan(db.y + 0.25);
        expect(onMedallionCard(db, point), `${dbId} port on the outline`).toBe(true);
      }
    }
  });
});
