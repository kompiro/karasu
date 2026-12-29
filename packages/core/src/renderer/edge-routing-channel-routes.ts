/**
 * Routes of the group router that run in a channel between two rows of cards:
 * the mixed route and the same-row route, with the stubs that reach the channel.
 * Split out of `edge-routing-groups.ts` (#3928).
 */
import type { ChannelLimits } from "./edge-routing-lanes.js";
import {
  type ClaimRegister,
  type ClaimedSegment,
  claimedSegmentsOf,
  createClaimRegister,
  verticalClaim,
} from "./edge-routing-claims.js";
import {
  type EdgeBox,
  GUTTER_GAP,
  type Gutter,
  TRUNK_LANE_GAP,
} from "./edge-routing-group-parts.js";
import type { LayoutEdge, LayoutNode } from "./layout-types.js";
import type { ObstacleQuery } from "./obstacle-index.js";
import { type Point, countPolylineCrossings } from "./edge-geometry.js";

/** Write a planned route onto the edge: ports at the ends, bends in between. */
export function applyPath(edge: LayoutEdge, path: Point[]): void {
  edge.fromPoint = path[0];
  edge.toPoint = path[path.length - 1];
  edge.waypoints = path.slice(1, -1);
}

/**
 * Mid-height side stub blocked on both gutters means the endpoint's row has a
 * sibling between it and the gutter. The empty band *adjacent* to an endpoint's
 * row (an inter-row channel, clear across the full layout width by construction)
 * lets that endpoint out via a **top/bottom port** instead — the same
 * inter-band channel the ungrouped router uses (ADR-968). These return
 * the clear-band y just below / above a box, from the nearest node in the next
 * row; with no neighbour they fall back to a `GUTTER_GAP` offset. Given a
 * `span`, only the cards reaching into it count (#3133): the run along the
 * channel crosses nothing outside it, and a side column's cards, spaced on
 * their own steps, would otherwise put the channel inside the box's own row.
 * Within the span the row is also measured whole, so a taller card beside the
 * box pushes the channel past its own edge; without a span the side column
 * would stretch the row over the next one, as ADR-3026 found.
 *
 * The enclosing frame's limit bounds the channel too, whichever of it and the
 * nearest card is nearer (#3132): a ghost card placed outside a drill-down
 * frame is not the edge of a channel inside it.
 */
function channelBelow(
  box: EdgeBox,
  nodes: LayoutNode[],
  limits: ChannelLimits,
  span?: XSpan,
): number {
  const inSpan = nodes.filter((n) => n.id !== box.id && !outsideSpan(n, span));
  let rowBottom = box.y + box.height;
  if (span) {
    for (let grew = true; grew;) {
      grew = false;
      for (const n of inSpan) {
        if (n.y < rowBottom - 1e-6 && n.y + n.height > rowBottom + 1e-6) {
          rowBottom = n.y + n.height;
          grew = true;
        }
      }
    }
  }
  let nearestTop = limits.floor >= rowBottom - 1e-6 ? limits.floor : Infinity;
  for (const n of inSpan) {
    if (n.y >= rowBottom - 1e-6) nearestTop = Math.min(nearestTop, n.y);
  }
  return nearestTop === Infinity ? rowBottom + GUTTER_GAP : (rowBottom + nearestTop) / 2;
}
function channelAbove(
  box: EdgeBox,
  nodes: LayoutNode[],
  limits: ChannelLimits,
  span?: XSpan,
): number {
  const inSpan = nodes.filter((n) => n.id !== box.id && !outsideSpan(n, span));
  let rowTop = box.y;
  if (span) {
    for (let grew = true; grew;) {
      grew = false;
      for (const n of inSpan) {
        if (n.y + n.height > rowTop + 1e-6 && n.y < rowTop - 1e-6) {
          rowTop = n.y;
          grew = true;
        }
      }
    }
  }
  let nearestBottom = limits.ceiling <= rowTop + 1e-6 ? limits.ceiling : -Infinity;
  for (const n of inSpan) {
    const b = n.y + n.height;
    if (b <= rowTop + 1e-6) nearestBottom = Math.max(nearestBottom, b);
  }
  return nearestBottom === -Infinity ? rowTop - GUTTER_GAP : (nearestBottom + rowTop) / 2;
}

interface XSpan {
  left: number;
  right: number;
}

