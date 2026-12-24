//! Marks edges between the same two cards as a bundle, and moves apart those that
//! lie on each other (`edge-routing-bundles.ts`).

use super::band_routing::is_peripheral_edge;
use super::edge_routing_ports::detect_side;
use super::geometry::{Axis, Point, Rect};
use super::layout_types::{End, LayoutEdge};
use crate::ordered_map::OrderedMap;

const BUNDLE_GAP: f64 = 12.0;
/// Below this distance two points are at one place to the eye.
const COLOCATED_EPS: f64 = 0.5;

/// `rect_of` gives the box an edge end is on, by its id.
pub fn mark_parallel_bundles<'e>(
    edges: impl IntoIterator<Item = &'e mut LayoutEdge>,
    rect_of: impl Fn(&str) -> Option<Rect>,
) {
    let mut bundles: OrderedMap<(String, String), Vec<&mut LayoutEdge>> = OrderedMap::default();
    for edge in edges {
        let ends = (edge.from.clone(), edge.to.clone());
        bundles.or_default(ends).push(edge);
    }
    for (_, mut bundle) in bundles.into_entries() {
        let size = bundle.len();
        if size < 2 {
            continue;
        }
        // Asked before the first one moves, which would free the others.
        let paths: Vec<Vec<Point>> = bundle.iter().map(|edge| edge.path()).collect();
        for (i, edge) in bundle.iter_mut().enumerate() {
            edge.bundle_index = Some(i);
            edge.bundle_size = Some(size);
            let mut others = paths.iter().enumerate().filter(|&(other, _)| other != i);
            let is_stacked = others.any(|(_, other)| is_same_path(&paths[i], other));
            if is_peripheral_edge(edge) || is_stacked {
                let offset = (i as f64 - (size - 1) as f64 / 2.0) * BUNDLE_GAP;
                move_aside(edge, offset, &rect_of);
            }
        }
    }
}

/// Moves the whole edge square to its direction, or along the sides it ends on.
fn move_aside(edge: &mut LayoutEdge, offset: f64, rect_of: &impl Fn(&str) -> Option<Rect>) {
    let (from, to) = (edge.from_point, edge.to_point);
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    let length = dx.hypot(dy);
    if length == 0.0 {
        return;
    }
    let across = Point {
        x: -dy / length,
        y: dx / length,
    };
    let sign = |value: f64| if value < 0.0 { -1.0 } else { 1.0 };
    let (x, y) = match anchor_axis(edge, rect_of) {
        Some(Axis::X) => (sign(across.x), 0.0),
        Some(Axis::Y) => (0.0, sign(across.y)),
        None => (across.x, across.y),
    };
    edge.translate(x * offset, y * offset);
}

/// The axis both ends can slide on, where their sides agree.
fn anchor_axis(edge: &LayoutEdge, rect_of: &impl Fn(&str) -> Option<Rect>) -> Option<Axis> {
    let axis_at = |end| {
        let side = detect_side(edge.point(end), &rect_of(edge.id(end))?)?;
        Some(side.axis())
    };
    match (axis_at(End::From), axis_at(End::To)) {
        (Some(from), Some(to)) => (from == to).then_some(from),
        (from, to) => from.or(to),
    }
}

fn is_same_path(a: &[Point], b: &[Point]) -> bool {
    let is_same = |(p, q): (&Point, &Point)| {
        (p.x - q.x).abs() < COLOCATED_EPS && (p.y - q.y).abs() < COLOCATED_EPS
    };
    a.len() == b.len() && a.iter().zip(b).all(is_same)
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, p, rect};
    use super::*;

    #[test]
    fn stacked_edges_slide_along_the_sides_they_are_on() {
        let line = [p(50.0, 40.0), p(80.0, 100.0)];
        let mut edges = [edge("a", "b", &line), edge("a", "b", &line)];
        let cards = |id: &str| match id {
            "a" => Some(rect(0.0, 0.0, 100.0, 40.0)),
            _ => Some(rect(0.0, 100.0, 100.0, 40.0)),
        };
        mark_parallel_bundles(&mut edges, cards);
        let ends: Vec<Point> = edges.iter().map(|edge| edge.from_point).collect();
        assert_eq!(ends, [p(56.0, 40.0), p(44.0, 40.0)]);
        assert_eq!(
            (edges[1].bundle_index, edges[1].bundle_size),
            (Some(1), Some(2))
        );
    }

    #[test]
    fn edges_apart_are_marked_and_not_moved() {
        let mut edges = [
            edge("a", "b", &[p(0.0, 0.0), p(0.0, 9.0)]),
            edge("a", "b", &[p(5.0, 0.0), p(5.0, 9.0)]),
        ];
        mark_parallel_bundles(&mut edges, |_| None);
        assert_eq!(edges[0].from_point, p(0.0, 0.0));
        assert_eq!(edges[0].bundle_size, Some(2));
    }
}
