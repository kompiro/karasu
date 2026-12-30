/**
 * Trunk aggregation of the group router: the gutter edges that enter one node,
 * or leave one, share a trunk. Split out of `edge-routing-groups.ts` (#3928).
 */
import { type ChannelLimits, NO_CHANNEL_LIMITS } from "./edge-routing-lanes.js";
import type { ContainerRect, LayoutEdge, LayoutNode } from "./layout-types.js";
import {
  type EdgeBox,
  GUTTER_GAP,
  TRUNK_LANE_GAP,
  contentBounds,
  obstaclesFor,
  resolveGroupBoxes,
  rightPort,
} from "./edge-routing-group-parts.js";
import type { ObstacleIndex } from "./obstacle-index.js";
import type { Point } from "./edge-geometry.js";
import { bundleEnd, byBundle } from "./edge-bundle-key.js";

/**
 * Aggregation trunks (Issue #1859, P2c slice B). After `routeGroupedEdges` sends
 * every cross-band edge out to a side gutter, edges that share an infra/external
 * **target** still land on the one default gutter x, so two targets' spines
 * overlap. This pass gives each shared target its own **trunk lane** and merges
 * its incoming edges onto a single vertical spine that enters the target once —
 * the grouping analogue of karasu's aggregation concept.
 *
 * Only fan-in targets (≥ 2 gutter-routed incoming edges) form a trunk. Each
 * trunked edge is tagged `trunkId = <target id>` (`bundleEnd`); the elbow where its horizontal
 * stub meets the spine (`waypoints[0]`) is the merge point a junction dot marks
 * in P2c-C. Edge identity is preserved — each `LayoutEdge` stays its own line
 * sharing the spine geometry, not a single merged edge (ADR-1185 stance).
 *
 * Penetration-safe: trunk lanes sit in the right gutter (x > every card/frame),
 * so their verticals are clear by construction; each edge's candidate route is
 * still verified, and a target whose edges cannot all be cleanly re-routed keeps
 * the `routeGroupedEdges` result (never worse — AC-1 preserved).
 */
export function aggregateGroupTrunks(
  layoutNodes: Map<string, LayoutNode>,
  layoutEdges: LayoutEdge[],
  frames: ContainerRect[],
  /** The chain's shared obstacle index (#2790). */
  obstacleIndex: ObstacleIndex,
  expandedFrames?: Map<string, ContainerRect>,
  /** The enclosing frame, which the gutters are measured inside (#3154). */
  limits: ChannelLimits = NO_CHANNEL_LIMITS,
): void {
  const nodes = [...layoutNodes.values()];
  if (nodes.length === 0) return;

  const { maxRight } = contentBounds(nodes, frames, limits);

  const boxOf = resolveGroupBoxes(layoutNodes, expandedFrames);

  // Group the gutter-routed edges (set by routeGroupedEdges) by their target.
  const byTarget = new Map<string, LayoutEdge[]>();
  for (const edge of layoutEdges) {
    if (edge.ghost) continue;
    if (!isVerticalGutterRoute(edge)) continue;
    const key = bundleEnd(edge, edge.to);
    const list = byTarget.get(key);
    if (list) list.push(edge);
    else byTarget.set(key, [edge]);
  }

  // Eligible trunks: a shared target with ≥ 2 incoming edges, all of which can
  // be cleanly re-routed onto a right-side spine. Clearance is lane-independent
  // (any x beyond maxRight has a clear vertical), so probe with a nominal x.
  const nominalX = maxRight + GUTTER_GAP;
  const eligible: { target: EdgeBox; edges: LayoutEdge[] }[] = [];
  for (const edges of byTarget.values()) {
    const target = boxOf(edges[0].to);
    if (edges.length < 2 || !target) continue;
    // Trunk the subset that can be cleanly re-routed onto the right spine. An
    // edge whose stub is blocked keeps its `routeGroupedEdges` result instead of
    // suppressing the trunk for every sibling — the resolvable edges still get
    // merged, and the blocked one is never worse than before (AC-1 preserved).
    const clear = edges.filter((e) => {
      const from = boxOf(e.from);
      if (!from) return false;
      const path = trunkPath(from, target, nominalX);
      return obstaclesFor(e, obstacleIndex).polylineClear(path);
    });
    if (clear.length >= 2) eligible.push({ target, edges: clear });
  }

  // Deterministic lane order: topmost target first, then its id and the cycle's
  // trunk apart. Each gets its own vertical lane so distinct spines no longer overlap.
  eligible.sort((a, b) => a.target.y - b.target.y || byBundle(a.edges, b.edges, "to"));
  eligible.forEach(({ target, edges }, lane) => {
    // Lanes start one gap *beyond* the default gutter (`maxRight + GUTTER_GAP`),
    // which `routeGroupedEdges` uses for non-trunked single edges — so a trunk
    // spine never co-renders on top of a single-incoming edge's spine.
    const trunkX = maxRight + GUTTER_GAP + (lane + 1) * TRUNK_LANE_GAP;
    const targetPort = rightPort(target);
    for (const edge of edges) {
      const from = boxOf(edge.from)!;
      const sourcePort = rightPort(from);
      edge.fromPoint = sourcePort;
      edge.toPoint = targetPort;
      edge.waypoints = [
        { x: trunkX, y: sourcePort.y },
        { x: trunkX, y: targetPort.y },
      ];
      edge.trunkId = bundleEnd(edge, target.id);
      // A trunked edge runs down the shared spine, so an against-flow dash would
      // stripe only its half of a spine it co-renders with forward siblings —
      // a visibly inconsistent solid/dashed overlap. The trunk subsumes the
      // backward signal, so clear it (the merge geometry, not the dash, conveys
      // fan-in). P2c-C's junction dot marks the merge.
      edge.groupBackward = false;
    }
  });
}

