//! Points, segments and their bounds.

use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

/// Distances below this are float noise.
pub const EPS: f64 = 1e-6;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

/// Orders coordinates by value, `-0` equal to `0`. A total order: sorting with
/// one that is not may panic.
pub fn by_value(a: f64, b: f64) -> Ordering {
    (a + 0.0).total_cmp(&(b + 0.0))
}

/// A coordinate as the key of a map, `-0` equal to `0`.
pub fn value_key(value: f64) -> u64 {
    (value + 0.0).to_bits()
}

/// A closed axis-aligned box.
#[derive(Clone, Copy, Debug)]
pub struct Bounds {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

impl Bounds {
    /// Around nothing: any point widens it.
    pub const EMPTY: Self = Self {
        min_x: f64::INFINITY,
        min_y: f64::INFINITY,
        max_x: f64::NEG_INFINITY,
        max_y: f64::NEG_INFINITY,
    };

    pub fn around(points: impl IntoIterator<Item = Point>) -> Self {
        points.into_iter().fold(Self::EMPTY, |bounds, p| Self {
            min_x: bounds.min_x.min(p.x),
            min_y: bounds.min_y.min(p.y),
            max_x: bounds.max_x.max(p.x),
            max_y: bounds.max_y.max(p.y),
        })
    }

    pub fn corners(&self) -> [Point; 2] {
        [
            Point {
                x: self.min_x,
                y: self.min_y,
            },
            Point {
                x: self.max_x,
                y: self.max_y,
            },
        ]
    }

    pub fn grown(&self, by_x: f64, by_y: f64) -> Self {
        Self {
            min_x: self.min_x - by_x,
            min_y: self.min_y - by_y,
            max_x: self.max_x + by_x,
            max_y: self.max_y + by_y,
        }
    }

    pub fn width(&self) -> f64 {
        self.max_x - self.min_x
    }

    pub fn height(&self) -> f64 {
        self.max_y - self.min_y
    }

    /// Whether the boxes share a point; touching counts.
    pub fn meets(&self, other: &Self) -> bool {
        self.min_x <= other.max_x
            && self.max_x >= other.min_x
            && self.min_y <= other.max_y
            && self.max_y >= other.min_y
    }
}

/// A line from `a` to `b` that is not a point.
#[derive(Clone, Debug)]
pub struct Segment {
    a: Point,
    b: Point,
    pub length: f64,
    /// The unit direction, to the right, or down for a vertical, whichever way
    /// the segment was drawn.
    pub direction: Point,
    pub bounds: Bounds,
}

impl Segment {
    /// `None` where the two points are the same.
    pub fn new(a: Point, b: Point) -> Option<Self> {
        let length = (b.x - a.x).hypot(b.y - a.y);
        if length < EPS {
            return None;
        }
        let (mut x, mut y) = ((b.x - a.x) / length, (b.y - a.y) / length);
        if x < -EPS || (x.abs() < EPS && y < 0.0) {
            (x, y) = (-x, -y);
        }
        Some(Self {
            a,
            b,
            length,
            direction: Point { x, y },
            bounds: Bounds::around([a, b]),
        })
    }

    /// Where the two cross, inside both. An end within [`EPS`] px of the other
    /// segment is a connection and no crossing; parallel segments have none.
    pub fn crossing(&self, other: &Self) -> Option<Point> {
        let (rx, ry) = (self.b.x - self.a.x, self.b.y - self.a.y);
        let (sx, sy) = (other.b.x - other.a.x, other.b.y - other.a.y);
        let denominator = rx * sy - ry * sx;
        if denominator.abs() < EPS {
            return None;
        }
        let (qx, qy) = (other.a.x - self.a.x, other.a.y - self.a.y);
        let t = (qx * sy - qy * sx) / denominator;
        let u = (qx * ry - qy * rx) / denominator;
        // The distances to the four ends, negative outside the segment.
        let outside = t * self.length <= EPS
            || (1.0 - t) * self.length <= EPS
            || u * other.length <= EPS
            || (1.0 - u) * other.length <= EPS;
        (!outside).then_some(Point {
            x: self.a.x + t * rx,
            y: self.a.y + t * ry,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment(ax: f64, ay: f64, bx: f64, by: f64) -> Segment {
        Segment::new(Point { x: ax, y: ay }, Point { x: bx, y: by }).unwrap()
    }

    #[test]
    fn crosses_inside_both_segments_only() {
        let flat = segment(0.0, 10.0, 20.0, 10.0);
        let crossing = flat.crossing(&segment(5.0, 0.0, 5.0, 20.0));
        assert_eq!(crossing, Some(Point { x: 5.0, y: 10.0 }));
        // Ends on it, ends before it, runs beside it.
        assert_eq!(flat.crossing(&segment(5.0, 0.0, 5.0, 10.0)), None);
        assert_eq!(flat.crossing(&segment(5.0, 0.0, 5.0, 9.0)), None);
        assert_eq!(flat.crossing(&segment(0.0, 12.0, 20.0, 12.0)), None);
    }

    #[test]
    fn the_direction_does_not_depend_on_the_drawing_order() {
        for (drawn, x, y) in [
            (segment(20.0, 0.0, 0.0, 0.0), 1.0, 0.0),
            (segment(0.0, 20.0, 0.0, 0.0), 0.0, 1.0),
        ] {
            assert_eq!(drawn.direction, Point { x, y });
        }
        let point = Point { x: 1.0, y: 1.0 };
        assert!(Segment::new(point, point).is_none());
    }
}
