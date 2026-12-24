//! Points, rectangles and segments (`edge-geometry.ts`).

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Whether the open segment `a`-`b` runs through the inside of `r`
/// (Liang-Barsky clipping). Touching a side does not count.
pub fn segment_crosses_rect(a: Point, b: Point, r: Rect) -> bool {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let mut t0 = 0.0;
    let mut t1 = 1.0;
    let sides = [
        (-dx, a.x - r.x),
        (dx, r.x + r.width - a.x),
        (-dy, a.y - r.y),
        (dy, r.y + r.height - a.y),
    ];
    for (p, q) in sides {
        if p == 0.0 {
            // Parallel to this side: on it or beyond it, nothing is inside.
            if q <= 0.0 {
                return false;
            }
            continue;
        }
        let t = q / p;
        if p < 0.0 {
            if t > t1 {
                return false;
            }
            if t > t0 {
                t0 = t;
            }
        } else {
            if t < t0 {
                return false;
            }
            if t < t1 {
                t1 = t;
            }
        }
    }
    t1 - t0 > 1e-6
}

/// How many pairs of segments of `points` and of a polyline in `others` cross at
/// a point inside both. Touching, a shared end and a collinear run do not count.
pub fn count_polyline_crossings(points: &[Point], others: &[&[Point]]) -> usize {
    let turn = |o: Point, a: Point, b: Point| (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    let straddles = |d1: f64, d2: f64| (d1 > 0.0 && d2 < 0.0) || (d1 < 0.0 && d2 > 0.0);
    let mut count = 0;
    for other in others {
        for (a, b) in segments(points) {
            for (c, d) in segments(other) {
                if straddles(turn(c, d, a), turn(c, d, b))
                    && straddles(turn(a, b, c), turn(a, b, d))
                {
                    count += 1;
                }
            }
        }
    }
    count
}

/// The segments of a polyline; none for fewer than two points.
pub fn segments(points: &[Point]) -> impl Iterator<Item = (Point, Point)> {
    points.windows(2).map(|pair| (pair[0], pair[1]))
}

#[cfg(test)]
mod tests {
    use super::*;

    const BOX: Rect = Rect {
        x: 0.0,
        y: 0.0,
        width: 10.0,
        height: 10.0,
    };

    fn p(x: f64, y: f64) -> Point {
        Point { x, y }
    }

    #[test]
    fn a_segment_along_a_side_does_not_cross() {
        assert!(!segment_crosses_rect(p(-5.0, 0.0), p(15.0, 0.0), BOX));
        assert!(segment_crosses_rect(p(-5.0, 1.0), p(15.0, 1.0), BOX));
        assert!(!segment_crosses_rect(p(-5.0, 5.0), p(0.0, 5.0), BOX));
    }

    #[test]
    fn only_proper_crossings_count() {
        let line = [p(0.0, 0.0), p(10.0, 10.0)];
        assert_eq!(
            count_polyline_crossings(&line, &[&[p(0.0, 10.0), p(10.0, 0.0)]]),
            1
        );
        assert_eq!(
            count_polyline_crossings(&line, &[&[p(5.0, 5.0), p(10.0, 0.0)]]),
            0
        );
    }
}