/** The cards an end's channel is measured from; see {@link mixedEnd}. */
export type ChannelBasis = "all" | "under-run";

function outsideSpan(n: LayoutNode, span: XSpan | undefined): boolean {
  return span !== undefined && (n.x >= span.right || n.x + n.width <= span.left);
}

/**
 * One end of a mixed route: either a **side** stub (mid-height port straight out
 * to the gutter) when that stub is clear, or a **channel** stub (top/bottom port
 * → adjacent inter-row channel → gutter) when the side stub is blocked. `port`
 * is the edge anchor, `elbows` are the extra bend(s) between the port and the
 * gutter corridor (empty for a side end), and `cy` is the y at which this end
 * meets the vertical gutter corridor. When both ends are channel stubs in one
 * channel there is no corridor, and they meet each other there instead
 * (`joinEnds`, #3134).
 */
export interface MixedEnd {
  port: Point;
  elbows: Point[];
  cy: number;
}

/**
 * Decide one endpoint's stub. `forward` is whether the target sits below the
 * source (so the source exits downward / the target enters from above).
 * `isSource` picks the exit vs entry channel band.
 */
export function mixedEnd(
  box: EdgeBox,
  gutter: Gutter,
  obstacles: ObstacleQuery,
  nodes: LayoutNode[],
  limits: ChannelLimits,
  forward: boolean,
  isSource: boolean,
  claimed: ClaimRegister = createClaimRegister(),
  bands: readonly { top: number; bottom: number }[] = [],
  /**
   * Which cards bound the channel: all of them, or only those under the run
   * from the card to the gutter (#3133). Only the last-resort corridor asks
   * for the latter, so the routes every other candidate takes stay as they are.
   */
  channel: ChannelBasis = "all",
): MixedEnd {
  const sideX = gutter.side === "right" ? box.x + box.width : box.x;
  const midY = box.y + box.height / 2;
  const sideClear = !obstacles.segmentCrosses({ x: sideX, y: midY }, { x: gutter.x, y: midY });
  if (sideClear) return { port: { x: sideX, y: midY }, elbows: [], cy: midY };
  // Blocked → detour this end through the adjacent inter-row channel.
  const outward = isSource ? forward : !forward; // does this end leave/enter downward?
  const span =
    channel === "under-run"
      ? {
          left: Math.min(box.x, gutter.x),
          right: Math.max(box.x + box.width, gutter.x),
        }
      : undefined;
  const channelY = outward
    ? channelBelow(box, nodes, limits, span)
    : channelAbove(box, nodes, limits, span);
  return channelStub(box, outward, channelY, claimed, bands);
}

/**
 * How far along a card's side a channel stub may step to find an x no other
 * route has claimed: the two lane pitches either side of the centre, or every
 * pitch across the card. Only the same-row route's last resort asks for the
 * latter (#3309), so the stubs every other route takes stay where they were.
 */
type StubSeats = "near-centre" | "whole-side";

/**
 * A top/bottom port on `box` and the vertical stub from it into the channel at
 * `channelY`. Shared by the mixed and corridor ends and by the same-row route
 * (#3026), so every route that leaves a card through a channel picks its stub
 * the same way (TPL-219).
 */
function channelStub(
  box: EdgeBox,
  downward: boolean,
  channelY: number,
  claimed: ClaimRegister,
  bands: readonly { top: number; bottom: number }[],
  seats: StubSeats = "near-centre",
): MixedEnd {
  const portY = downward ? box.y + box.height : box.y;
  // The stub drops from the card's centre unless a corridor already claimed
  // that x over the same band; then it steps sideways by whole lane pitches,
  // staying on the card so the port remains attachable (#2611). Without this,
  // a channel stub and an interior corridor that share a gap draw one line.
  // With `whole-side` the steps go on across the card (#3309). When this is
  // the only port on the card's side, `fanOutGutterPorts` leaves the seat
  // alone (it respreads a side only when it carries two or more); only
  // `seatPortsOnOutline` may still nudge it onto the outline.
  const centre = box.x + box.width / 2;
  const lo = Math.min(portY, channelY);
  const hi = Math.max(portY, channelY);
  const steps = seats === "whole-side" ? Math.ceil(box.width / 2 / TRUNK_LANE_GAP) : 3;
  const seatsInOrder = [centre];
  for (let k = 1; k < steps; k++) {
    seatsInOrder.push(centre - k * TRUNK_LANE_GAP, centre + k * TRUNK_LANE_GAP);
  }
  const free = seatsInOrder.find(
    (x) =>
      x > box.x && x < box.x + box.width && !claimed.conflicts(verticalClaim(x, lo, hi, bands)),
  );
  const cx = free ?? centre;
  return { port: { x: cx, y: portY }, elbows: [{ x: cx, y: channelY }], cy: channelY };
}

