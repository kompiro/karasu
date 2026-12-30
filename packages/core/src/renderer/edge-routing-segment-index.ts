/**
 * The segments the settled routes occupy, indexed for the gutter port fan-out.
 * Split out of `edge-routing-groups.ts` (#3928).
 */
import type { LayoutEdge } from "./layout-types.js";
import type { Point } from "./edge-geometry.js";
import { isPeripheralEdge } from "./band-routing.js";
import { verticalClaim } from "./edge-routing-claims.js";

/**
 * The axis-aligned segments every edge currently occupies, bucketed by their
 * fixed coordinate (#2611).
 *
 * `fanOutGutterPorts` moves a port along its side and drags the stub with it,
 * verifying the result against cards and frames — but not against the other
 * edges. With interior corridors in play that is no longer enough: a fanned
 * port can land exactly on the column a different edge is already running in,
 * re-creating the collinear overlap the routing passes had arbitrated away,
 * two passes later. The index lets the fan ask the same question the router
 * asks — "is this resource taken?" — about whatever the chain has produced so
 * far, so it needs no knowledge of route shapes (TPL-1954).
 */
interface SegmentIndex {
  /** Whether `seg` would lie collinear on a segment of an edge outside `exempt`. */
  occupied(seg: OccupiedSegment, exempt: ReadonlySet<LayoutEdge>): boolean;
  /** Swap an edge's recorded geometry for the one just applied to it. */
  replace(edge: LayoutEdge, before: readonly Point[], after: readonly Point[]): void;
}

interface OccupiedSegment {
  axis: "v" | "h";
  at: number;
  lo: number;
  hi: number;
}

function segmentsOfPolyline(
  pts: readonly Point[],
  bands: readonly { top: number; bottom: number }[],
): OccupiedSegment[] {
  const out: OccupiedSegment[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) > 1e-6) {
      // Same extension the router claims with: a vertical that ends inside a
      // channel owns its x across the whole channel, because the lane pass
      // will move that end to one of the channel's lanes (see `verticalClaim`).
      const claim = verticalClaim(a.x, a.y, b.y, bands);
      out.push({ axis: "v", at: claim.at, lo: claim.lo, hi: claim.hi });
    } else if (Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.x - b.x) > 1e-6) {
      out.push({ axis: "h", at: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) });
    }
  }
  return out;
}

/** Segments whose endpoints a re-stub actually moved — the only ones to re-check. */
export function changedSegments(
  before: readonly Point[],
  after: readonly Point[],
  bands: readonly { top: number; bottom: number }[],
): OccupiedSegment[] {
  const same = (a: Point | undefined, b: Point | undefined) =>
    a !== undefined && b !== undefined && Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
  if (before.length !== after.length) return segmentsOfPolyline(after, bands);
  const out: OccupiedSegment[] = [];
  for (let i = 0; i + 1 < after.length; i++) {
    if (same(before[i], after[i]) && same(before[i + 1], after[i + 1])) continue;
    out.push(...segmentsOfPolyline([after[i], after[i + 1]], bands));
  }
  return out;
}

export function buildSegmentIndex(
  edges: readonly LayoutEdge[],
  bands: readonly { top: number; bottom: number }[],
): SegmentIndex {
  // Bucketed like the router's claim register, and read with its neighbours
  // for the same reason: two coordinates within the comparison epsilon of a
  // bucket edge would otherwise be filed one bucket apart and never compared.
  // The fan works in fractional coordinates (a slot is a fraction of a card's
  // side), so those are the values that land near an edge.
  const bucketKey = (seg: OccupiedSegment, offset = 0) =>
    `${seg.axis}:${Math.round(seg.at * 2) + offset}`;
  const buckets = new Map<string, { edge: LayoutEdge; seg: OccupiedSegment }[]>();
  const add = (edge: LayoutEdge, pts: readonly Point[]) => {
    for (const seg of segmentsOfPolyline(pts, bands)) {
      const key = bucketKey(seg);
      const bucket = buckets.get(key);
      if (bucket) bucket.push({ edge, seg });
      else buckets.set(key, [{ edge, seg }]);
    }
  };
  const remove = (edge: LayoutEdge, pts: readonly Point[]) => {
    for (const seg of segmentsOfPolyline(pts, bands)) {
      const bucket = buckets.get(bucketKey(seg));
      if (!bucket) continue;
      const at = bucket.findIndex(
        (entry) =>
          entry.edge === edge &&
          Math.abs(entry.seg.at - seg.at) < 1e-6 &&
          Math.abs(entry.seg.lo - seg.lo) < 1e-6 &&
          Math.abs(entry.seg.hi - seg.hi) < 1e-6,
      );
      if (at >= 0) bucket.splice(at, 1);
    }
  };
  for (const edge of edges) {
    if (isPeripheralEdge(edge)) continue;
    add(edge, [edge.fromPoint, ...(edge.waypoints ?? []), edge.toPoint]);
  }
  return {
    occupied(seg, exempt) {
      for (const offset of [-1, 0, 1]) {
        const bucket = buckets.get(bucketKey(seg, offset));
        if (!bucket) continue;
        const hit = bucket.some(
          (entry) =>
            !exempt.has(entry.edge) &&
            entry.seg.axis === seg.axis &&
            Math.abs(entry.seg.at - seg.at) < 1e-6 &&
            Math.min(entry.seg.hi, seg.hi) - Math.max(entry.seg.lo, seg.lo) > 1e-6,
        );
        if (hit) return true;
      }
      return false;
    },
    replace(edge, before, after) {
      remove(edge, before);
      add(edge, after);
    },
  };
}