/**
 * Fan-out trunks (#2885), the mirror of `aggregateGroupTrunks`. Edges leaving
 * **one source** for gutter-routed targets each take their own corridor and
 * their own fanned port, so a card with eight outgoing edges pays eight stubs
 * crossing each other at its own side. This bundles them onto one spine that
 * leaves the source once and sheds a branch at each target's row. It is a
 * split rather than a merge, so the count the spine carries goes *down* as the
 * siblings leave.
 *
 * Sharing an exit is its own claim ("these leave this node together"), not an
 * extension of ADR-1859 AC-2, which is about the target side only.
 *
 * Runs after the fan-in pass and never touches an edge that pass trunked: a
 * shared target is the stronger statement of the two. Each bundled edge is
 * tagged `outTrunkId = <source id>`; the elbow where it leaves the spine
 * (`waypoints[last]`) is its branch point. Eligibility has the fan-in shape:
 * the subset of a source's gutter edges whose rerouted path is clear, if that
 * subset has ≥ 2 edges; the others keep the route they had (never worse).
 *
 * Lanes are numbered beyond every fan-in spine, so the two kinds never share
 * an x; `distributeGutterLanes` then numbers single corridors beyond both.
 */
export function aggregateGroupSourceTrunks(
  layoutNodes: Map<string, LayoutNode>,
  layoutEdges: LayoutEdge[],
  frames: ContainerRect[],
  /** The chain's shared obstacle index (#2790). */
  obstacleIndex: ObstacleIndex,
  expandedFrames?: Map<string, ContainerRect>,
  /** The enclosing frame, which the gutters are measured inside (#3154). */
  limits: ChannelLimits = NO_CHANNEL_LIMITS,
): void {
  const nodes = [...layoutNodes.values()];
  if (nodes.length === 0) return;

  const { maxRight } = contentBounds(nodes, frames, limits);
  const boxOf = resolveGroupBoxes(layoutNodes, expandedFrames);

  const bySource = new Map<string, LayoutEdge[]>();
  for (const edge of layoutEdges) {
    if (edge.ghost || edge.trunkId !== undefined) continue;
    if (!isVerticalGutterRoute(edge)) continue;
    const key = bundleEnd(edge, edge.from);
    const list = bySource.get(key);
    if (list) list.push(edge);
    else bySource.set(key, [edge]);
  }

  // Probe with the same nominal x the fan-in pass uses: any x beyond `maxRight`
  // has a clear vertical, so clearance does not depend on the lane.
  const nominalX = maxRight + GUTTER_GAP;
  const eligible: { source: EdgeBox; edges: LayoutEdge[] }[] = [];
  for (const edges of bySource.values()) {
    const source = boxOf(edges[0].from);
    if (edges.length < 2 || !source) continue;
    const clear = edges.filter((e) => {
      const target = boxOf(e.to);
      if (!target) return false;
      return obstaclesFor(e, obstacleIndex).polylineClear(trunkPath(source, target, nominalX));
    });
    if (clear.length >= 2) eligible.push({ source, edges: clear });
  }
  if (eligible.length === 0) return;

  const spineBase = Math.max(maxRight + GUTTER_GAP, maxTrunkXOf(layoutEdges));
  // Nest the spines: the shortest nearest the cards. Every branch runs from its
  // spine towards the cards, so it crosses each inner spine whose extent spans
  // its row. A spine inside another's extent, placed outside it, would cross it
  // with every branch it has; placed inside, it is crossed only by the outer
  // one's branches that fall within it. Then topmost source, then bundle.
  const extent = ({ source, edges }: { source: EdgeBox; edges: LayoutEdge[] }) => {
    const ys = [rightPort(source).y, ...edges.map((e) => rightPort(boxOf(e.to)!).y)];
    return Math.max(...ys) - Math.min(...ys);
  };
  eligible.sort(
    (a, b) =>
      extent(a) - extent(b) || a.source.y - b.source.y || byBundle(a.edges, b.edges, "from"),
  );
  eligible.forEach(({ source, edges }, lane) => {
    const spineX = spineBase + (lane + 1) * TRUNK_LANE_GAP;
    const sourcePort = rightPort(source);
    for (const edge of edges) {
      const targetPort = rightPort(boxOf(edge.to)!);
      edge.fromPoint = sourcePort;
      edge.toPoint = targetPort;
      edge.waypoints = [
        { x: spineX, y: sourcePort.y },
        { x: spineX, y: targetPort.y },
      ];
      edge.outTrunkId = bundleEnd(edge, source.id);
      // Siblings co-render on one spine, so an against-flow dash would stripe
      // only its half of a line it shares with forward siblings. Same reasoning
      // as the fan-in trunk: the bundle, not the dash, carries the shape.
      edge.groupBackward = false;
    }
  });
}