/**
 * Route an edge whose endpoints overlap vertically, i.e. sit in one row
 * (#3026), out of one card's top (or bottom), along the inter-row channel
 * above (or below) the row, and into the other card's top (or bottom).
 *
 * Every other candidate needs a channel *between* the two ends, so a same-row
 * pair with a card standing between them had no route at all and was left as
 * a straight chord through that card. The channel next to the row is the
 * shortest way around it: a U whose run the lane pass spreads like any other
 * channel run (TPL-1954).
 *
 * Of the two sides, the one whose route crosses fewer of the settled routes
 * wins (see `settledRoutes` in `edge-routing-groups.ts`). A run along a
 * channel crosses every edge that drops through it, so the busier channel costs crossings the chord used
 * to hide under the card. Measured on four reverse-engineered models, no fixed side
 * was the cheaper one on all of them, and this choice added the fewest
 * crossings over the four (131, against 151 to 361 for a fixed side). A tie
 * goes clockwise (rightward above, leftward below), so a pair drawn both ways
 * between two quiet cards forms one loop instead of nesting. Applied only when
 * the whole polyline is clear (AC-1).
 *
 * `seats` is how far each stub may step from its card's centre (see
 * {@link StubSeats}). The chain asks with `near-centre` first; only an edge no
 * other candidate routed is asked again with `whole-side`, as its last resort
 * (#3309).
 */
export function trySameRowChannelRoute(
  edge: LayoutEdge,
  from: EdgeBox,
  to: EdgeBox,
  obstacles: ObstacleQuery,
  nodes: LayoutNode[],
  limits: ChannelLimits,
  claimed: ClaimRegister,
  bands: readonly { top: number; bottom: number }[],
  /** The routes of the other edges that will not move again; asked only when both sides clear. */
  settled: () => Point[][],
  seats: StubSeats = "near-centre",
): boolean {
  // One channel y for both ends, measured from the cards the route passes
  // over: the pair and every card standing between them. Cards of a row share
  // their top but not their height, and a taller card between the pair
  // reaches further down than either end. A card outside that x range is not
  // in the way, and a side column (ADR-1728) is spaced on its own steps, not
  // on the rows, so taking its cards in would stretch the row over the next
  // one and put the channel below that. Repeated until nothing more joins, so
  // the result does not depend on the order the cards are visited in.
  const left = Math.min(from.x + from.width / 2, to.x + to.width / 2);
  const right = Math.max(from.x + from.width / 2, to.x + to.width / 2);
  let top = Math.min(from.y, to.y);
  let bottom = Math.max(from.y + from.height, to.y + to.height);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of nodes) {
      if (n.x >= right || n.x + n.width <= left) continue;
      if (n.y >= bottom - 1e-6 || n.y + n.height <= top + 1e-6) continue;
      if (n.y < top || n.y + n.height > bottom) {
        top = Math.min(top, n.y);
        bottom = Math.max(bottom, n.y + n.height);
        grew = true;
      }
    }
  }
  const row: EdgeBox = { id: "", x: 0, y: top, width: 0, height: bottom - top };
  const leftward = to.x + to.width / 2 < from.x + from.width / 2;
  const clear: { path: Point[]; segments: ClaimedSegment[] }[] = [];
  for (const downward of [leftward, !leftward]) {
    const cy = downward ? channelBelow(row, nodes, limits) : channelAbove(row, nodes, limits);
    const src = channelStub(from, downward, cy, claimed, bands, seats);
    const tgt = channelStub(to, downward, cy, claimed, bands, seats);
    const path = joinInChannel(src, tgt, cy);
    const segments = claimedSegmentsOf(path, from, to, bands);
    if (segments.some((v) => claimed.conflicts(v))) continue;
    if (!obstacles.polylineClear(path)) continue;
    clear.push({ path, segments });
  }
  if (clear.length === 0) return false;
  let pick = clear[0];
  if (clear.length === 2) {
    const routes = settled();
    if (countPolylineCrossings(clear[1].path, routes) < countPolylineCrossings(pick.path, routes)) {
      pick = clear[1];
    }
  }
  applyPath(edge, pick.path);
  claimed.add(pick.segments);
  return true;
}

