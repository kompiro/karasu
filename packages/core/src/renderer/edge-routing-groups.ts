/**
 * Group-aware orthogonal routing for the system-view "Group by" mode
 * (Issue #1859, P2c slice A; ADR-1859). Runs *instead of*
 * `routeOrthogonalEdges` when the viewer has Group by: team active, so the
 * ungrouped pipeline stays byte-identical (AC-5).
 *
 * The two-level grouped layout (P2a) stacks each team as a boundary-framed row
 * band. A straight service→infra edge then pierces every intermediate team
 * frame and card between its endpoints (measured: 11 penetrations on the
 * canonical 2-team fixture). The default skip-layer router
 * (`edge-routing-channels.ts`) could not fix this when it saw only node cards;
 * both passes now take the same `ObstacleQuery`, which answers for cards and
 * frame pieces alike (#2790).
 *
 * This pass adds the group frames to the obstacle set and, for any edge whose
 * straight path crosses a non-endpoint node or frame, reroutes it orthogonally
 * through a **side gutter** — a vertical corridor outside every frame, which is
 * clear of all obstacles by construction:
 *
 *   sourcePort(side) → (gutterX, sourceY) → (gutterX, targetY) → targetPort(side)
 *
 * The candidate route is verified segment-by-segment against the obstacle set
 * on both gutters, and the side is **chosen by capacity** (#2610): each clear
 * candidate is priced by its length on the lane the side's occupancy predicts
 * for it, and the cheaper side wins, the right on a tie. The gutter used to be
 * a constant — right first, then left — so everything that could not take an
 * interior corridor piled up on the right (204 of 460 waypoints in the right
 * half of dify's `Knowledge` view, 58 beyond 85% of the width). When a plain
 * side stub is blocked on *both* gutters — the endpoint's row has a sibling
 * between it and the gutter (a flanked infra target, or an actor whose row
 * blocks the exit, #1954) — the edge falls back to a **mixed route**
 * (`planMixedRoute`): keep the side stub on whichever endpoint is clear and
 * detour only the blocked endpoint out through its adjacent inter-row channel
 * via a top/bottom port. This completes the
 * "inter-band channel" leg the P2c-A design specified but never shipped (the same
 * clear-band detour the ungrouped router uses, ADR-968). Only if nothing
 * is clear is the edge left straight — strictly monotonic, never worse (AC-1).
 *
 * An edge that runs *against* the top-to-bottom group flow (target band above
 * source band) is flagged `groupBackward` so the renderer can dash it (AC-4),
 * unless its colour already says that it closes a cycle.
 *
 * Ghost edges are skipped, like in the skip-layer router (own anchor logic).
 *
 * Determinism: every coordinate is derived from node/frame geometry; no random
 * or DOM input, so snapshots stay stable.
 */
import { CANVAS_PHASE, type RoutingPhase, isPeripheralEdge } from "./band-routing.js";
import { type ChannelLimits, NO_CHANNEL_LIMITS } from "./edge-routing-lanes.js";
import type { ContainerRect, LayoutEdge, LayoutNode } from "./layout-types.js";
import {
  type EdgeBox,
  GUTTER_GAP,
  type Gutter,
  TRUNK_LANE_GAP,
  cmpEdgeId,
  contentBounds,
  obstaclesFor,
  resolveGroupBoxes,
} from "./edge-routing-group-parts.js";
import {
  MAX_CORRIDOR_TRIES,
  corridorCandidates,
  tryCorridorRoute,
  tryStaircaseRoute,
} from "./edge-routing-corridors.js";
import type { ObstacleIndex, ObstacleQuery } from "./obstacle-index.js";
import type { Point } from "./edge-geometry.js";
import {
  applyPath,
  planMixedRoute,
  trySameRowChannelRoute,
} from "./edge-routing-channel-routes.js";
import { buildRowGrid, channelBandsOf, freeColumnLanes } from "./edge-routing-row-grid.js";
import { claimedSegmentsOf, createClaimRegister } from "./edge-routing-claims.js";
import { firstInOrder } from "./first-in-order.js";
import { framePieces } from "./frame-geometry.js";

