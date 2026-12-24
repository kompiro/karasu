//! The geometry the label pass measures with (`label-geometry.ts`): nothing here
//! knows what a label or an edge is.

use super::geometry::{Point, Rect, segment_crosses_rect};

/// The bounds around every rect; a zero rect at the origin when there are none.
pub fn union_bounds(rects: &[Rect]) -> Rect {
    if rects.is_empty() {
        return Rect {
            x: 0.0,
            y: 0.0,
            width: 0.0,
            height: 0.0,
        };
    }
    let mut min = (f64::INFINITY, f64::INFINITY);
    let mut max = (f64::NEG_INFINITY, f64::NEG_INFINITY);
    for r in rects {
        min = (min.0.min(r.x), min.1.min(r.y));
        max = (max.0.max(r.x + r.width), max.1.max(r.y + r.height));
    }
    Rect {
        x: min.0,
        y: min.1,
        width: max.0 - min.0,
        height: max.1 - min.1,
    }
}

/// Whether two rects share an area. Touching does not count.
pub fn rects_overlap(a: Rect, b: Rect) -> bool {
    a.x < b.x + b.width - 1e-6
        && a.x + a.width > b.x + 1e-6
        && a.y < b.y + b.height - 1e-6
        && a.y + a.height > b.y + 1e-6
}

/// Whether two rects meet, touching included: the bounds of a line parallel to
/// an axis have no area.
pub fn bounds_intersect(a: Rect, b: Rect) -> bool {
    a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y
}

/// `r` grown by `pad` on every side.
pub fn grow_box(r: Rect, pad: f64) -> Rect {
    Rect {
        x: r.x - pad,
        y: r.y - pad,
        width: r.width + pad * 2.0,
        height: r.height + pad * 2.0,
    }
}

/// Whether the segment `a`-`b` runs through the inside of `grown`, with a cheap
/// test of the bounds first.
pub fn segment_crosses_grown_box(a: Point, b: Point, grown: Rect) -> bool {
    a.x.max(b.x) >= grown.x
        && a.x.min(b.x) <= grown.x + grown.width
        && a.y.max(b.y) >= grown.y
        && a.y.min(b.y) <= grown.y + grown.height
        && segment_crosses_rect(a, b, grown)
}

/// The distance from `p` to the segment `a`-`b`.
pub fn point_to_segment_distance(p: Point, a: Point, b: Point) -> f64 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len_sq = dx * dx + dy * dy;
    if len_sq < 1e-12 {
        return (p.x - a.x).hypot(p.y - a.y);
    }
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / len_sq).clamp(0.0, 1.0);
    (p.x - (a.x + t * dx)).hypot(p.y - (a.y + t * dy))
}

/// The distance from `p` to a rect; 0 inside it.
pub fn point_to_rect_distance(p: Point, r: Rect) -> f64 {
    let dx = (r.x - p.x).max(0.0).max(p.x - (r.x + r.width));
    let dy = (r.y - p.y).max(0.0).max(p.y - (r.y + r.height));
    dx.hypot(dy)
}

/// The unit vector perpendicular to `dir`; straight up when `dir` has no length.
pub fn perpendicular(dir: Point) -> Point {
    let len = dir.x.hypot(dir.y);
    if len < 1e-6 {
        return Point { x: 0.0, y: -1.0 };
    }
    Point {
        x: -dir.y / len,
        y: dir.x / len,
    }
}

/// The unit vector along `dir`; to the right when `dir` has no length.
pub fn normalize(dir: Point) -> Point {
    let len = dir.x.hypot(dir.y);
    if len < 1e-6 {
        return Point { x: 1.0, y: 0.0 };
    }
    Point {
        x: dir.x / len,
        y: dir.y / len,
    }
}
