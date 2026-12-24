//! Where on a side an edge may touch a card, and how deep the outline is there
//! (`port-frame.ts`).

use serde::Deserialize;

use super::band_routing::is_peripheral_edge;
use super::geometry::{Axis, EPS, Point, Rect};
use super::layout_types::{End, LayoutEdge, Nodes, path_through};
use super::obstacle_index::{ObstacleIndex, ObstacleQuery};
use super::shapes::ShapePortFrame;
use crate::ordered_map::OrderedMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Side {
    Top,
    Bottom,
    Left,
    Right,
}

impl Side {
    /// The axis the side runs along.
    pub fn axis(self) -> Axis {
        match self {
            Self::Top | Self::Bottom => Axis::X,
            Self::Left | Self::Right => Axis::Y,
        }
    }

    /// Whether this is the side the box starts at: its top or its left.
    fn is_start(self) -> bool {
        matches!(self, Self::Top | Self::Left)
    }

    /// Where the side is, on the axis across it.
    pub fn border(self, rect: &Rect) -> f64 {
        let across = self.axis().other();
        if self.is_start() {
            rect.start(across)
        } else {
            rect.end(across)
        }
    }
}

/// A part of a side, in fractions of its length.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct Span {
    pub from: f64,
    pub to: f64,
}

const FULL_SIDE: Span = Span { from: 0.0, to: 1.0 };

/// What the outline of a card offers an edge.
#[derive(Clone, Debug)]
pub struct NodePorts {
    /// `None` where the outline is the box.
    pub frame: Option<ShapePortFrame>,
    /// What the card draws on itself and an edge should keep off.
    pub keep_outs: Vec<Rect>,
}

/// The ports of the cards that have any, by the card's key in `Nodes`.
pub type Ports = OrderedMap<String, NodePorts>;

/// The part of a side that `keep_out` blocks. A box in one half of the card
/// blocks nothing on the side at the other half.
fn keep_out_span(rect: &Rect, side: Side, keep_out: &Rect) -> Option<Span> {
    let axis = side.axis();
    let across = axis.other();
    let length = rect.length(axis);
    if length <= 0.0 {
        return None;
    }
    let (centre, middle) = (keep_out.centre().on(across), rect.centre().on(across));
    let near = if side.is_start() {
        centre < middle
    } else {
        centre > middle
    };
    let start = rect.start(axis);
    let from = (keep_out.start(axis) - start) / length;
    let to = (keep_out.end(axis) - start) / length;
    (near && to > 0.0 && from < 1.0).then_some(Span {
        from: from.max(0.0),
        to: to.min(1.0),
    })
}

fn subtract_spans(spans: &[Span], blocked: &[Span]) -> Vec<Span> {
    let mut left = spans.to_vec();
    for cut in blocked {
        let mut next = Vec::new();
        for span in left {
            if cut.to <= span.from || cut.from >= span.to {
                next.push(span);
                continue;
            }
            if cut.from > span.from {
                next.push(Span {
                    from: span.from,
                    to: cut.from,
                });
            }
            if cut.to < span.to {
                next.push(Span {
                    from: cut.to,
                    to: span.to,
                });
            }
        }
        left = next;
    }
    left
}

/// Where on a side an edge may attach: what the outline covers without the
/// keep-outs, or with them when nothing else is left.
pub fn attachable_spans(
    rect: &Rect,
    side: Side,
    frame: Option<&ShapePortFrame>,
    keep_outs: &[Rect],
) -> Vec<Span> {
    let covered = frame.map_or(&[FULL_SIDE][..], |frame| &frame.side(side).spans);
    let blocked: Vec<Span> = keep_outs
        .iter()
        .filter_map(|keep_out| keep_out_span(rect, side, keep_out))
        .collect();
    let left = subtract_spans(covered, &blocked);
    if left.is_empty() {
        covered.to_vec()
    } else {
        left
    }
}

/// Maps `t`, a position on a whole side, onto the spans in proportion to their
/// lengths, so that ports keep their order and their relative distances.
pub fn map_to_spans(spans: &[Span], t: f64) -> f64 {
    let (Some(first), Some(last)) = (spans.first(), spans.last()) else {
        return t;
    };
    let total: f64 = spans.iter().map(|span| span.to - span.from).sum();
    if total <= 0.0 {
        return first.from;
    }
    let mut remaining = t.clamp(0.0, 1.0) * total;
    for span in spans {
        let length = span.to - span.from;
        if remaining <= length {
            return span.from + remaining;
        }
        remaining -= length;
    }
    last.to
}

