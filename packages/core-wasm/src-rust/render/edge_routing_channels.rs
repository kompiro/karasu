//! Routes a downward edge whose straight line crosses a card through the channel
//! above its target's row (`edge-routing-channels.ts`).

use super::band_routing::{RoutingCanvas, is_peripheral_edge};
use super::geometry::Point;
use super::layout_types::{LayoutEdge, LayoutNode, Nodes};

/// An edge whose route would be blocked too stays straight.
pub fn route_orthogonal_edges(canvas: &RoutingCanvas, edges: &mut [LayoutEdge], which: &[usize]) {
    for &at in which {
        let edge = &mut edges[at];
        if is_peripheral_edge(edge) || edge.is_routed() {
            continue;
        }
        let cards = [&edge.from, &edge.to].map(|id| canvas.nodes.get(id));
        let [Some(from), Some(to)] = cards else {
            continue;
        };
        if !is_downward_edge(edge, from, to) {
            continue;
        }
        let obstacles = canvas.obstacles.for_edge(edge);
        let (start, end) = (edge.from_point, edge.to_point);
        if !obstacles.segment_crosses(start, end) {
            continue;
        }
        let Some(y) = compute_channel_y(from, to, canvas.nodes) else {
            continue;
        };
        let path = [start, Point { y, ..start }, Point { y, ..end }, end];
        if obstacles.polyline_clear(&path) {
            edge.set_path(&path);
        }
    }
}

fn is_downward_edge(edge: &LayoutEdge, from: &LayoutNode, to: &LayoutNode) -> bool {
    let bottom = from.rect.bottom();
    bottom <= to.rect.y && edge.from_point.y >= bottom - 0.5 && edge.to_point.y <= to.rect.y + 0.5
}

/// The middle between the target's top and the lowest card above it.
fn compute_channel_y(from: &LayoutNode, to: &LayoutNode, nodes: &Nodes) -> Option<f64> {
    let upper = nodes
        .values()
        .filter(|node| node.id != from.id && node.id != to.id)
        .map(|node| node.rect.bottom())
        .filter(|&bottom| bottom <= to.rect.y)
        .fold(from.rect.bottom(), f64::max);
    (upper < to.rect.y).then_some((upper + to.rect.y) / 2.0)
}

#[cfg(test)]
mod tests {
    use super::super::band_routing::RoutingPhase;
    use super::super::edge_routing_lanes::NO_CHANNEL_LIMITS;
    use super::super::layout_types::samples::{edge, nodes, p, rect};
    use super::super::obstacle_index::ObstacleIndex;
    use super::*;

    #[test]
    fn goes_round_a_card_through_the_channel_above_the_target() {
        let nodes = nodes(&[
            ("a", rect(0.0, 0.0, 100.0, 40.0)),
            ("between", rect(80.0, 80.0, 100.0, 40.0)),
            ("b", rect(200.0, 160.0, 100.0, 40.0)),
        ]);
        let straight = edge("a", "b", &[p(50.0, 40.0), p(250.0, 160.0)]);
        let mut edges = [straight.clone(), straight];
        edges[1].cyclic = true;
        let canvas = RoutingCanvas {
            nodes: &nodes,
            expanded_frames: None,
            frames: &[],
            obstacles: &ObstacleIndex::build(&nodes, &[], None),
            ports: None,
            limits: NO_CHANNEL_LIMITS,
            phase: RoutingPhase::Canvas,
        };
        route_orthogonal_edges(&canvas, &mut edges, &[0, 1]);
        assert_eq!(edges[0].bends(), [p(50.0, 140.0), p(250.0, 140.0)]);
        assert!(!edges[1].is_routed());
    }
}
