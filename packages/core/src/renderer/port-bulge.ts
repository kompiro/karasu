// Keeps a slanted edge from running behind the medallion of the card it ends on
// (#4376). The fan spreads ports over the whole top without looking at where
// each edge comes from, so an edge from the right can be given a port on the
// left of the medallion, and the card, drawn over the edges, then hides its
// last stretch. Which edges are straight is known only after routing, so this
// runs right after `seatPortsOnOutline`, wherever that runs.

import type { LayoutEdge, LayoutNode, Rect } from "./layout-types.js";
import type { Point } from "./edge-geometry.js";
import { markParallelBundles, type Reseat } from "./edge-routing-bundles.js";
import type { ObstacleQuery } from "./obstacle-index.js";
import type { ShapePortSide } from "../shapes/shape-registry.js";
import {
  attachableSpans,
  depthAt,
  mapToSpans,
  outlinePoint,
  type NodePorts,
  type PortResolver,
  type Span,
} from "./port-frame.js";
import { isPeripheralEdge } from "./band-routing.js";

/** The closest two arrowheads may be asked to stand on a shoulder a chip shortened. */
const MIN_PORT_PITCH = 12;

/** One end of an edge on the top of a card. `far` is the next point along the edge. */
interface TopEnd {
  edge: LayoutEdge;
  isFrom: boolean;
  tip: Point;
  far: Point;
}

/** How far the segment `a`-`b` passes from `c`. */
function distanceToSegment(c: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2;
  const at = Math.min(1, Math.max(0, t));
  return Math.hypot(a.x + at * dx - c.x, a.y + at * dy - c.y);
}

/**
 * The card an end of `edge` is on. An end on the frame of the page's service has
 * none, even where a card has the service's id (#4345).
 */
function cardAtEnd(
  nodes: ReadonlyMap<string, LayoutNode>,
  edge: LayoutEdge,
  isFrom: boolean,
): LayoutNode | undefined {
  if (edge.frameEnd?.side === (isFrom ? "from" : "to")) return undefined;
  return nodes.get(isFrom ? edge.from : edge.to);
}

/** Whether an end of `edge` runs behind the bulge on the top of its own card. */
export function runsBehindBulge(
  edge: LayoutEdge,
  nodes: ReadonlyMap<string, LayoutNode>,
  resolve: PortResolver | undefined,
): boolean {
  const pts = [edge.fromPoint, ...(edge.waypoints ?? []), edge.toPoint];
  return [
    { node: cardAtEnd(nodes, edge, true), tip: pts[0], far: pts[1] },
    { node: cardAtEnd(nodes, edge, false), tip: pts[pts.length - 1], far: pts[pts.length - 2] },
  ].some(({ node, tip, far }) => {
    const bulge = node && resolve?.(node)?.frame.top.bulge;
    if (!node || !bulge || tip.y > node.y + bulge.r + 0.5) return false;
    return isBehind(centreOf(node, bulge), bulge.r, tip, far);
  });
}

const centreOf = (node: LayoutNode, bulge: { at: number; r: number }): Point => ({
  x: node.x + node.width * bulge.at,
  y: node.y + bulge.r,
});

const isBehind = (centre: Point, r: number, tip: Point, far: Point): boolean =>
  distanceToSegment(centre, tip, far) < r - 0.5;

/**
 * Re-seats the straight edges that run behind a card's bulge, on the side of it
 * they come from. The edges beyond them move along, so the fan keeps its order.
 */
export function clearBulges(
  nodes: ReadonlyMap<string, LayoutNode>,
  edges: readonly LayoutEdge[],
  resolve: PortResolver,
  obstaclesFor: (edge: LayoutEdge) => ObstacleQuery,
): void {
  const routed = edges.filter((edge) => !isPeripheralEdge(edge));
  clearStraight(nodes, routed, resolve, (edge, line) => obstaclesFor(edge).polylineClear(line));
}

/** Whether a line may be drawn for an edge. */
type Allowed = (edge: LayoutEdge, line: Point[]) => boolean;

function clearStraight(
  nodes: ReadonlyMap<string, LayoutNode>,
  edges: readonly LayoutEdge[],
  resolve: PortResolver,
  allowed: Allowed,
): void {
  const byCard = new Map<LayoutNode, TopEnd[]>();
  for (const edge of edges) {
    // A bend carries the edge down onto its port, clear of the bulge.
    if (edge.waypoints?.length) continue;
    for (const isFrom of [true, false]) {
      const node = cardAtEnd(nodes, edge, isFrom);
      const tip = isFrom ? edge.fromPoint : edge.toPoint;
      const far = isFrom ? edge.toPoint : edge.fromPoint;
      if (!node || far.y >= node.y || tip.y > node.y + node.height / 2) continue;
      const ends = byCard.get(node);
      if (ends) ends.push({ edge, isFrom, tip, far });
      else byCard.set(node, [{ edge, isFrom, tip, far }]);
    }
  }
  for (const [node, ends] of byCard) {
    const ports = resolve(node);
    if (!ports?.frame.top.bulge) continue;
    // By where each edge comes from, not by its port: a pass before this one may
    // have crossed the ports, and every end moved below then comes from one half.
    ends.sort((a, b) => a.far.x - b.far.x || a.tip.x - b.tip.x);
    // The right half, then the left one as its mirror image.
    clearHalf(node, ports, ends, 1, allowed);
    clearHalf(node, ports, [...ends].reverse(), -1, allowed);
  }
}

