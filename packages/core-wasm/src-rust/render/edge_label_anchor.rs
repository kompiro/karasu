//! Where the label of an edge is anchored (the label part of `edge-routing.ts`).

use super::geometry::{Point, point_pairs};
use super::layout_types::LayoutEdge;
use super::mutual_pair::pair_label_segment;
use super::resolved_styles::EdgeStyle;

/// The label's anchor, and the direction of the segment it is on.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LabelAnchor {
    pub anchor: Point,
    pub dir: Point,
}

/// The anchor of the label on `points`, the route of `edge`.
pub fn label_anchor_with_segment(
    edge: &LayoutEdge,
    points: &[Point],
    style: &EdgeStyle,
) -> LabelAnchor {
    let position = label_position(edge, style);
    let offset = Point {
        x: style.label_offset_x,
        y: style.label_offset_y,
    };
    if position != 0.5 || offset.x != 0.0 || offset.y != 0.0 {
        return fractional_anchor(points, position, offset);
    }
    let own = own_label_segment(edge).filter(|&segment| segment + 1 < points.len());
    let segment = own.unwrap_or_else(|| longest_segment(points));
    let (a, b) = (points[segment], points[segment + 1]);
    LabelAnchor {
        anchor: Point {
            x: (a.x + b.x) / 2.0,
            y: (a.y + b.y) / 2.0,
        },
        dir: direction(a, b),
    }
}

/// The place along the edge. Edges side by side spread theirs, so that the labels
/// do not cover each other.
fn label_position(edge: &LayoutEdge, style: &EdgeStyle) -> f64 {
    match (edge.bundle_index, edge.bundle_size) {
        (Some(index), Some(size)) if style.label_position == 0.5 && size >= 2 => {
            (index + 1) as f64 / (size + 1) as f64
        }
        _ => style.label_position,
    }
}

/// The segment that is this edge's alone, for one that shares a line with others.
fn own_label_segment(edge: &LayoutEdge) -> Option<usize> {
    if edge.detail.pair_half {
        return pair_label_segment(edge);
    }
    if edge.trunk_id.is_some() {
        return Some(edge.trunk_join.unwrap_or(0));
    }
    edge.out_trunk_id.as_ref()?;
    // The waypoint at `join` is the point after it, where the next segment starts.
    Some(edge.trunk_join.map_or(edge.bends().len(), |join| join + 1))
}

fn direction(a: Point, b: Point) -> Point {
    Point {
        x: b.x - a.x,
        y: b.y - a.y,
    }
}

fn longest_segment(points: &[Point]) -> usize {
    let mut longest = (0, -1.0);
    for (i, (a, b)) in point_pairs(points).enumerate() {
        let Point { x, y } = direction(a, b);
        let length = x * x + y * y;
        if length > longest.1 {
            longest = (i, length);
        }
    }
    longest.0
}

/// The anchor at a part of the whole length, moved by `offset`.
fn fractional_anchor(points: &[Point], position: f64, offset: Point) -> LabelAnchor {
    let segments: Vec<(Point, Point, f64)> = point_pairs(points)
        .map(|(a, b)| (a, b, (b.x - a.x).hypot(b.y - a.y)))
        .collect();
    let total: f64 = segments.iter().map(|&(_, _, length)| length).sum();
    let target = position.clamp(0.0, 1.0) * total;
    let last = segments.len() - 1;
    // Added up as `total` is, so that a target at a bend is on the segment before it.
    let mut before = 0.0;
    let mut at = 0;
    while at < last && before + segments[at].2 < target {
        before += segments[at].2;
        at += 1;
    }
    let (a, b, length) = segments[at];
    let t = if length == 0.0 {
        0.0
    } else {
        (target - before) / length
    };
    let dir = direction(a, b);
    LabelAnchor {
        anchor: Point {
            x: a.x + dir.x * t + offset.x,
            y: a.y + dir.y * t + offset.y,
        },
        dir,
    }
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, p};
    use super::*;

    fn anchor(edge: &LayoutEdge, position: f64) -> Point {
        let style = EdgeStyle {
            label_position: position,
            ..EdgeStyle::default()
        };
        label_anchor_with_segment(edge, &edge.path(), &style).anchor
    }

    #[test]
    fn a_label_is_on_the_longest_segment_unless_one_is_the_edges_own() {
        let points = [p(0.0, 0.0), p(0.0, 10.0), p(100.0, 10.0), p(100.0, 30.0)];
        let mut edge = edge("a", "b", &points);
        assert_eq!(anchor(&edge, 0.5), p(50.0, 10.0));
        edge.trunk_id = Some("t".into());
        assert_eq!(anchor(&edge, 0.5), p(0.0, 5.0));
        edge.trunk_id = None;
        edge.out_trunk_id = Some("t".into());
        assert_eq!(anchor(&edge, 0.5), p(100.0, 20.0));
    }

    #[test]
    fn a_position_is_a_part_of_the_whole_length() {
        let edge = edge("a", "b", &[p(0.0, 0.0), p(0.0, 10.0), p(30.0, 10.0)]);
        assert_eq!(anchor(&edge, 0.75), p(20.0, 10.0));
        assert_eq!(anchor(&edge, 7.0), p(30.0, 10.0));
    }

    #[test]
    fn a_position_at_a_bend_is_on_the_segment_before_it() {
        let points = [p(0.0, 0.0), p(102.4, 0.0), p(102.4, 204.8), p(204.8, 204.8)];
        let style = EdgeStyle {
            label_position: 0.75,
            ..EdgeStyle::default()
        };
        let place = label_anchor_with_segment(&edge("a", "b", &points), &points, &style);
        assert_eq!(place.dir, p(0.0, 204.8));
    }
}