/// How deep the outline is at a position along a side; 0 outside the spans it
/// covers, where a curve says nothing useful.
fn depth_at(frame: Option<&ShapePortFrame>, side: Side, along: f64) -> f64 {
    let Some(ports) = frame.map(|frame| frame.side(side)) else {
        return 0.0;
    };
    let covers = |span: &Span| along >= span.from - 1e-9 && along <= span.to + 1e-9;
    if ports.spans.iter().any(covers) {
        ports.depth.at(along)
    } else {
        0.0
    }
}

/// `point` put `depth` inside the box, straight in from the side.
fn move_inward(point: Point, rect: &Rect, side: Side, depth: f64) -> Point {
    let inward = if side.is_start() { depth } else { -depth };
    point.with(side.axis().other(), side.border(rect) + inward)
}

/// The port at the fraction `t` of a side, on the outline.
pub fn port_point(
    rect: &Rect,
    side: Side,
    t: f64,
    frame: Option<&ShapePortFrame>,
    keep_outs: &[Rect],
) -> Point {
    let axis = side.axis();
    let along = map_to_spans(&attachable_spans(rect, side, frame, keep_outs), t);
    let at = rect.start(axis) + rect.length(axis) * along;
    let on_side = Point { x: 0.0, y: 0.0 }.with(axis, at);
    move_inward(on_side, rect, side, depth_at(frame, side, along))
}

/// Puts every end on the outline of its card once the routes are settled: always
/// inward, and along the side only where the route stays clear.
pub fn seat_ports_on_outline(
    nodes: &Nodes,
    edges: &mut [LayoutEdge],
    which: &[usize],
    ports: &Ports,
    obstacles: &ObstacleIndex,
) {
    for &at in which {
        let edge = &mut edges[at];
        if is_peripheral_edge(edge) {
            // Only a ghost that shows a node has that node's shape.
            let card = |id: &str| {
                let node = nodes.get(id).filter(|node| node.source_path.is_some())?;
                Some((&node.rect, ports.get(id)?))
            };
            let cards = [card(&edge.from), card(&edge.to)];
            seat_straight_ends(edge, cards);
            continue;
        }
        let obstacles = obstacles.for_edge(edge);
        for end in [End::From, End::To] {
            let id = edge.id(end);
            if let (Some(node), Some(ports)) = (nodes.get(id), ports.get(id)) {
                seat_endpoint(edge, end, &node.rect, ports, &obstacles);
            }
        }
    }
}

fn seat_endpoint(
    edge: &mut LayoutEdge,
    end: End,
    rect: &Rect,
    ports: &NodePorts,
    obstacles: &ObstacleQuery,
) {
    let Some(side) = side_of(edge.point(end), rect) else {
        return;
    };
    let axis = side.axis();
    let length = rect.length(axis);
    if length <= 0.0 {
        return;
    }
    let along = (edge.point(end).on(axis) - rect.start(axis)) / length;
    let frame = ports.frame.as_ref();
    // The outline is worth tilting a straight edge for, the keep-outs are not.
    let goals = [(&ports.keep_outs[..], false), (&[][..], true)];
    let slide = goals.into_iter().find_map(|(keep_outs, allow_tilt)| {
        let target = nearest_in_spans(&attachable_spans(rect, side, frame, keep_outs), along);
        let delta = (target - along) * length;
        if delta.abs() < EPS {
            return Some((along, None));
        }
        let path = plan_slide(edge, end, axis, delta, obstacles, allow_tilt)?;
        Some((target, Some(path)))
    });
    let along = slide.as_ref().map_or(along, |(target, _)| *target);
    if let Some((_, Some(path))) = slide {
        for (index, point) in path.into_iter().enumerate() {
            edge.set_path_point(index, point);
        }
    }
    let depth = depth_at(frame, side, along);
    edge.set_point(end, move_inward(edge.point(end), rect, side, depth));
}

/// Puts the ends of a line that no pass routes on the outlines of their cards.
/// They are at the middle of a side, so they only move inward.
pub fn seat_straight_ends(edge: &mut LayoutEdge, cards: [Option<(&Rect, &NodePorts)>; 2]) {
    for (card, end) in cards.into_iter().zip([End::From, End::To]) {
        let Some((rect, ports)) = card else { continue };
        if let Some(side) = side_of(edge.point(end), rect) {
            let depth = depth_at(ports.frame.as_ref(), side, 0.5);
            edge.set_point(end, move_inward(edge.point(end), rect, side, depth));
        }
    }
}