/**
 * The rightmost spine x any trunk pass has allocated, or `-Infinity` when none
 * has. Read from the real geometry rather than a lane count, so each later pass
 * numbers its lanes beyond whatever the earlier ones actually used.
 */
export function maxTrunkXOf(layoutEdges: readonly LayoutEdge[]): number {
  let x = -Infinity;
  for (const e of layoutEdges) {
    if (
      (e.trunkId !== undefined || e.outTrunkId !== undefined) &&
      e.waypoints &&
      e.waypoints.length === 2
    ) {
      x = Math.max(x, e.waypoints[0].x);
    }
  }
  return x;
}

/** The right-side trunk polyline for one source→target edge at column `x`. */
function trunkPath(from: EdgeBox, target: EdgeBox, x: number): Point[] {
  const sourcePort = rightPort(from);
  const targetPort = rightPort(target);
  return [sourcePort, { x, y: sourcePort.y }, { x, y: targetPort.y }, targetPort];
}

/** A `routeGroupedEdges` gutter route: two waypoints forming a vertical corridor. */
function isVerticalGutterRoute(edge: LayoutEdge): boolean {
  return (
    edge.waypoints !== undefined &&
    edge.waypoints.length === 2 &&
    edge.waypoints[0].x === edge.waypoints[1].x
  );
}