/**
 * `ends` runs towards the half being cleared: left to right for `dir` 1. From
 * the first edge that comes from that half and is hidden, every end is spread
 * over the crown and the shoulder there, or over the shoulder alone when an
 * edge is too flat for the crown.
 */
function clearHalf(
  node: LayoutNode,
  { frame, keepOuts }: NodePorts,
  ends: TopEnd[],
  dir: 1 | -1,
  allowed: Allowed,
): void {
  const top = frame.top;
  const { at, r } = top.bulge!;
  const centre = centreOf(node, { at, r });
  const hidden = (tip: Point, far: Point) =>
    (far.x - centre.x) * dir > 0 && isBehind(centre, r, tip, far);

  const crown = top.spans.filter((s) => s.from <= at && s.to >= at);
  const shoulder = top.spans.filter((s) => (dir > 0 ? s.from > at : s.to < at));
  for (const withCrown of [true, false]) {
    const first = ends.findIndex((e) => hidden(e.tip, e.far));
    if (first === -1) return;
    // An end that shows, and whose port is on the other side, has nothing to make way for.
    const from = ends[first].tip.x;
    const moving = ends
      .slice(first)
      .filter((e) => (e.tip.x - from) * dir >= 0 || hidden(e.tip, e.far));
    const beside = roomFor(moving.length, node, top, shoulder, keepOuts);
    const spans = withCrown ? [...crown, ...beside] : beside;
    if (spans.length === 0) continue;
    spans.sort((a, b) => a.from - b.from);
    const tips = moving.map((_, i) => {
      const t = (i + 1) / (moving.length + 1);
      const along = mapToSpans(spans, dir > 0 ? t : 1 - t);
      return { x: node.x + node.width * along, y: node.y + depthAt(top, along) };
    });
    // Never worse: an edge through a card is a lie, one behind a medallion a blemish.
    if (!moving.every((e, i) => allowed(e.edge, [e.far, tips[i]]))) continue;
    moving.forEach((e, i) => {
      e.tip = tips[i];
      if (e.isFrom) e.edge.fromPoint = tips[i];
      else e.edge.toPoint = tips[i];
    });
  }
}

/**
 * The shoulder less what the card's chip claims, or the whole shoulder when that
 * leaves no room for `count` arrowheads: the chip sits below the border, so an
 * arrow above it still shows.
 */
function roomFor(
  count: number,
  node: LayoutNode,
  top: ShapePortSide,
  shoulder: Span[],
  keepOuts: NodePorts["keepOuts"],
): Span[] {
  const side = { ...top, spans: shoulder };
  const left = attachableSpans(
    node,
    "top",
    { top: side, right: side, bottom: side, left: side },
    keepOuts,
  );
  const room = left.reduce((sum, s) => sum + (s.to - s.from), 0) * node.width;
  return room >= count * MIN_PORT_PITCH ? left : shoulder;
}

/**
 * A `Reseat` for `markParallelBundles`: the top of a card with a medallion is
 * neither flat nor at one height, so an end slid along it goes to the nearest
 * place the outline takes a port.
 */
export function reseatOnTop(
  cardOf: (edge: LayoutEdge, isFrom: boolean) => LayoutNode | undefined,
  resolve: PortResolver | undefined,
): Reseat {
  return (edge, isFrom, before, after) => {
    const node = cardOf(edge, isFrom);
    const frame = node && resolve?.(node)?.frame;
    if (!node || !frame?.top.bulge || before.y > node.y + frame.top.bulge.r + 0.5) return undefined;
    return outlinePoint(node, "top", (after.x - node.x) / node.width, frame);
  };
}

/** `markParallelBundles` for one canvas, whose cards and expanded frames are found by id. */
export function bundleCanvasEdges(
  nodes: ReadonlyMap<string, LayoutNode>,
  edges: LayoutEdge[],
  resolve: PortResolver | undefined,
  expandedFrames?: ReadonlyMap<string, Rect>,
): void {
  const reseat = reseatOnTop((e, isFrom) => cardAtEnd(nodes, e, isFrom), resolve);
  const moved = new Set<LayoutEdge>();
  markParallelBundles(
    edges,
    (id) => nodes.get(id) ?? expandedFrames?.get(id),
    (edge, isFrom, before, after) => {
      const at = reseat(edge, isFrom, before, after);
      if (at) moved.add(edge);
      return at;
    },
  );
  // A wide bundle from one side reaches past the medallion. The nudge looks at no
  // card on the way, so neither does this.
  if (resolve) clearStraight(nodes, [...moved], resolve, () => true);
}
