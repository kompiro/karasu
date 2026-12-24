//! The geometry the label pass measures with (`label-geometry.ts`): nothing here
//! knows what a label or an edge is.

use super::geometry::{Bounds, EPS, Point, segment_crosses_rect};

/// Whether two boxes share an area. Touching does not count.
pub fn boxes_overlap(a: &Bounds, b: &Bounds) -> bool {
    a.min_x < b.max_x - EPS
        && a.max_x > b.min_x + EPS
        && a.min_y < b.max_y - EPS
        && a.max_y > b.min_y + EPS
}

/// Whether the segment `a`-`b` runs through the inside of `grown`, with a cheap
/// test of the bounds first.
pub fn segment_crosses_grown_box(a: Point, b: Point, grown: &Bounds) -> bool {
    a.x.max(b.x) >= grown.min_x
        && a.x.min(b.x) <= grown.max_x
        && a.y.max(b.y) >= grown.min_y
        && a.y.min(b.y) <= grown.max_y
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

/// The distance from `p` to a box; 0 inside it.
pub fn point_to_box_distance(p: Point, b: &Bounds) -> f64 {
    let dx = (b.min_x - p.x).max(0.0).max(p.x - b.max_x);
    let dy = (b.min_y - p.y).max(0.0).max(p.y - b.max_y);
    dx.hypot(dy)
}

/// The unit vector perpendicular to `dir`; straight up when `dir` has no length.
pub fn perpendicular(dir: Point) -> Point {
    let len = dir.x.hypot(dir.y);
    if len < EPS {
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
    if len < EPS {
        return Point { x: 1.0, y: 0.0 };
    }
    Point {
        x: dir.x / len,
        y: dir.y / len,
    }
}