/**
 * Plan a **mixed route**: a plain side stub on each clear endpoint, a
 * top/bottom channel stub on each blocked one, joined by one vertical gutter
 * corridor. Reduces to the 2-waypoint side route when both ends are clear (that
 * case is already taken by `planGutterRoute`, so this only fires when at least
 * one side stub is blocked). Verified whole against the obstacle set; returns
 * the polyline only if fully clear, so the caller never applies a worse route
 * (AC-1).
 */
export function planMixedRoute(
  from: EdgeBox,
  to: EdgeBox,
  gutter: Gutter,
  obstacles: ObstacleQuery,
  nodes: LayoutNode[],
  limits: ChannelLimits,
  claimed: ClaimRegister = createClaimRegister(),
  bands: readonly { top: number; bottom: number }[] = [],
): Point[] | null {
  const forward = to.y >= from.y + from.height;
  const backward = from.y >= to.y + to.height;
  // Endpoints that overlap vertically have no clear inter-row channel between
  // them; leave such an edge straight (it rarely penetrates in a band layout).
  if (!forward && !backward) return null;

  const src = mixedEnd(from, gutter, obstacles, nodes, limits, forward, true, claimed, bands);
  const tgt = mixedEnd(to, gutter, obstacles, nodes, limits, forward, false, claimed, bands);
  const path = joinEnds(src, gutter.x, tgt, bands);
  return obstacles.polylineClear(path) ? path : null;
}

/**
 * The polyline from one end, along the vertical at `x`, to the other end.
 * Shared by the mixed and corridor routes, so both join their ends the same
 * way (TPL-219).
 *
 * When both ends enter through a channel stub into the *same* channel (two
 * cards in adjacent rows), the vertical between them has no length. It is
 * left out and the ends are joined in the channel instead (#3134). Kept, it
 * folded the channel run in two at `x`: the claim check skips a zero-length
 * segment, so the pair drawn the other way took the same `x`, and the lane
 * pass then put each half of each run on its own lane, giving both verticals
 * a length on one line.
 */
export function joinEnds(
  src: MixedEnd,
  x: number,
  tgt: MixedEnd,
  bands: readonly { top: number; bottom: number }[],
): Point[] {
  const y = sharedChannelY(src, tgt, bands);
  if (y !== undefined) return joinInChannel(src, tgt, y);
  return [src.port, ...src.elbows, { x, y: src.cy }, { x, y: tgt.cy }, ...tgt.elbows, tgt.port];
}

/**
 * The y both ends can meet at when they drop into one channel, or undefined
 * when they do not. Two channel stubs are in one channel when their `cy`
 * agree, or when both lie in one inter-row band: `channelBelow` measures from
 * the upper card's own bottom and `channelAbove` from the tallest card above,
 * so a card shorter than its row-mates puts its end higher in the same band.
 * Such a pair meets on the band's midline.
 */
function sharedChannelY(
  src: MixedEnd,
  tgt: MixedEnd,
  bands: readonly { top: number; bottom: number }[],
): number | undefined {
  if (src.elbows.length === 0 || tgt.elbows.length === 0) return undefined;
  if (Math.abs(src.cy - tgt.cy) < 1e-6) return src.cy;
  const band = bands.find((b) => [src.cy, tgt.cy].every((cy) => cy > b.top && cy < b.bottom));
  return band ? (band.top + band.bottom) / 2 : undefined;
}

/**
 * Two channel stubs joined by one run along the channel at `y`: down (or up)
 * from each port to `y`, and across. A channel stub has a single elbow, which
 * only its x is taken from. When the two stubs drop at one x the route is a
 * straight drop through `y`, kept as one bend so the edge still reads as
 * routed and no segment of it has zero length (TPL-3134). Shared with the
 * same-row route (#3026).
 */
function joinInChannel(src: MixedEnd, tgt: MixedEnd, y: number): Point[] {
  const a = { x: src.elbows[src.elbows.length - 1].x, y };
  const b = { x: tgt.elbows[0].x, y };
  return Math.abs(a.x - b.x) < 1e-6 ? [src.port, a, tgt.port] : [src.port, a, b, tgt.port];
}
