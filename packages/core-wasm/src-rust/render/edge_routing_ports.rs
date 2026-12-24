//! Spreads the ends of edges along the sides of their cards
//! (`edge-routing-ports.ts`).

use super::band_routing::{RoutingCanvas, is_peripheral_edge};
use super::geometry::{Point, Rect, by_value};
use super::layout_types::{End, LayoutEdge};
use super::port_frame::{Side, port_point};
use crate::ordered_map::OrderedMap;

const SIDE_EPS: f64 = 0.5;

pub fn distribute_ports(canvas: &RoutingCanvas, edges: &mut [LayoutEdge], which: &[usize]) {
    // The ends of edges on each side of each card.
    let mut groups: OrderedMap<(String, Side), Vec<(usize, End)>> = OrderedMap::default();
    for &at in which {
        let edge = &edges[at];
        if is_peripheral_edge(edge) {
            continue;
        }
        let cards = [&edge.from, &edge.to].map(|id| canvas.nodes.get(id));
        let [Some(from), Some(to)] = cards else {
            continue;
        };
        for (end, node) in [(End::From, from), (End::To, to)] {
            if let Some(side) = detect_side(edge.point(end), &node.rect) {
                let group = groups.or_default((edge.id(end).to_string(), side));
                group.push((at, end));
            }
        }
    }

    for ((id, side), mut anchors) in groups.into_entries() {
        let Some(node) = canvas.nodes.get(&id) else {
            continue;
        };
        let ports = canvas.ports.and_then(|ports| ports.get(&id));
        // A lone edge on a plain rectangle is where it belongs.
        if anchors.len() < 2 && ports.is_none() {
            continue;
        }
        sort_by_opposite_direction(&mut anchors, edges, side);
        let frame = ports.and_then(|ports| ports.frame.as_ref());
        // A lone port is not moved for a keep-out: that would slant its edge.
        let keep_outs = match ports {
            Some(ports) if anchors.len() > 1 => &ports.keep_outs[..],
            _ => &[],
        };
        let slots = (anchors.len() + 1) as f64;
        for (i, (at, end)) in anchors.into_iter().enumerate() {
            let t = (i + 1) as f64 / slots;
            edges[at].set_point(end, port_point(&node.rect, side, t, frame, keep_outs));
        }
    }
}

/// The side a point is on; the top or the bottom for a corner.
pub fn detect_side(point: Point, rect: &Rect) -> Option<Side> {
    [Side::Top, Side::Bottom, Side::Left, Side::Right]
        .into_iter()
        .find(|side| {
            let axis = side.axis();
            (point.on(axis.other()) - side.border(rect)).abs() < SIDE_EPS
                && point.on(axis) >= rect.start(axis) - SIDE_EPS
                && point.on(axis) <= rect.end(axis) + SIDE_EPS
        })
}

/// Orders the ends by where the other end is, so that the edges do not cross.
fn sort_by_opposite_direction(anchors: &mut [(usize, End)], edges: &[LayoutEdge], side: Side) {
    let axis = side.axis();
    let opposite = |&(at, end): &(usize, End)| match end {
        End::From => edges[at].to_point,
        End::To => edges[at].from_point,
    };
    anchors.sort_by(|a, b| {
        let (a, b) = (opposite(a), opposite(b));
        by_value(a.on(axis), b.on(axis)).then(by_value(a.on(axis.other()), b.on(axis.other())))
    });
}

#[cfg(test)]
mod tests {
    use super::super::band_routing::RoutingPhase;
    use super::super::edge_routing_lanes::NO_CHANNEL_LIMITS;
    use super::super::layout_types::samples::{edge, nodes, p, rect};
    use super::super::obstacle_index::ObstacleIndex;
    use super::*;

    #[test]
    fn a_fan_is_spread_in_the_order_of_its_targets() {
        let nodes = nodes(&[
            ("hub", rect(0.0, 0.0, 90.0, 40.0)),
            ("l", rect(-100.0, 100.0, 90.0, 40.0)),
            ("r", rect(100.0, 100.0, 90.0, 40.0)),
        ]);
        let mut edges = [
            edge("hub", "r", &[p(45.0, 40.0), p(145.0, 100.0)]),
            edge("hub", "l", &[p(45.0, 40.0), p(-55.0, 100.0)]),
        ];
        let canvas = RoutingCanvas {
            nodes: &nodes,
            expanded_frames: None,
            frames: &[],
            obstacles: &ObstacleIndex::build(&nodes, &[], None),
            ports: None,
            limits: NO_CHANNEL_LIMITS,
            phase: RoutingPhase::Canvas,
        };
        distribute_ports(&canvas, &mut edges, &[0, 1]);
        assert_eq!(edges[0].from_point, p(60.0, 40.0));
        assert_eq!(edges[1].from_point, p(30.0, 40.0));
        assert_eq!(edges[0].to_point, p(145.0, 100.0));
    }

    #[test]
    fn a_corner_is_on_the_top_or_the_bottom() {
        let card = rect(0.0, 0.0, 10.0, 10.0);
        assert_eq!(detect_side(p(0.0, 10.0), &card), Some(Side::Bottom));
        assert_eq!(detect_side(p(0.0, 5.0), &card), Some(Side::Left));
        assert_eq!(detect_side(p(12.0, 0.0), &card), None);
    }
}
