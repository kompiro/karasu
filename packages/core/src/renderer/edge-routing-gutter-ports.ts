/**
 * The gutter port fan-out: spreads the edge ends that share one side of a card.
 * Split out of `edge-routing-groups.ts` (#3928).
 */
import { BBOX_PORT_FRAME, type PortResolver, attachableSpans, mapToSpans } from "./port-frame.js";
import type { ContainerRect, LayoutEdge, LayoutNode } from "./layout-types.js";
import {
  type EdgeBox,
  cmpEdgeId,
  obstaclesFor,
  resolveGroupBoxes,
} from "./edge-routing-group-parts.js";
import type { ObstacleIndex, ObstacleQuery } from "./obstacle-index.js";
import type { Point } from "./edge-geometry.js";
import { buildSegmentIndex, changedSegments } from "./edge-routing-segment-index.js";
import { channelBandsOf } from "./edge-routing-row-grid.js";
import { isPeripheralEdge } from "./band-routing.js";

type NodeSide = "left" | "right" | "top" | "bottom";

/**
 * One attachment of a gutter corridor to a node's edge: the source end of an
 * outgoing edge, the target end of an incoming edge, or — for a trunk — the one
 * shared target entry of all its siblings (moved together, staying merged).
 */
interface GutterAttach {
  edges: LayoutEdge[];
  /** Which end of each edge attaches here. */
  end: "source" | "target";
  /** Corridor far-end y — orders the fan so it nests (fewest crossings). */
  sortKey: number;
}

/**
 * Fan out the anchors of every edge that touches the same node on the same
 * side (Issue #1927, generalised in #2610). `routeGroupedEdges` /
 * `aggregateGroupTrunks` attach *every* gutter edge to the node's mid-edge
 * port (`y + height/2`), so two edges leaving **or entering** one node on one
 * side share that point and their horizontal stubs run **collinearly** — near
 * the node they render as one line, not N. This distributes the attachments
 * on a node/side across the side so each edge gets its own stub.
 *
 * **Every** attachment on the side takes part, not only the gutter corridors
 * this pass began with (#2610): an interior L (`routeOrthogonalEdges`) or a
 * straight edge keeps the port `distributePorts` gave it, and once the
 * gutter edges are fanned over the same side independently of those, a fanned
 * position lands on a port that is still in use — two edges into one card
 * sharing the drop into it, which is exactly what the pass exists to prevent.
 * One distribution per side, over everything attached there, cannot collide
 * with itself. A side nothing rerouted comes out where `distributePorts` put
 * it (same positions, same order), so untouched diagrams are unchanged.
 *
 * Trunk siblings (same `trunkId`) share ONE target entry by design (the P2c-B
 * merge) — they count as a single attachment and move together, staying merged.
 * Fan-out siblings (same `outTrunkId`, #2885) share their source exit the same
 * way.
 *
 * Left/right attachments fan out across the node *height* (vary y);
 * top/bottom attachments fan across the node *width* (vary x). Attachments
 * are ordered by where the route goes next — the coordinate, along the side,
 * of the first bend away from the port (for a straight edge, its far end) —
 * so the fan nests and stubs do not cross each other at the card.
 *
 * Runs *after* `distributeGutterLanes` so the lane x's are final. Only a
 * node/side with >= 2 attachments moves; a lone one keeps its port (no churn).
 *
 * Penetration-safe: each restubbed route is verified against the obstacle set
 * and a move is applied only if every edge in the attachment stays clear, else
 * the anchor is left where it was (never worse — AC-1 preserved). A stub
 * perpendicular to the side carries its adjacent bend along, so the route
 * keeps its shape; a slanted first segment (a straight edge) just re-aims.
 *
 * The fan is spread over the side's **attachable spans** (#2608) — what the
 * shape's outline covers, minus the chrome keep-outs — through the same
 * mapping `distributePorts` uses, rather than over the bounding box. Spread
 * over the box, every position that landed under a corner chip or on a
 * card's medallion was later clamped by `seatPortsOnOutline` onto the span's
 * edge, and several fanned edges came back out of that clamp sharing one
 * port: the collinear stubs this pass exists to prevent, re-created two passes
 * later. Without a resolver the spans are the whole side and the fan is what
 * it always was.
 */
