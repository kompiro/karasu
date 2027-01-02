/**
 * Routes of the group router that pass between the cards instead of around them:
 * one corridor for the whole way, or a staircase of lanes row by row. Split out
 * of `edge-routing-groups.ts` (#3928).
 */
import {
  type ChannelBasis,
  type MixedEnd,
  joinEnds,
  mixedEnd,
} from "./edge-routing-channel-routes.js";
import type { ChannelLimits } from "./edge-routing-lanes.js";
import { type ClaimRegister, claimedSegmentsOf, verticalClaim } from "./edge-routing-claims.js";
import { type EdgeBox, GUTTER_GAP, type Gutter } from "./edge-routing-group-parts.js";
import type { LayoutEdge, LayoutNode } from "./layout-types.js";
import type { ObstacleQuery } from "./obstacle-index.js";
import type { Point } from "./edge-geometry.js";
import { type RowGrid, nearestFreeLane } from "./edge-routing-row-grid.js";

/**
 * Candidate x positions for a vertical corridor that runs *between* columns of
 * content rather than around the whole diagram (#2365).
 *
 * One candidate is offered just outside each card's left and right border. Rows
 * are centred independently and vary in width, so the union of all card x-ranges
 * usually spans the entire canvas — deriving candidates from gaps in that union
 * finds nothing on a real diagram. Offering a lane beside every card and letting
 * the existing whole-polyline verification reject the blocked ones finds the
 * lanes that actually exist over the rows an edge crosses.
 *
 * Candidates are only *proposals*: `tryCorridorRoute` still verifies the whole
 * route against the obstacle set, so a lane that is clear beside one row but
 * blocked two rows down simply fails and the edge falls through to the outer
 * gutters. On a grouped canvas the frames span the band width, so most of these
 * are blocked and the grouped view keeps its gutter routes unchanged.
 */
export function corridorCandidates(nodes: LayoutNode[]): number[] {
  // Beside every card (as before) and at the midpoint of every gap between two
  // neighbouring cards of a row (#2611). A gap wide enough for a corridor is a
  // lane whether or not a card border happens to sit at its edge; before this,
  // a gap was only reachable through the ±half offsets of the cards flanking
  // it, which land off-centre and lose to the card-border candidates in the
  // nearest-first order. Two routes in one gap are kept apart by claiming every
  // segment of a route, not by thinning the candidates.
  const half = GUTTER_GAP / 2;
  const xs = new Set<number>();
  const rows = new Map<number, LayoutNode[]>();
  for (const n of nodes) {
    xs.add(n.x - half);
    xs.add(n.x + n.width + half);
    const key = Math.round(n.y * 2) / 2;
    const row = rows.get(key);
    if (row) row.push(n);
    else rows.set(key, [n]);
  }
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x);
    for (let i = 0; i + 1 < row.length; i++) {
      const left = row[i].x + row[i].width;
      const right = row[i + 1].x;
      if (right - left >= 2 * half) xs.add((left + right) / 2);
    }
  }
  return [...xs];
}

/**
 * How many corridor candidates one edge may try before falling through to the
 * outer gutters. Candidates are sorted nearest-first, so the cap only discards
 * lanes further away than the ones already rejected — and a route through a
 * distant lane is barely shorter than the gutter route it would replace.
 */
export const MAX_CORRIDOR_TRIES = 8;

/**
 * Attempt a route through a vertical corridor at `corridorX`, with each endpoint
 * attaching on the side that faces it. Unlike `planGutterRoute` the two
 * ports may take opposite sides, which is what makes a corridor *between* the
 * endpoints usable. An endpoint whose own box straddles the corridor has no
 * facing side, so that corridor is rejected for this edge.
 *
 * Applied only when the whole polyline is obstacle-free — never worse (AC-1).
 */