export {
  GUTTER_GAP,
  TRUNK_LANE_GAP,
  cmpEdgeId,
  contentBounds,
} from "./edge-routing-group-parts.js";
export {
  aggregateGroupSourceTrunks,
  aggregateGroupTrunks,
  maxTrunkXOf,
} from "./edge-routing-trunks.js";
export { fanOutGutterPorts } from "./edge-routing-gutter-ports.js";

export function routeGroupedEdges(
  layoutNodes: Map<string, LayoutNode>,
  layoutEdges: LayoutEdge[],
  frames: ContainerRect[],
  /**
   * The canvas's obstacles, indexed once per routing chain (#2790). Required,
   * not optional: every pass has to test against the same set, and one that
   * built its own from a subset would be the TPL-1954 drift this parameter
   * exists to prevent.
   */
  obstacleIndex: ObstacleIndex,
  /**
   * In-place-expanded container frames keyed by container id (#1923). Lets an
   * edge whose endpoint is an expanded service anchor on the frame border and
   * route around the *other* frames — the same way a node endpoint enters its
   * own frame. Omitted for Group-by team (no frame endpoints there).
   */
  expandedFrames?: Map<string, ContainerRect>,
  /**
   * Whether an against-flow edge is flagged for dashing. "Backward" is defined
   * by the band stack, so it is meaningless without one — the shared chain
   * passes `false` on an ungrouped canvas (#2362).
   */
  markBackward = true,
  /**
   * The inner edges of the frame enclosing every card (#3132). A channel stub
   * stops at them instead of being measured against a card outside the frame.
   */
  limits: ChannelLimits = NO_CHANNEL_LIMITS,
  /**
   * Which edges this run may route, and which cards bound its rows (#3881).
   * In the band phase the canvas's edges only claim what they hold.
   */
  phase: RoutingPhase = CANVAS_PHASE,
): void {
  const nodes = [...layoutNodes.values()];
  if (nodes.length === 0) return;
  const boxOf = resolveGroupBoxes(layoutNodes, expandedFrames);

  // Content bounds → gutter x on each side, outside every frame and card.
  const { minLeft, maxRight } = contentBounds(nodes, frames, limits);
  const rightGutter: Gutter = { x: maxRight + GUTTER_GAP, side: "right" };
  const leftGutter: Gutter = { x: minLeft - GUTTER_GAP, side: "left" };
  // Corridors handed out so far on each side (#2610). The ones a candidate
  // overlaps are the lanes `distributeGutterLanes` will have to put it beyond,
  // which is what prices the side.
  const occupancy: Record<Gutter["side"], YRange[]> = { left: [], right: [] };
  // Vertical corridors *between* columns, tried before the outer gutters (#2365).
  //
  // Ungrouped canvases only. P2c's side gutter is penetration-safe *by
  // construction* — every lane x lies beyond the content, where no card or frame
  // exists — and `distributeGutterLanes` inherits that assumption when it widens
  // a corridor into a free lane. An interior corridor has neither property: it is
  // safe only because each route is verified, and it cannot be shifted sideways
  // without re-checking. Rather than weaken the grouped guarantee, interior
  // corridors are offered only where there are no frames, which is exactly where
  // the long detours were observed.
  // The band phase (#3881) passes the focus and band frames only to place its
  // gutters beyond them; they are not groups, so interior corridors stay open.
  const corridorsOpen = phase === CANVAS_PHASE ? frames.length === 0 : !frames.some((f) => f.group);
  const innerCorridors = corridorsOpen ? corridorCandidates(nodes) : [];
  // The cards standing in each candidate column, so a column that cannot
  // possibly clear is dismissed before a route is built for it. Every
  // corridor is a single vertical at one x running from one endpoint's band
  // to the other's, so a card in that column between the two endpoints is
  // crossed whatever the ends do — and on a crowded view that is most
  // candidates, each of which used to cost two stub decisions, a polyline and
  // an obstacle sweep before being rejected.
  const blockersAt = new Map<number, { top: number; bottom: number }[]>();
  for (const x of innerCorridors) {
    blockersAt.set(
      x,
      nodes
        .filter((n) => phase.rowCard(n) && x > n.x && x < n.x + n.width)
        .map((n) => ({ top: n.y, bottom: n.y + n.height })),
    );
  }
  // Corridors already taken, so two edges never lay collinear verticals on one
  // interior lane. `distributeGutterLanes` cannot fix this after the fact (it only
  // relocates corridors outside the content), so the collision is avoided here at
  // routing time — the interior equivalent of lane separation (TPL-1954).
  const claimed = createClaimRegister();
  // The inter-row channels a claimed vertical may later be dragged across
  // (#2611); see `verticalClaim`.
  const bands = channelBandsOf(nodes, phase.rowCard);
  // Row geometry and its lanes, cut once for the whole canvas (#2611).
  const grid = buildRowGrid(nodes, phase.rowCard);

  // What is already on the canvas occupies its columns too (#2611). The first
  // candidate in the chain (the interior channel-L, ADR-968) has routed some
  // edges before this pass runs, and an edge whose straight line is clear
  // keeps the ports `distributePorts` gave it. Neither goes through the
  // arbitration below, so unless their segments are claimed up front, an
  // interior corridor can be laid straight on top of one — which is what the
  // measurements showed. Claiming them keys the arbitration on the resource
  // rather than on which pass produced the route (TPL-1954).
  for (const edge of layoutEdges) {
    if (isPeripheralEdge(edge)) continue;
    // In the band phase (#3881) a held straight route claims its line too.
    const held = phase !== CANVAS_PHASE && !phase.routes(edge);
    if (!edge.waypoints?.length && !held) continue;
    const [from, to] = [boxOf(edge.from), boxOf(edge.to)];
    if (!from || !to) continue;
    const path = [edge.fromPoint, ...(edge.waypoints ?? []), edge.toPoint];
    claimed.add(claimedSegmentsOf(path, from, to, bands));
  }

  // Canonical order (#2610): by the endpoints' geometry, then by id. Corridors
  // and gutter lanes are handed out greedily, so the order decides who gets
  // what; keyed on geometry it does not depend on where in the file an edge
  // was declared.
  // A band edge (#2823) routes after every edge of the canvas itself, so it
  // takes only what they leave and never pushes one of them to a gutter.
  const bandLast = (e: LayoutEdge) => (e.band === true ? 1 : 0);
  const ordered = [...layoutEdges].sort(
    (a, b) => bandLast(a) - bandLast(b) || cmpEdgeGeometry(a, b, boxOf),
  );

  for (const edge of ordered) {
    if (!phase.routes(edge)) continue;
    if (edge.waypoints && edge.waypoints.length > 0) continue;

    const from = boxOf(edge.from);
    const to = boxOf(edge.to);
    if (!from || !to) continue;

    // Against-flow (target band above source) → dash it. Independent of whether
    // the edge needs rerouting; a clear backward edge is still dashed.
    if (markBackward && !edge.cyclic && to.y + to.height <= from.y) edge.groupBackward = true;

    const obstacles = obstaclesFor(edge, obstacleIndex);

    // Leave clear edges (adjacent, intra-band) exactly as the shared pipeline
    // placed them — keeps simple edges simple and snapshots minimal. Their
    // segment is claimed all the same: a straight drop from a card's bottom
    // port is a column like any other, and a corridor laid on it would draw
    // one line where the diagram means two.
    if (!obstacles.segmentCrosses(edge.fromPoint, edge.toPoint)) {
      claimed.add(claimedSegmentsOf([edge.fromPoint, edge.toPoint], from, to, bands));
      continue;
    }

    // Nearest clear corridor first: a vertical gap *between* columns beats
    // running out to the canvas edge, which is what made a detour stretch the
    // whole width of the diagram (#2365). Corridors are ordered by distance from
    // the midpoint between the endpoints, so the shortest usable one wins; when
    // none is clear the outer gutters below still catch the edge, so this only
    // ever shortens a route it would otherwise have taken.
    //
    // Two candidates equidistant from the midpoint sit on opposite sides of it,
    // and the tie used to fall to whichever node was visited first — so an edge
    // could leave its source *away* from its target and swing back across it,
    // crossing its own siblings for no gain (#2611). The target's column
    // settles it: of two equally near corridors, the one nearer the target is
    // the one the route was heading for anyway. `x` last, so the order never
    // depends on map iteration. `firstInOrder` picks the nearest few without
    // sorting all of them, and returns exactly what sort-then-slice would
    // (#2944).
    const mid = midX(from, to);
    const toCentre = to.x + to.width / 2;
    // The stretch every candidate has to cross: between the facing edges of
    // the two cards. Empty when they overlap vertically, and then nothing is
    // dismissed early.
    const innerTop = Math.min(from.y + from.height, to.y + to.height);
    const innerBottom = Math.max(from.y, to.y);
    const nearerCorridor = (a: number, b: number) =>
      Math.abs(a - mid) - Math.abs(b - mid) ||
      Math.abs(a - toCentre) - Math.abs(b - toCentre) ||
      a - b;
    const corridorMayClear = (x: number) =>
      !blockersAt.get(x)?.some((b) => b.top < innerBottom - 1e-6 && b.bottom > innerTop + 1e-6);
    const routedInner = firstInOrder(innerCorridors, MAX_CORRIDOR_TRIES, nearerCorridor)
      // Filtered after the cap, not before it: the cap counts candidates
      // tried, and dismissing the hopeless ones earlier would let further
      // ones in and change which corridor an edge takes.
      .filter(corridorMayClear)
      .some((x) => tryCorridorRoute(edge, from, to, x, obstacles, nodes, limits, claimed, bands));
    if (routedInner) continue;
    // Endpoints in one row (the stretch between their facing edges is empty)
    // have no channel between them for the candidates below to use; the
    // channel beside the row takes them round the card in between (#3026).
    // Ungrouped only, like the interior candidates above: the channel is
    // measured from the cards alone, so on a grouped canvas it can fall in a
    // frame's header or outside the frame both endpoints sit in.
    if (
      frames.length === 0 &&
      innerBottom < innerTop &&
      trySameRowChannelRoute(edge, from, to, obstacles, nodes, limits, claimed, bands, () =>
        settledRoutes(layoutEdges, edge, obstacleIndex),
      )
    )
      continue;
    // A **staircase**: through one gap of every row between the endpoints,
    // shifting x in the inter-row channels in between (#2611). This is the
    // route shape a Sugiyama dummy chain produces, reached without dummy
    // nodes — the reason the chain is not worth its cost here is recorded in
    // the ADR: karasu's in-layer order is fixed by kind tier and declaration,
    // so dummies would take no part in ordering, and only their *space*
    // matters. A long edge whose own row's gaps are all blocked still falls
    // through to the gutters below (never worse, ADR-968).
    if (frames.length === 0 && tryStaircaseRoute(edge, from, to, obstacles, grid, claimed, bands))
      continue;

    // A plain side route (the 2-waypoint route) on whichever gutter is
    // cheaper; only when neither gutter clears one, a **mixed route**: keep
    // the side stub on whichever endpoint is clear and detour only the blocked
    // endpoint through its adjacent inter-row channel (a top/bottom port). If
    // nothing is clear the edge stays straight (never worse).
    const pick =
      cheapestSide(
        [rightGutter, leftGutter].map((g) => ({
          gutter: g,
          path: planGutterRoute(from, to, g, obstacles),
        })),
        occupancy,
      ) ??
      cheapestSide(
        [rightGutter, leftGutter].map((g) => ({
          gutter: g,
          path: planMixedRoute(from, to, g, obstacles, nodes, limits, claimed, bands),
        })),
        occupancy,
      );
    if (!pick) {
      // Last resort before leaving the edge straight (#3133): every lane of
      // every column no card stands in between the endpoints. The corridors
      // above are the few nearest the midpoint, which is enough while a gutter
      // route catches the rest; here none does. The case is an end in a side
      // column (ADR-1728): a stack of cards with no channel through it, so
      // every stub out to a gutter is blocked, while the gap between it and
      // the grid is a free column — far from the midpoint, and offered above
      // only as the lanes beside its cards. The column's cards sit on their
      // own vertical steps, so an end's channel is measured only from the
      // cards under its run (see `mixedEnd`). Only an edge that would
      // otherwise cross a card reaches this, so no route already taken moves.
      //
      // The same-row pair's counterpart (#3309): its route round the row was
      // refused above only because every stub seat near a card's centre was
      // already claimed by the routes dropping into the same channel, though
      // the path itself was clear. Asked again with the stubs free to take any
      // lane pitch across their cards. Where a card side carries other ports
      // too, `fanOutGutterPorts` spreads them afterwards; on a side with only
      // this port the seat stays, short of `seatPortsOnOutline`'s nudge onto
      // the outline. On a grouped canvas, only for two cards outside every frame (#4539).
      if (innerBottom < innerTop && !isFramed(from, frames) && !isFramed(to, frames)) {
        trySameRowChannelRoute(
          edge,
          from,
          to,
          obstacles,
          nodes,
          limits,
          claimed,
          bands,
          () => settledRoutes(layoutEdges, edge, obstacleIndex),
          "whole-side",
        );
      } else if (frames.length === 0 && innerTop < innerBottom) {
        freeColumnLanes(nodes, innerTop, innerBottom, phase.rowCard)
          .sort(nearerCorridor)
          .some((x) =>
            tryCorridorRoute(
              edge,
              from,
              to,
              x,
              obstacles,
              nodes,
              limits,
              claimed,
              bands,
              "under-run",
            ),
          );
      }
      continue;
    }
    applyPath(edge, pick.path);
    // A gutter route occupies columns too — its lane out beyond the content,
    // and, for a mixed route, the stub that drops from a card into the
    // channel. `distributeGutterLanes` separates the lanes afterwards, but
    // nothing separates the stubs, so they are claimed here and the interior
    // candidates of later edges see them (#2611).
    claimed.add(claimedSegmentsOf(pick.path, from, to, bands));
    if (pick.corridor) occupancy[pick.gutter.side].push(pick.corridor);
  }
}

