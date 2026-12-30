/**
 * The claim register: which stretches of the channels and columns the routes of
 * the group router have taken. Split out of `edge-routing-groups.ts` (#3928).
 */
import type { EdgeBox } from "./edge-routing-group-parts.js";
import type { Point } from "./edge-geometry.js";

/**
 * A route's axis-aligned segment as a claim record: `at` is the fixed
 * coordinate. `owner` names the card side a stub leaves from; two stubs of
 * one card side are not a conflict, because `fanOutGutterPorts` spreads them
 * apart later — only stubs from *different* cards meeting in one gap are.
 */
export interface ClaimedSegment {
  axis: "v" | "h";
  at: number;
  lo: number;
  hi: number;
  owner?: string;
}

export function claimedSegmentsOf(
  path: Point[],
  from: EdgeBox,
  to: EdgeBox,
  bands: readonly { top: number; bottom: number }[],
): ClaimedSegment[] {
  const out: ClaimedSegment[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const atPort = i === 0 || i === path.length - 2;
    const owner = i === 0 ? from.id : i === path.length - 2 ? to.id : undefined;
    if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) > 1e-6) {
      out.push(verticalClaim(a.x, a.y, b.y, bands, owner));
    } else if (atPort && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.x - b.x) > 1e-6) {
      // Only a side stub is claimed horizontally. A run along an inter-row
      // channel is not: the lane pass spreads those apart afterwards, and
      // claiming them would refuse every second edge a channel it can share.
      out.push({ axis: "h", at: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x), owner });
    }
  }
  return out;
}

/**
 * A vertical claim, extended to own its x across the whole of any inter-row
 * channel it ends inside (#2611).
 *
 * A vertical that stops at a channel does not stop *where* it was routed:
 * `distributeChannelLanes` moves the run it turns into to a lane of that
 * channel, dragging the vertical's end with it. Two routes that took one x in
 * adjacent bands, meeting exactly at the channel's midline, therefore came out
 * overlapping by however far the lane pass had moved them apart — a collision
 * created *after* the pass that checks for collisions. Claiming the whole
 * channel makes the resource what it physically is: the x is occupied for
 * every lane the run could later be given, so the next route picks another.
 */
export function verticalClaim(
  at: number,
  y0: number,
  y1: number,
  bands: readonly { top: number; bottom: number }[],
  owner?: string,
): ClaimedSegment {
  let lo = Math.min(y0, y1);
  let hi = Math.max(y0, y1);
  for (const band of bands) {
    if (lo > band.top && lo < band.bottom) lo = band.top;
    if (hi > band.top && hi < band.bottom) hi = band.bottom;
  }
  return { axis: "v", at, lo, hi, owner };
}

/**
 * The segments handed out so far, bucketed by their fixed coordinate.
 *
 * A view of a few hundred edges asks this question tens of thousands of times
 * — every corridor candidate, every lane of every row a staircase crosses —
 * and a linear scan over a list that grows with each answer made the routing
 * quadratic (measured on a 10k-line model: 230ms → 400ms for the whole
 * corpus, 15.2M records scanned). Only claims on the same coordinate can
 * conflict, so only that bucket and its neighbours are ever read; the
 * neighbours because a claim within the comparison epsilon of a bucket edge
 * would otherwise be filed one bucket over.
 */
export interface ClaimRegister {
  add(segments: readonly ClaimedSegment[]): void;
  conflicts(v: ClaimedSegment): boolean;
}

export function createClaimRegister(): ClaimRegister {
  const buckets = new Map<string, ClaimedSegment[]>();
  const keyOf = (seg: ClaimedSegment, offset: number) =>
    `${seg.axis}:${Math.round(seg.at) + offset}`;
  return {
    add(segments) {
      for (const seg of segments) {
        const key = keyOf(seg, 0);
        const bucket = buckets.get(key);
        if (bucket) bucket.push(seg);
        else buckets.set(key, [seg]);
      }
    },
    conflicts(v) {
      for (const offset of [-1, 0, 1]) {
        const bucket = buckets.get(keyOf(v, offset));
        if (!bucket) continue;
        for (const c of bucket) {
          if (Math.abs(c.at - v.at) >= 1e-6) continue;
          if (Math.min(c.hi, v.hi) - Math.max(c.lo, v.lo) <= 1e-6) continue;
          // Two stubs of one card side are not a conflict: `fanOutGutterPorts`
          // spreads those apart later. Stubs from *different* cards meeting in
          // one gap are exactly what this arbitrates.
          if (c.owner !== undefined && c.owner === v.owner) continue;
          return true;
        }
      }
      return false;
    },
  };
}
