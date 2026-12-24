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

/// The pairs of neighbouring points of a polyline; none for fewer than two points.
pub fn point_pairs(points: &[Point]) -> impl Iterator<Item = (Point, Point)> {
    points.windows(2).map(|pair| (pair[0], pair[1]))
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

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Axis {
    X,
    Y,
}

impl Axis {
    pub fn other(self) -> Self {
        match self {
            Self::X => Self::Y,
            Self::Y => Self::X,
        }
    }
}

impl Point {
    /// The point at `part` of the way to `end`.
    pub fn towards(self, end: Self, part: f64) -> Self {
        Self {
            x: self.x + (end.x - self.x) * part,
            y: self.y + (end.y - self.y) * part,
        }
    }

    pub fn on(self, axis: Axis) -> f64 {
        match axis {
            Axis::X => self.x,
            Axis::Y => self.y,
        }
    }

    /// The point with its coordinate on `axis` replaced.
    pub fn with(self, axis: Axis, value: f64) -> Self {
        match axis {
            Axis::X => Self { x: value, ..self },
            Axis::Y => Self { y: value, ..self },
        }
    }
}

/// A box by its corner and size, the TypeScript form, which is what the host sends.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    pub fn right(&self) -> f64 {
        self.x + self.width
    }

    pub fn bottom(&self) -> f64 {
        self.y + self.height
    }

    pub fn centre(&self) -> Point {
        Point {
            x: self.x + self.width / 2.0,
            y: self.y + self.height / 2.0,
        }
    }

    pub fn start(&self, axis: Axis) -> f64 {
        match axis {
            Axis::X => self.x,
            Axis::Y => self.y,
        }
    }

    pub fn length(&self, axis: Axis) -> f64 {
        match axis {
            Axis::X => self.width,
            Axis::Y => self.height,
        }
    }

    pub fn end(&self, axis: Axis) -> f64 {
        self.start(axis) + self.length(axis)
    }

    /// Whether `inner` lies in this box, its border included.
    pub fn holds(&self, inner: &Self) -> bool {
        inner.x >= self.x
            && inner.y >= self.y
            && inner.right() <= self.right()
            && inner.bottom() <= self.bottom()
    }

    pub fn translate(&mut self, dx: f64, dy: f64) {
        self.x += dx;
        self.y += dy;
    }

    pub fn bounds(&self) -> Bounds {
        (*self).into()
    }
}

/// A horizontal or vertical stretch of a route: `at` on the axis it keeps, from
/// `lo` to `hi` on the other one.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stretch {
    pub fixed: Axis,
    pub at: f64,
    pub lo: f64,
    pub hi: f64,
}

impl Stretch {
    /// `None` for a slanted segment. A segment without length counts as vertical.
    pub fn between(a: Point, b: Point) -> Option<Self> {
        let fixed = if (a.x - b.x).abs() < EPS {
            Axis::X
        } else if (a.y - b.y).abs() <= EPS {
            Axis::Y
        } else {
            return None;
        };
        let along = fixed.other();
        Some(Self {
            fixed,
            at: a.on(fixed),
            lo: a.on(along).min(b.on(along)),
            hi: a.on(along).max(b.on(along)),
        })
    }

    /// [`Self::between`] for a segment that has a length.
    pub fn with_length(a: Point, b: Point) -> Option<Self> {
        Self::between(a, b).filter(|stretch| stretch.hi - stretch.lo > EPS)
    }

    /// Whether the two run along one line for a while.
    pub fn runs_along(&self, other: &Self) -> bool {
        self.fixed == other.fixed
            && (self.at - other.at).abs() < EPS
            && self.hi.min(other.hi) - self.lo.max(other.lo) > EPS
    }
}

/// A closed axis-aligned box. Read from a [`Rect`].
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(from = "Rect")]
pub struct Bounds {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

impl From<Rect> for Bounds {
    fn from(rect: Rect) -> Self {
        Self {
            min_x: rect.x,
            min_y: rect.y,
            max_x: rect.x + rect.width,
            max_y: rect.y + rect.height,
        }
    }
}

impl From<Bounds> for Rect {
    fn from(bounds: Bounds) -> Self {
        Self {
            x: bounds.min_x,
            y: bounds.min_y,
            width: bounds.width(),
            height: bounds.height(),
        }
    }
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