/**
 * Whether a frame of the canvas holds the card. A channel is measured from the cards
 * alone, so beside a row in a frame it can fall in the header, or outside the frame.
 */
const isFramed = (card: EdgeBox, frames: readonly ContainerRect[]) =>
  frames
    .flatMap(framePieces)
    .some(
      (f) =>
        card.x < f.x + f.width &&
        card.x + card.width > f.x &&
        card.y < f.y + f.height &&
        card.y + card.height > f.y,
    );

/** A vertical extent, as the lane passes see a corridor. */
interface YRange {
  lo: number;
  hi: number;
}

/**
 * Pick the cheaper of two gutter candidates (#2610). A candidate's price is
 * the length of its route once the corridor sits on the lane its side's
 * occupancy predicts — every corridor already there that overlaps it in y
 * pushes it one `TRUNK_LANE_GAP` further out, and both stubs grow with it.
 * A mixed route whose ends share a channel never reaches the gutter (#3134):
 * it has no corridor, is priced on its length alone, and its `corridor` is
 * null, so the caller occupies no lane for it. The right gutter wins a tie,
 * which is the order this pass had before capacity entered into it, so a
 * canvas with room on both sides routes as it did. Null when neither
 * candidate is clear.
 */
function cheapestSide(
  candidates: { gutter: Gutter; path: Point[] | null }[],
  occupancy: Record<Gutter["side"], YRange[]>,
): { gutter: Gutter; path: Point[]; corridor: YRange | null } | null {
  let best: { gutter: Gutter; path: Point[]; corridor: YRange | null; cost: number } | null = null;
  for (const { gutter, path } of candidates) {
    if (!path) continue;
    const corridor = corridorOfPath(path);
    const lanes = corridor
      ? occupancy[gutter.side].filter(
          (r) => Math.min(r.hi, corridor.hi) - Math.max(r.lo, corridor.lo) > 1e-6,
        ).length
      : 0;
    const cost = pathLength(path) + 2 * lanes * TRUNK_LANE_GAP;
    if (best === null || cost < best.cost - 1e-9) best = { gutter, path, corridor, cost };
  }
  return best;
}