export function fanOutGutterPorts(
  layoutNodes: Map<string, LayoutNode>,
  layoutEdges: LayoutEdge[],
  /** The chain's shared obstacle index (#2790). */
  obstacleIndex: ObstacleIndex,
  expandedFrames?: Map<string, ContainerRect>,
  ports?: PortResolver,
): void {
  const nodes = [...layoutNodes.values()];
  if (nodes.length === 0) return;
  const boxOf = resolveGroupBoxes(layoutNodes, expandedFrames);

  // Collect attachments per (box, side). A box is a node card or an expanded
  // container frame (#1923), so several service-level edges leaving one frame on
  // one side get fanned out just like a node's edges. Trunk target-entries are
  // merged per `trunkId` so all siblings share one slot (and one moved entry
  // point). Keyed by box object (not a delimited string), so ids with spaces are
  // safe.
  const emptySides = (): Record<NodeSide, GutterAttach[]> => ({
    left: [],
    right: [],
    top: [],
    bottom: [],
  });
  const bySide = new Map<EdgeBox, Record<NodeSide, GutterAttach[]>>();
  const trunkSlot = new Map<string, GutterAttach>(); // by `trunkId` (unique per target)
  const outTrunkSlot = new Map<string, GutterAttach>(); // by `outTrunkId` (unique per source)
  const push = (node: EdgeBox, side: NodeSide, a: GutterAttach) => {
    let rec = bySide.get(node);
    if (!rec) bySide.set(node, (rec = emptySides()));
    rec[side].push(a);
  };

  for (const e of layoutEdges) {
    if (isPeripheralEdge(e)) continue;
    const from = boxOf(e.from);
    const to = boxOf(e.to);
    if (!from || !to) continue;
    // Only an anchor that sits on a side can be fanned along it.
    const srcSide = sideOf(from, e.fromPoint);
    const tgtSide = sideOf(to, e.toPoint);
    const pts = [e.fromPoint, ...(e.waypoints ?? []), e.toPoint];
    // Source end: a fan-out trunk's siblings share one exit (#2885), the mirror
    // of the shared target entry below, so they move together as one slot.
    if (srcSide) {
      const srcKey = bendKey(pts, srcSide);
      if (e.outTrunkId !== undefined) {
        const slot = outTrunkSlot.get(e.outTrunkId);
        if (slot) slot.edges.push(e);
        else {
          const a: GutterAttach = { edges: [e], end: "source", sortKey: srcKey };
          outTrunkSlot.set(e.outTrunkId, a);
          push(from, srcSide, a);
        }
      } else {
        push(from, srcSide, { edges: [e], end: "source", sortKey: srcKey });
      }
    }
    if (!tgtSide) continue;
    const tgtKey = bendKey([...pts].reverse(), tgtSide);
    // Target end: a trunk's siblings share one entry (unique per `trunkId`), so merge them.
    if (e.trunkId) {
      const slot = trunkSlot.get(e.trunkId);
      if (slot) slot.edges.push(e);
      else {
        const a: GutterAttach = { edges: [e], end: "target", sortKey: tgtKey };
        trunkSlot.set(e.trunkId, a);
        push(to, tgtSide, a);
      }
    } else {
      push(to, tgtSide, { edges: [e], end: "target", sortKey: tgtKey });
    }
  }

  // What every edge currently occupies, so a fanned anchor is not moved onto
  // a column another edge already runs in (#2611). Kept up to date as moves
  // are applied, so two fans in a row cannot land on each other either.
  const bands = channelBandsOf(nodes);
  const occupancy = buildSegmentIndex(layoutEdges, bands);

  // Obstacle sets depend only on an edge's endpoints/frames, not on the fanned
  // anchor, so resolve each once and reuse across a node's attachments.
  const obstacleCache = new Map<LayoutEdge, ObstacleQuery>();
  const obstaclesOf = (e: LayoutEdge): ObstacleQuery => {
    let o = obstacleCache.get(e);
    if (!o) obstacleCache.set(e, (o = obstaclesFor(e, obstacleIndex)));
    return o;
  };

  for (const [node, rec] of bySide) {
    for (const side of ["left", "right", "top", "bottom"] as const) {
      const attaches = rec[side];
      if (attaches.length < 2) continue;
      // Left/right ports sit on a vertical border → distribute along height (vary
      // y, horizontal stub). Top/bottom ports sit on a horizontal border →
      // distribute along width (vary x, vertical stub).
      const varyY = side === "left" || side === "right";
      const fixed =
        side === "right"
          ? node.x + node.width
          : side === "left"
            ? node.x
            : side === "bottom"
              ? node.y + node.height
              : node.y;
      // Nest the fan by corridor far-end y (deterministic tie-break on edge id).
      attaches.sort((a, b) => a.sortKey - b.sortKey || cmpEdgeId(a.edges[0], b.edges[0]));
      const n = attaches.length;
      // An expanded frame is not a node and has no port frame; the resolver
      // only answers for the card it was given.
      const asNode = layoutNodes.get(node.id);
      const resolved = asNode === node ? ports?.(asNode) : undefined;
      const spans = attachableSpans(
        node,
        side,
        resolved?.frame ?? BBOX_PORT_FRAME,
        resolved?.keepOuts ?? [],
      );
      attaches.forEach((a, i) => {
        // Where this attachment sits in the fan, and the room it may shift
        // within without ever meeting its neighbours: up to two fifths of its
        // own slot to either side (#2611), so two adjacent attachments — a
        // whole slot apart — cannot settle on one anchor. The plain position
        // is tried first, so a side with nothing in its way fans as before.
        const restub = (along: number) => {
          const t = varyY ? node.y + node.height * along : node.x + node.width * along;
          const anchor: Point = varyY ? { x: fixed, y: t } : { x: t, y: fixed };
          // Restub every edge in the attachment, verify all clear, then apply
          // atomically (a trunk moves all its siblings' shared entry
          // together). A bend adjacent to the port that shares its coordinate
          // along the side (a perpendicular stub) takes the fanned one too, so
          // the stub stays orthogonal; a slanted first segment, or a straight
          // edge, just re-aims.
          return a.edges.map((e) => {
            const wps = [...(e.waypoints ?? [])];
            const port = a.end === "source" ? e.fromPoint : e.toPoint;
            const step = a.end === "source" ? 1 : -1;
            // Every bend the stub carries with it: the one next to the port
            // when it shares the port's coordinate along the side, and each
            // further bend that shares it too. A stub used to be a single
            // segment, so moving one bend kept the polyline orthogonal —
            // until a staircase ended in a run of bends on one x (#2611), and
            // moving only the last of them bent that run into a diagonal.
            // Whatever the shape, the invariant is the same: the whole
            // collinear run moves, and the segment beyond it (perpendicular
            // by construction) simply gets longer or shorter.
            for (
              let at = a.end === "source" ? 0 : wps.length - 1;
              at >= 0 && at < wps.length;
              at += step
            ) {
              const bend = wps[at];
              const offAxis = varyY ? bend.y - port.y : bend.x - port.x;
              if (Math.abs(offAxis) > 1e-6) break;
              wps[at] = varyY ? { x: bend.x, y: t } : { x: t, y: bend.y };
            }
            return a.end === "source"
              ? { e, fromPoint: anchor, toPoint: e.toPoint, waypoints: wps }
              : { e, fromPoint: e.fromPoint, toPoint: anchor, waypoints: wps };
          });
        };
        const siblings = new Set(a.edges);
        const before = new Map(
          a.edges.map((e) => [e, [e.fromPoint, ...(e.waypoints ?? []), e.toPoint]]),
        );
        const clearOfCards = (moved: ReturnType<typeof restub>) =>
          moved.every((m) =>
            obstaclesOf(m.e).polylineClear([m.fromPoint, ...m.waypoints, m.toPoint]),
          );
        // A stub must also not land *on* another edge's run: the routing
        // passes arbitrate the columns between themselves, and a fan that
        // ignored them would re-create, two passes later, exactly the
        // collinear overlap they avoided (#2611). Only what the re-stub moved
        // is judged — a segment that stayed put was arbitrated when its route
        // was chosen.
        const clearOfEdges = (moved: ReturnType<typeof restub>) =>
          moved.every(
            (m) =>
              !changedSegments(before.get(m.e)!, [m.fromPoint, ...m.waypoints, m.toPoint], bands)
                // Verticals only. Every horizontal run still sits on its
                // channel's midline at this point — `distributeChannelLanes`
                // spreads them afterwards — so judging them here would call
                // every candidate occupied and fan nothing.
                .filter((seg) => seg.axis === "v")
                .some((seg) => occupancy.occupied(seg, siblings)),
          );
        const slot = 1 / (n + 1);
        let moved: ReturnType<typeof restub> | null = null;
        for (const shift of [0, 0.2, -0.2, 0.4, -0.4]) {
          const candidate = restub(mapToSpans(spans, (i + 1 + shift) * slot));
          if (!clearOfCards(candidate)) continue;
          if (!clearOfEdges(candidate)) continue;
          moved = candidate;
          break;
        }
        // Nothing free anywhere in this attachment's share: take the plain
        // position if the cards allow it, exactly as this pass behaved before
        // it knew about the other edges. Two edges apart on a shared column
        // still read better than two stacked on one port.
        if (!moved) {
          const plain = restub(mapToSpans(spans, (i + 1) * slot));
          if (clearOfCards(plain)) moved = plain;
        }
        if (moved) {
          for (const m of moved) {
            const after = [m.fromPoint, ...m.waypoints, m.toPoint];
            occupancy.replace(m.e, before.get(m.e)!, after);
            m.e.fromPoint = m.fromPoint;
            m.e.toPoint = m.toPoint;
            m.e.waypoints = m.waypoints.length > 0 ? m.waypoints : m.e.waypoints;
          }
        }
      });
    }
  }
}