/// The path of the edge with one end moved by `delta` along its side, and the
/// bend next to it moved along. `None` when the segment between them is not
/// square to the side, when the path is blocked, and for a straight edge, which
/// would tilt, unless `allow_tilt`.
fn plan_slide(
    edge: &LayoutEdge,
    end: End,
    axis: Axis,
    delta: f64,
    obstacles: &ObstacleQuery,
    allow_tilt: bool,
) -> Option<Vec<Point>> {
    let moved = |p: Point| p.with(axis, p.on(axis) + delta);
    let mut ends = [edge.from_point, edge.to_point];
    let mut bends = edge.bends().to_vec();
    let (own, next) = match end {
        End::From => (0, bends.first_mut()),
        End::To => (1, bends.last_mut()),
    };
    match next {
        None if !allow_tilt => return None,
        None => {}
        Some(bend) => {
            if (bend.on(axis) - ends[own].on(axis)).abs() > EPS {
                return None;
            }
            *bend = moved(*bend);
        }
    }
    ends[own] = moved(ends[own]);
    let path = path_through(ends[0], &bends, ends[1]);
    obstacles.polyline_clear(&path).then_some(path)
}

/// `along` where it is in a span, else the nearest end of one.
fn nearest_in_spans(spans: &[Span], along: f64) -> f64 {
    let mut best = along;
    let mut best_distance = f64::INFINITY;
    for span in spans {
        if along >= span.from && along <= span.to {
            return along;
        }
        for end in [span.from, span.to] {
            let distance = (end - along).abs();
            if distance < best_distance {
                best_distance = distance;
                best = end;
            }
        }
    }
    best
}

/// The side whose line a point is on, whether or not it is between its corners.
pub fn side_of(point: Point, rect: &Rect) -> Option<Side> {
    [Side::Top, Side::Bottom, Side::Left, Side::Right]
        .into_iter()
        .find(|side| (point.on(side.axis().other()) - side.border(rect)).abs() < 0.5)
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, nodes, p, rect};
    use super::super::shapes::shape_port_frame;
    use super::*;

    const CARD: Rect = Rect {
        x: 0.0,
        y: 0.0,
        width: 100.0,
        height: 50.0,
    };

    #[test]
    fn a_corner_chip_blocks_the_near_sides_only() {
        let chip = [rect(80.0, 0.0, 20.0, 10.0)];
        let spans = |side| attachable_spans(&CARD, side, None, &chip);
        assert_eq!(spans(Side::Top), [Span { from: 0.0, to: 0.8 }]);
        assert_eq!(spans(Side::Right), [Span { from: 0.2, to: 1.0 }]);
        assert_eq!(spans(Side::Bottom), [FULL_SIDE]);
        // One that blocks the whole side is ignored.
        let lid = [rect(-5.0, 0.0, 200.0, 5.0)];
        assert_eq!(attachable_spans(&CARD, Side::Top, None, &lid), [FULL_SIDE]);
    }

    #[test]
    fn spreads_over_the_spans_in_proportion() {
        let spans = [
            Span {
                from: 0.0,
                to: 0.25,
            },
            Span {
                from: 0.75,
                to: 1.0,
            },
        ];
        assert_eq!(map_to_spans(&spans, 0.25), 0.125);
        assert_eq!(map_to_spans(&spans, 0.75), 0.875);
        let middle = port_point(&CARD, Side::Bottom, 0.5, None, &[]);
        assert_eq!(middle, p(50.0, 50.0));
    }

    #[test]
    fn a_port_slides_with_the_bend_next_to_it() {
        let nodes = nodes(&[("a", CARD)]);
        let ports: Ports = [(
            "a".to_string(),
            NodePorts {
                frame: shape_port_frame("hexagon", 100.0, 50.0),
                keep_outs: Vec::new(),
            },
        )]
        .into_iter()
        .collect();
        let index = ObstacleIndex::build(&nodes, &[], None);
        let route = [p(10.0, 50.0), p(10.0, 80.0), p(200.0, 80.0), p(200.0, 90.0)];
        let mut edges = [edge("a", "b", &route)];
        seat_ports_on_outline(&nodes, &mut edges, &[0], &ports, &index);
        assert_eq!(
            edges[0].path()[..3],
            [p(20.0, 50.0), p(20.0, 80.0), p(200.0, 80.0)]
        );
    }
}
