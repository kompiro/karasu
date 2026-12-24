//! The second run of the routing chain, for the ghost band's edges
//! (`band-phase.ts`).

use super::band_routing::{
    BandPass, BandRouting, RoutingCanvas, RoutingPhase, clear_held_ports, drop_routes_on_held,
    grow_around_band_routes, is_peripheral_edge, keep_beside_clear, shares_stretch,
};
use super::edge_routing_channels::route_orthogonal_edges;
use super::edge_routing_groups::{fan_out_gutter_ports, route_grouped_edges};
use super::edge_routing_gutter_lanes::distribute_gutter_lanes;
use super::edge_routing_lanes::{ChannelLimits, distribute_channel_lanes};
use super::edge_routing_ports::distribute_ports;
use super::frame_geometry::frame_pieces;
use super::geometry::{Point, Rect};
use super::layout_constants::GHOST_MARGIN;
use super::layout_edges::RoutingOptions;
use super::layout_types::{ContainerRect, LayoutEdge, Nodes};
use super::obstacle_index::ObstacleIndex;
use super::port_frame::seat_ports_on_outline;

/// Routes the band's edges around what the canvas's edges hold, then grows the
/// frame around the band to hold the routes.
pub fn route_band_edges(
    nodes: &mut Nodes,
    edges: &mut [LayoutEdge],
    group_frames: &[&ContainerRect],
    options: &RoutingOptions,
    limits: ChannelLimits,
    band: &mut BandRouting,
) {
    let phase = RoutingPhase::Band;
    let all = 0..edges.len();
    let occupants: Vec<usize> = all.filter(|&at| !is_peripheral_edge(&edges[at])).collect();
    let (moved, held): (Vec<usize>, Vec<usize>) =
        occupants.iter().partition(|&&at| phase.routes(&edges[at]));
    if moved.is_empty() {
        return;
    }
    // A title is a frame that no card is in.
    let title = |(i, &rect): (usize, &Rect)| ContainerRect {
        id: format!("title#{i}"),
        rect,
        ..ContainerRect::default()
    };
    let titles: Vec<ContainerRect> = band.titles.iter().enumerate().map(title).collect();
    let framed: Vec<&ContainerRect> = group_frames.iter().copied().chain(&band.frames).collect();
    let blocking: Vec<&ContainerRect> = framed.iter().copied().chain(&titles).collect();
    let outside: Vec<&ContainerRect> = framed.iter().copied().chain(&band.inner).collect();
    let obstacles = ObstacleIndex::build(nodes, &blocking, options.expanded_frames);
    let canvas = RoutingCanvas {
        nodes,
        expanded_frames: options.expanded_frames,
        frames: &outside,
        obstacles: &obstacles,
        ports: options.ports,
        limits,
        phase,
    };
    distribute_ports(&canvas, edges, &moved);
    clear_held_ports(nodes, edges, &moved, &held, &|_, _| true);
    route_orthogonal_edges(&canvas, edges, &moved);
    drop_routes_on_held(edges, &moved, &held);
    route_grouped_edges(&canvas, edges, &occupants, options.grouped);
    distribute_gutter_lanes(&canvas, edges, &occupants);
    fan_out_gutter_ports(&canvas, edges, &moved);

    // The borders of the frames the band's edges leave bound a channel, as rows do.
    let border = |rect: Rect, y: f64| Rect {
        y: y - 1.0,
        height: 2.0,
        ..rect
    };
    let borders = band
        .inner
        .iter()
        .flat_map(|frame| [frame.rect.y, frame.rect.bottom()].map(|y| border(frame.rect, y)));
    let pieces = framed.iter().flat_map(|frame| frame_pieces(frame)).copied();
    let bounding: Vec<Rect> = pieces
        .chain(borders)
        .chain(band.titles.iter().copied())
        .collect();
    distribute_channel_lanes(&canvas, edges, &occupants, &bounding);
    if let Some(ports) = options.ports {
        seat_ports_on_outline(nodes, edges, &moved, ports, &obstacles);
    }

    let is_sound = |edges: &[LayoutEdge], at: usize| {
        let edge = &edges[at];
        obstacles.for_edge(edge).polyline_clear(&edge.path())
            && !shares_stretch(edges, at, &occupants)
    };
    clear_held_ports(nodes, edges, &moved, &held, &is_sound);
    let left = band.inner.iter().chain(&band.frames);
    let left: Vec<Rect> = left.map(|frame| frame.rect).collect();
    let pass = BandPass {
        nodes,
        band: &moved,
        others: &occupants,
        frames: &left,
        accept: &is_sound,
    };
    pass.lift_off_borders(edges);
    let drawn: Vec<&LayoutEdge> = edges.iter().filter(|edge| !edge.band).collect();
    let labels = (options.labels)(nodes, &drawn);
    // A port may slide only where the outline is the box, off the card's chrome.
    let on_outline = |key: &str, at: Point| {
        let ports = options.ports.and_then(|ports| ports.get(key));
        ports.is_none_or(|ports| {
            let blocks = |r: &Rect| r.bounds().contains(at);
            ports.frame.is_none() && !ports.keep_outs.iter().any(blocks)
        })
    };
    pass.step_off_boxes(edges, &labels, &on_outline);

    if let Some(outer) = &mut band.outer {
        let before = outer.rect;
        grow_around_band_routes(&mut outer.rect, edges, &moved, GHOST_MARGIN);
        keep_beside_clear(before, outer.rect, &mut band.beside, nodes, edges);
    }
}
