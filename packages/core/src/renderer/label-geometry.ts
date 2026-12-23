/**
 * The plain rect, segment and vector geometry the label pass measures with
 * (`label-placement.ts`): nothing here knows what a label or an edge is.
 */
import { segmentCrossesRect, type Point, type Rect } from "./edge-geometry.js";

/**
 * Axis-aligned bounds of a polyline, grown by `pad` on every side. Degenerate
 * (zero width or height) for an axis-parallel run at `pad === 0`.
 */
export function polylineBounds(points: Point[], pad: number): Rect {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    x: minX - pad,
    y: minY - pad,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
  };
}

/** Axis-aligned bounds enclosing every rect; a zero rect at the origin when there are none. */
export function unionBounds(rects: Rect[]): Rect {
  if (rects.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const r of rects) {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** True if two axis-aligned rectangles share positive-area interior overlap (touching does not count). */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width - 1e-6 &&
    a.x + a.width > b.x + 1e-6 &&
    a.y < b.y + b.height - 1e-6 &&
    a.y + a.height > b.y + 1e-6
  );
}

/**
 * Inclusive AABB intersection, used only as a cheap reject before the exact
 * segment test. Inclusive (not strict-interior like `rectsOverlap`) because an
 * axis-parallel polyline's bounds are degenerate — a horizontal line has zero
 * height, and a strict test would reject every one of them.
 */
export function boundsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
  );
}

/** `box` grown by `pad` on every side — the box itself when `pad` is 0. */
export function growBox(box: Rect, pad: number): Rect {
  return pad === 0
    ? box
    : { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
}

/**
 * One segment's share of `boxCrossedByLine`: does the segment `a`–`b` cross the
 * interior of the (already grown) box? An inclusive bounds reject runs first —
 * a segment whose bounds lie strictly outside the box has no point inside it,
 * so the clip would return false anyway; this only skips its work (#2760).
 */
export function segmentCrossesGrownBox(a: Point, b: Point, grown: Rect): boolean {
  if (
    Math.max(a.x, b.x) < grown.x ||
    Math.min(a.x, b.x) > grown.x + grown.width ||
    Math.max(a.y, b.y) < grown.y ||
    Math.min(a.y, b.y) > grown.y + grown.height
  ) {
    return false;
  }
  return segmentCrossesRect(a, b, grown);
}

/** Shortest distance from `p` to the segment `a`–`b` (not the infinite line). */
export function pointToSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  // Project p onto the segment, clamped to its ends.
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Shortest distance from `p` to a rectangle; 0 when `p` is inside it. */
export function pointToRectDistance(p: Point, r: Rect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.width));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.height));
  return Math.hypot(dx, dy);
}

/** Unit vector perpendicular to `dir`. Falls back to straight up for a zero-length chord (self-loop). */
export function perpendicular(dir: Point): Point {
  const len = Math.hypot(dir.x, dir.y);
  if (len < 1e-6) return { x: 0, y: -1 };
  // Rotate the chord 90°: (dx, dy) -> (-dy, dx), then normalise.
  return { x: -dir.y / len, y: dir.x / len };
}

/** Unit vector along `dir`. Falls back to horizontal for a zero-length chord. */
export function normalize(dir: Point): Point {
  const len = Math.hypot(dir.x, dir.y);
  if (len < 1e-6) return { x: 1, y: 0 };
  return { x: dir.x / len, y: dir.y / len };
}
