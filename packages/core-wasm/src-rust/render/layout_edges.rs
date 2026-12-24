//! The chain of passes that routes the edges of a canvas (`layout-edges.ts`).

use super::band_phase::route_band_edges;
use super::band_routing::{BandRouting, RoutingCanvas, RoutingPhase};
use super::edge_routing_channels::route_orthogonal_edges;
use super::edge_routing_groups::{
    aggregate_group_source_trunks, aggregate_group_trunks, fan_out_gutter_ports,
    route_grouped_edges,
};
use super::edge_routing_gutter_lanes::distribute_gutter_lanes;
use super::edge_routing_lanes::{channel_limits_of, distribute_channel_lanes};
use super::edge_routing_ports::distribute_ports;
use super::frame_geometry::frame_pieces;
use super::geometry::Rect;
use super::layout_types::{ContainerRect, ExpandedFrames, LayoutEdge, Nodes};
use super::obstacle_index::ObstacleIndex;
use super::port_frame::{Ports, seat_ports_on_outline};

pub struct RoutingOptions<'a> {
    pub expanded_frames: Option<&'a ExpandedFrames>,
    /// Whether the canvas has a stack of group bands.
    pub grouped: bool,
    /// The ports of the cards; `None` where every outline is its box.
    pub ports: Option<&'a Ports>,
    /// The frame around every card, if there is one.
    pub enclosure: Option<Rect>,
    /// The boxes of the labels the canvas draws, given its routed edges.
    pub labels: &'a dyn Fn(&Nodes, &[&LayoutEdge]) -> Vec<Rect>,
}

/// Routes the edges in place, those of the ghost band after the others. A band
/// that grows also moves `band.outer`, and the cards and frames beside it.
pub fn run_routing_chain(
    nodes: &mut Nodes,
    edges: &mut [LayoutEdge],
    group_frames: &[ContainerRect],
    options: &RoutingOptions,
    band: &mut BandRouting,
) {
    let limits = channel_limits_of(options.enclosure.as_ref());
    let frames: Vec<&ContainerRect> = group_frames.iter().collect();
    let obstacles = ObstacleIndex::build(nodes, &frames, options.expanded_frames);
    let canvas = RoutingCanvas {
        nodes,
        expanded_frames: options.expanded_frames,
        frames: &frames,
        obstacles: &obstacles,
        ports: options.ports,
        limits,
        phase: RoutingPhase::Canvas,
    };
    let own: Vec<usize> = (0..edges.len()).filter(|&at| !edges[at].band).collect();
    distribute_ports(&canvas, edges, &own);
    route_orthogonal_edges(&canvas, edges, &own);
    route_grouped_edges(&canvas, edges, &own, options.grouped);
    if options.grouped {
        aggregate_group_trunks(&canvas, edges, &own);
        aggregate_group_source_trunks(&canvas, edges, &own);
    }
    distribute_gutter_lanes(&canvas, edges, &own);
    fan_out_gutter_ports(&canvas, edges, &own);
    let pieces: Vec<Rect> = group_frames
        .iter()
        .flat_map(frame_pieces)
        .copied()
        .collect();
    distribute_channel_lanes(&canvas, edges, &own, &pieces);
    if let Some(ports) = options.ports {
        seat_ports_on_outline(nodes, edges, &own, ports, &obstacles);
    }
    route_band_edges(nodes, edges, &frames, options, limits, band);
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, frame, nodes, p, rect};
    use super::*;

    fn options(labels: &dyn Fn(&Nodes, &[&LayoutEdge]) -> Vec<Rect>) -> RoutingOptions<'_> {
        RoutingOptions {
            expanded_frames: None,
            grouped: false,
            ports: None,
            enclosure: None,
            labels,
        }
    }

    #[test]
    fn a_clear_edge_stays_straight() {
        let mut nodes = nodes(&[
            ("a", rect(0.0, 0.0, 100.0, 40.0)),
            ("b", rect(0.0, 100.0, 100.0, 40.0)),
        ]);
        let mut edges = [edge("a", "b", &[p(50.0, 40.0), p(50.0, 100.0)])];
        let before = edges[0].path();
        let mut band = BandRouting::default();
        run_routing_chain(
            &mut nodes,
            &mut edges,
            &[],
            &options(&|_, _| Vec::new()),
            &mut band,
        );
        assert_eq!(edges[0].path(), before);
    }

    #[test]
    fn a_band_edge_is_routed_off_the_labels_and_grows_the_frame_around_it() {
        let mut nodes = nodes(&[
            ("a", rect(0.0, 0.0, 100.0, 40.0)),
            ("ghost", rect(0.0, 200.0, 100.0, 40.0)),
        ]);
        let mut edges = [edge("a", "ghost", &[p(50.0, 40.0), p(50.0, 200.0)])];
        (edges[0].band, edges[0].ghost) = (true, true);
        let mut band = BandRouting {
            outer: Some(frame("outer", rect(20.0, 0.0, 60.0, 210.0))),
            ..BandRouting::default()
        };
        run_routing_chain(
            &mut nodes,
            &mut edges,
            &[],
            &options(&|_, _| Vec::new()),
            &mut band,
        );
        let outer = band.outer.unwrap().rect;
        assert_eq!(outer, rect(20.0, 0.0, 60.0, 230.0));
    }
}