/**
 * The vertical corridor of a planned route: its interior pair sharing an x. A
 * zero-height pair (endpoints at one mid-height) is still the corridor — the
 * lane passes treat it as a point, and the route is as clear as any other.
 * Null for a route joined inside one channel (#3134, `joinInChannel`), whose
 * interior points share a y, or which has a single bend.
 */
function corridorOfPath(path: Point[]): YRange | null {
  for (let i = 1; i < path.length - 2; i++) {
    if (path[i].x === path[i + 1].x) {
      return { lo: Math.min(path[i].y, path[i + 1].y), hi: Math.max(path[i].y, path[i + 1].y) };
    }
  }
  return null;
}

/** Manhattan length of an orthogonal polyline. */
function pathLength(path: Point[]): number {
  let length = 0;
  for (let i = 0; i < path.length - 1; i++) {
    length += Math.abs(path[i + 1].x - path[i].x) + Math.abs(path[i + 1].y - path[i].y);
  }
  return length;
}

/**
 * Order edges by where they are, not by where they were written (#2610):
 * top-most endpoint first, then the other endpoint, then x, then ids. Edges
 * whose boxes are missing sort last and are skipped by the caller anyway.
 */
function cmpEdgeGeometry(
  a: LayoutEdge,
  b: LayoutEdge,
  boxOf: (id: string) => EdgeBox | undefined,
): number {
  const key = (e: LayoutEdge): number[] => {
    const from = boxOf(e.from);
    const to = boxOf(e.to);
    if (!from || !to) return [Infinity];
    return [
      Math.min(from.y, to.y),
      Math.max(from.y, to.y),
      Math.min(from.x, to.x),
      Math.max(from.x, to.x),
    ];
  };
  const ka = key(a);
  const kb = key(b);
  for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
    const d = (ka[i] ?? 0) - (kb[i] ?? 0);
    if (d !== 0 && !Number.isNaN(d)) return d;
  }
  const byId = cmpEdgeId(a, b);
  if (byId !== 0) return byId;
  // Parallel edges between one pair of boxes share every key above and the
  // ids; their kind (sync before async) settles the order.
  const kindA = a.kind ?? "";
  const kindB = b.kind ?? "";
  return kindA < kindB ? -1 : kindA > kindB ? 1 : 0;
}