export function tryCorridorRoute(
  edge: LayoutEdge,
  from: EdgeBox,
  to: EdgeBox,
  corridorX: number,
  obstacles: ObstacleQuery,
  nodes: LayoutNode[],
  limits: ChannelLimits,
  claimed: ClaimRegister,
  bands: readonly { top: number; bottom: number }[],
  channel: ChannelBasis = "all",
): boolean {
  // Each end reaches the corridor the way a mixed gutter route reaches its
  // gutter (#2611): a side stub at mid-height when that is clear, otherwise a
  // top/bottom port and the adjacent inter-row channel. One sibling standing
  // between the card and the corridor used to reject the whole column even
  // when the column itself was free — measured as 243 of dify's 538
  // gutter-routed edges. The entry rule lives in `mixedEnd` for both, so it
  // cannot drift apart between gutter and corridor (TPL-219).
  const sideFor = (b: EdgeBox): Gutter["side"] | null =>
    corridorX >= b.x + b.width ? "right" : corridorX <= b.x ? "left" : null;
  const srcSide = sideFor(from);
  const tgtSide = sideFor(to);
  if (!srcSide || !tgtSide) return false;
  const forward = to.y >= from.y + from.height;
  const backward = from.y >= to.y + to.height;
  const src = corridorEnd(
    from,
    { x: corridorX, side: srcSide },
    obstacles,
    nodes,
    limits,
    forward,
    backward,
    true,
    claimed,
    bands,
    channel,
  );
  const tgt = corridorEnd(
    to,
    { x: corridorX, side: tgtSide },
    obstacles,
    nodes,
    limits,
    forward,
    backward,
    false,
    claimed,
    bands,
    channel,
  );
  if (!src || !tgt) return false;

  const path = joinEnds(src, corridorX, tgt, bands);
  // Every axis-aligned segment of the route is claimed — verticals as
  // corridors, horizontals as stubs — and a route is rejected when any of
  // its segments would lie collinear on a claimed one. Two edges may share a
  // gap only where their segments never coincide: a channel stub dropping
  // from a card's centre onto the gap below, or two mid-height stubs entering
  // one gap from opposite cards, are exactly the cases this arbitrates.
  const segments = claimedSegmentsOf(path, from, to, bands);
  if (segments.some((v) => claimed.conflicts(v))) return false;
  if (!obstacles.polylineClear(path)) return false;

  edge.fromPoint = path[0];
  edge.toPoint = path[path.length - 1];
  edge.waypoints = path.slice(1, -1);
  claimed.add(segments);
  return true;
}

/**
 * Route an edge whose endpoints sit two or more rows
 * apart through one gap of every row in between: a vertical through the gap,
 * then a horizontal run in the channel below to the next row's gap, and so
 * on. The gap for each row is the one nearest the previous x (nearest the
 * ideal x — the midpoint of the endpoints — for the first), first free lane
 * wins. Exits and enters through the ports `distributePorts` gave the edge
 * (bottom of the source, top of the target, or mirrored for a reverse edge).
 * Every vertical is claimed; the channel runs are laned by the lane pass.
 */
