/**
 * What every group-routing pass agrees on: the boxes edges end on, the gutter and
 * lane pitch, the content bounds and the edge order. Split out of
 * `edge-routing-groups.ts` (#3928).
 */
import type { ChannelLimits } from "./edge-routing-lanes.js";
import type { ContainerRect, LayoutEdge, LayoutNode } from "./layout-types.js";
import type { ObstacleIndex, ObstacleQuery } from "./obstacle-index.js";
import type { Point } from "./edge-geometry.js";
import { framePieces } from "./frame-geometry.js";

/**
 * A routable endpoint box — a laid-out node card or an in-place-expanded
 * container's boundary frame (#1923). Both carry the geometry the router needs,
 * so a service-level edge whose endpoint is an expanded container can anchor on
 * the frame border and be gutter-routed like any other edge.
 */
export type EdgeBox = { id: string; x: number; y: number; width: number; height: number };

/**
 * Resolve edge endpoints to boxes, treating each in-place-expanded container
 * (#1923) as its own box (the frame). Shared by all group-routing passes so a
 * service-level edge whose endpoint is an expanded container is handled the
 * same everywhere — routed, lane-separated, fanned out, and trunked — not just
 * by `routeGroupedEdges`.
 *
 * The matching frame-membership map the exemption is keyed on is no longer cut
 * here: `ObstacleIndex` holds it, built once for the whole chain (#2790).
 */
export function resolveGroupBoxes(
  layoutNodes: Map<string, LayoutNode>,
  expandedFrames?: Map<string, ContainerRect>,
): (id: string) => EdgeBox | undefined {
  return (id: string): EdgeBox | undefined => layoutNodes.get(id) ?? expandedFrames?.get(id);
}

/** Horizontal gap between the outermost frame/node edge and a routing gutter. */
export const GUTTER_GAP = 28;
/**
 * Horizontal spacing between distinct aggregation-trunk lanes (P2c-B), and the
 * pitch at which interior corridors share one gap between two cards (#2611).
 * One constant for both because the column reservation in `layout()` has to
 * size a gap in the same unit the router hands lanes out in — a reservation
 * measured in a different pitch than the pass that consumes it buys either
 * nothing or too much (the ADR-2598 lesson, on the horizontal axis).
 */
export const TRUNK_LANE_GAP = 24;

export interface Gutter {
  x: number;
  /** Which node side the stubs attach to when using this gutter. */
  side: "left" | "right";
}

/**
 * Obstacles an edge must not cross: every other node card, plus every group
 * frame that encloses neither endpoint (an edge legitimately starts and ends
 * inside its own team frame).
 *
 * The exemption is per *endpoint*, which is also what redefines penetration for
 * the regions where two boundary frames overlap (#2179): an edge between two
 * members of the same boundary is exempt from that boundary's frame everywhere,
 * including the widened part, so running through an overlap is not a
 * penetration. A frame neither endpoint belongs to still blocks the whole of it.
 *
 * The set itself lives in `ObstacleIndex` (#2790), built once per routing chain
 * and queried per segment, so this is only the per-edge lookup.
 */
export function obstaclesFor(edge: LayoutEdge, obstacles: ObstacleIndex): ObstacleQuery {
  return obstacles.forEdge(edge.from, edge.to);
}

/** Right-side anchor point (mid-height) of a node. */
export function rightPort(n: EdgeBox): Point {
  return { x: n.x + n.width, y: n.y + n.height / 2 };
}

/**
 * Deterministic, locale-independent edge order by author id (`from` then `to`).
 * Used as the stable tie-break wherever gutter edges are sorted, so snapshots
 * don't depend on `Array.sort` stability or the host locale.
 */
export function cmpEdgeId(a: LayoutEdge, b: LayoutEdge): number {
  return a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : 0;
}

/**
 * Content bounds (leftmost / rightmost x over every card inside `limits` and
 * every frame). The gutter and trunk/single lane x's are all derived from
 * these, so the four routing passes MUST agree on the basis for their lane
 * numbering to align — hence one shared helper rather than inline copies.
 */
export function contentBounds(
  nodes: LayoutNode[],
  frames: ContainerRect[],
  limits: ChannelLimits,
): { minLeft: number; maxRight: number } {
  let minLeft = Infinity;
  let maxRight = -Infinity;
  for (const n of nodes) {
    // Inside a drill-down frame the gutters belong to the frame (#3154): a
    // ghost card placed beside it would otherwise push lane 0 past the border.
    if (!insideLimits(n, limits)) continue;
    minLeft = Math.min(minLeft, n.x);
    maxRight = Math.max(maxRight, n.x + n.width);
  }
  // Coverage, not the recorded rect: a widened frame's strip can reach past the
  // band body's x range, and a gutter placed inside it would not be clear.
  for (const f of frames) {
    for (const p of framePieces(f)) {
      minLeft = Math.min(minLeft, p.x);
      maxRight = Math.max(maxRight, p.x + p.width);
    }
  }
  return { minLeft, maxRight };
}

/** Whether a card lies within the enclosing frame (always, without one). */
function insideLimits(n: LayoutNode, limits: ChannelLimits): boolean {
  return (
    n.x >= limits.left &&
    n.x + n.width <= limits.right &&
    n.y >= limits.ceiling &&
    n.y + n.height <= limits.floor
  );
}