/**
 * The routes of every edge but `self` that the routing pass will not move
 * again: those already given waypoints, and straight ones that are clear and
 * so are left as they are. A straight edge that still crosses a card is
 * waiting for its own route, and pricing a candidate against the chord it is
 * about to leave would pick a side on geometry that is not going to be drawn.
 */
function settledRoutes(
  edges: readonly LayoutEdge[],
  self: LayoutEdge,
  obstacleIndex: ObstacleIndex,
): Point[][] {
  const out: Point[][] = [];
  for (const e of edges) {
    if (e === self || isPeripheralEdge(e)) continue;
    if (e.waypoints && e.waypoints.length > 0) {
      out.push([e.fromPoint, ...e.waypoints, e.toPoint]);
    } else if (!obstaclesFor(e, obstacleIndex).segmentCrosses(e.fromPoint, e.toPoint)) {
      out.push([e.fromPoint, e.toPoint]);
    }
  }
  return out;
}

/** Midpoint between two boxes' centres on the x axis — the yardstick for "nearest corridor". */
function midX(from: EdgeBox, to: EdgeBox): number {
  return (from.x + from.width / 2 + to.x + to.width / 2) / 2;
}

/**
 * Plan a side-gutter route. Attaches source/target ports to the gutter side
 * of each node, runs horizontally out to the gutter, vertically along it, then
 * horizontally into the target. Returns the polyline only if all three
 * segments are obstacle-free.
 */
function planGutterRoute(
  from: EdgeBox,
  to: EdgeBox,
  gutter: Gutter,
  obstacles: ObstacleQuery,
): Point[] | null {
  const sourcePort: Point = {
    x: gutter.side === "right" ? from.x + from.width : from.x,
    y: from.y + from.height / 2,
  };
  const targetPort: Point = {
    x: gutter.side === "right" ? to.x + to.width : to.x,
    y: to.y + to.height / 2,
  };
  const w0: Point = { x: gutter.x, y: sourcePort.y };
  const w1: Point = { x: gutter.x, y: targetPort.y };
  const path = [sourcePort, w0, w1, targetPort];
  return obstacles.polylineClear(path) ? path : null;
}