    /// Around all the boxes; [`Self::EMPTY`] for none.
    pub fn around_rects(rects: impl IntoIterator<Item = Rect>) -> Self {
        Self::around(rects.into_iter().flat_map(|rect| rect.bounds().corners()))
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

    pub fn centre(&self) -> Point {
        Point {
            x: self.min_x + self.width() / 2.0,
            y: self.min_y + self.height() / 2.0,
        }
    }

    /// Whether `p` lies in the box or on its border.
    pub fn contains(&self, p: Point) -> bool {
        p.x >= self.min_x && p.x <= self.max_x && p.y >= self.min_y && p.y <= self.max_y
    }

    /// Whether `p` lies in the box and not on its border.
    pub fn contains_inside(&self, p: Point) -> bool {
        p.x > self.min_x && p.x < self.max_x && p.y > self.min_y && p.y < self.max_y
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

/// Whether the open segment `a`-`b` runs through the inside of `r`
/// (Liang-Barsky clipping). Touching a side does not count.
pub fn segment_crosses_rect(a: Point, b: Point, r: &Bounds) -> bool {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let mut t0 = 0.0;
    let mut t1 = 1.0;
    let sides = [
        (-dx, a.x - r.min_x),
        (dx, r.max_x - a.x),
        (-dy, a.y - r.min_y),
        (dy, r.max_y - a.y),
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
/// Unlike [`Segment::crossing`] this has no tolerance at the ends.
pub fn count_polyline_crossings(points: &[Point], others: &[&[Point]]) -> usize {
    let turn = |o: Point, a: Point, b: Point| (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    let straddles = |d1: f64, d2: f64| (d1 > 0.0 && d2 < 0.0) || (d1 < 0.0 && d2 > 0.0);
    let mut count = 0;
    for other in others {
        for (a, b) in point_pairs(points) {
            for (c, d) in point_pairs(other) {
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

    fn p(x: f64, y: f64) -> Point {
        Point { x, y }
    }

    #[test]
    fn reads_a_box_from_its_corner_and_size() {
        let rect = r#"{ "x": 1, "y": 2, "width": 10, "height": 20 }"#;
        let read: Bounds = serde_json::from_str(rect).unwrap();
        assert_eq!(read.corners(), [p(1.0, 2.0), p(11.0, 22.0)]);
        assert_eq!(read.centre(), p(6.0, 12.0));
    }

    #[test]
    fn stretches_are_square_and_overlap_along_one_line() {
        let run = |ax, ay, bx, by| Stretch::with_length(p(ax, ay), p(bx, by));
        let down = run(5.0, 20.0, 5.0, 0.0).unwrap();
        assert_eq!((down.fixed, down.lo, down.hi), (Axis::X, 0.0, 20.0));
        assert!(run(0.0, 0.0, 5.0, 5.0).is_none());
        assert!(run(5.0, 5.0, 5.0, 5.0).is_none());
        assert!(Stretch::between(p(5.0, 5.0), p(5.0, 5.0)).is_some());
        assert!(down.runs_along(&run(5.0, 10.0, 5.0, 40.0).unwrap()));
        assert!(!down.runs_along(&run(5.0, 20.0, 5.0, 40.0).unwrap()));
        assert!(!down.runs_along(&run(0.0, 5.0, 20.0, 5.0).unwrap()));
    }

    #[test]
    fn a_segment_along_a_side_does_not_cross() {
        let card = Bounds::around([p(0.0, 0.0), p(10.0, 10.0)]);
        assert!(!segment_crosses_rect(p(-5.0, 0.0), p(15.0, 0.0), &card));
        assert!(segment_crosses_rect(p(-5.0, 1.0), p(15.0, 1.0), &card));
        assert!(!segment_crosses_rect(p(-5.0, 5.0), p(0.0, 5.0), &card));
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