export function tryStaircaseRoute(
  edge: LayoutEdge,
  from: EdgeBox,
  to: EdgeBox,
  obstacles: ObstacleQuery,
  grid: RowGrid,
  claimed: ClaimRegister,
  bands: readonly { top: number; bottom: number }[],
): boolean {
  const { rows, lanesByRow } = grid;
  const rowIndex = (b: EdgeBox) => rows.findIndex((r) => Math.abs(r.y - b.y) < 0.5);
  const rf = rowIndex(from);
  const rt = rowIndex(to);
  if (rf === -1 || rt === -1 || Math.abs(rf - rt) < 2) return false;
  const down = rt > rf;
  const step = down ? 1 : -1;

  // Ports: the distributed bottom/top ports when the edge still has them,
  // else the card's centre on the facing side.
  const fromOnBottom = Math.abs(edge.fromPoint.y - (from.y + from.height)) < 0.5;
  const fromOnTop = Math.abs(edge.fromPoint.y - from.y) < 0.5;
  const toOnTop = Math.abs(edge.toPoint.y - to.y) < 0.5;
  const toOnBottom = Math.abs(edge.toPoint.y - (to.y + to.height)) < 0.5;
  const srcPort: Point = down
    ? fromOnBottom
      ? edge.fromPoint
      : { x: from.x + from.width / 2, y: from.y + from.height }
    : fromOnTop
      ? edge.fromPoint
      : { x: from.x + from.width / 2, y: from.y };
  const tgtPort: Point = down
    ? toOnTop
      ? edge.toPoint
      : { x: to.x + to.width / 2, y: to.y }
    : toOnBottom
      ? edge.toPoint
      : { x: to.x + to.width / 2, y: to.y + to.height };

  const ideal = (from.x + from.width / 2 + to.x + to.width / 2) / 2;
  const channelBetween = (a: number, b: number) => {
    const upper = rows[Math.min(a, b)];
    const lower = rows[Math.max(a, b)];
    return (upper.bottom + lower.y) / 2;
  };

  const path: Point[] = [srcPort];
  let x = srcPort.x;
  let y = channelBetween(rf, rf + step);
  path.push({ x, y });
  for (let r = rf + step; r !== rt; r += step) {
    const above = channelBetween(r - step, r);
    const below = channelBetween(r, r + step);
    const lo = Math.min(above, below);
    const hi = Math.max(above, below);
    // The row's lanes are the same for every edge, so they are cut once and
    // walked outward from the current x — nearest first, ties toward the ideal
    // — instead of being rebuilt and re-sorted per edge. On a 10k-line model
    // that is the difference between routing the corpus in 250ms and in 430ms.
    const pick = nearestFreeLane(lanesByRow[r], x, ideal, (gx) =>
      claimed.conflicts(verticalClaim(gx, lo, hi, bands)),
    );
    if (pick === undefined) return false;
    if (pick !== x) path.push({ x: pick, y: above });
    path.push({ x: pick, y: below });
    x = pick;
    y = below;
  }
  if (x !== tgtPort.x) path.push({ x: tgtPort.x, y });
  path.push(tgtPort);

  // Collapse duplicate consecutive points a same-x step can produce.
  const cleaned = path.filter(
    (p, i) =>
      i === 0 || Math.abs(p.x - path[i - 1].x) > 1e-6 || Math.abs(p.y - path[i - 1].y) > 1e-6,
  );
  const segments = claimedSegmentsOf(cleaned, from, to, bands);
  if (segments.some((v) => claimed.conflicts(v))) return false;
  if (!obstacles.polylineClear(cleaned)) return false;
  edge.fromPoint = cleaned[0];
  edge.toPoint = cleaned[cleaned.length - 1];
  edge.waypoints = cleaned.slice(1, -1);
  claimed.add(segments);
  return true;
}

/**
 * One end of an interior corridor route (#2611): the side stub
 * when it is clear; otherwise, for endpoints in different rows, the channel
 * stub `mixedEnd` would give a gutter route. Endpoints that overlap vertically
 * have no channel between them, so a blocked side stub ends the attempt.
 */
function corridorEnd(
  box: EdgeBox,
  corridor: Gutter,
  obstacles: ObstacleQuery,
  nodes: LayoutNode[],
  limits: ChannelLimits,
  forward: boolean,
  backward: boolean,
  isSource: boolean,
  claimed: ClaimRegister,
  bands: readonly { top: number; bottom: number }[],
  channel: ChannelBasis,
): MixedEnd | null {
  const sideX = corridor.side === "right" ? box.x + box.width : box.x;
  const midY = box.y + box.height / 2;
  const sideClear = !obstacles.segmentCrosses({ x: sideX, y: midY }, { x: corridor.x, y: midY });
  if (sideClear) return { port: { x: sideX, y: midY }, elbows: [], cy: midY };
  if (!forward && !backward) return null;
  return mixedEnd(
    box,
    corridor,
    obstacles,
    nodes,
    limits,
    forward,
    isSource,
    claimed,
    bands,
    channel,
  );
}