/**
 * Which edge of `node` a port sits on, or null when it sits on none (an
 * endpoint seated inside a shape's outline, say). Check left/right first so a
 * corner classifies as a side port, the way every gutter route anchors.
 */
function sideOf(node: EdgeBox, port: Point): NodeSide | null {
  const eps = 0.5;
  const withinY = port.y >= node.y - eps && port.y <= node.y + node.height + eps;
  const withinX = port.x >= node.x - eps && port.x <= node.x + node.width + eps;
  if (withinY && Math.abs(port.x - node.x) < eps) return "left";
  if (withinY && Math.abs(port.x - (node.x + node.width)) < eps) return "right";
  if (withinX && Math.abs(port.y - node.y) < eps) return "top";
  if (withinX && Math.abs(port.y - (node.y + node.height)) < eps) return "bottom";
  return null;
}

/**
 * Where a route heads after leaving a port on `side`: the coordinate along the
 * side of the first point that differs from the port along that axis — the
 * corridor's far end for a gutter route, the channel's far end for an interior
 * L, the other endpoint for a straight edge. Fans nest when ordered by it.
 * `pts` starts at the port.
 */
function bendKey(pts: readonly Point[], side: NodeSide): number {
  const varyY = side === "left" || side === "right";
  const port = pts[0];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (varyY ? Math.abs(p.y - port.y) > 1e-6 : Math.abs(p.x - port.x) > 1e-6) {
      return varyY ? p.y : p.x;
    }
  }
  const last = pts[pts.length - 1];
  return varyY ? last.y : last.x;
}
