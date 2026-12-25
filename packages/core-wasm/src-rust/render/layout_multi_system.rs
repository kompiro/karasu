//! Lays out the root view with several systems: a frame for each, side by side
//! (`layout-multi-system.ts`).

use std::borrow::Cow;
use std::collections::HashSet;

use super::band_routing::BandRouting;
use super::card_edge::canvas_edges_of;
use super::card_placement::CardPlacement;
use super::category_collapse::collapse_categories;
use super::collapse_stub::Remap;
use super::cross_system_edges::{CrossSystemRemap, card_key, with_child_anchored_edges};
use super::edge_points::{EdgeAnchors, listed_domain_edges};
use super::edge_routing_bundles::mark_parallel_bundles;
use super::external_columns::{SideColumns, place_external_services_on_sides};
use super::geometry::{Bounds, Rect};
use super::group_frames::{DegradedMembership, GroupFrames};
use super::group_labels::CanvasGroupLabels;
use super::layer_assignment::{Layers, compute_layers};
use super::layout_constants::{CONTAINER_LABEL_HEIGHT, CONTAINER_PADDING, GHOST_MARGIN};
use super::layout_edges::{RoutingOptions, run_routing_chain};
use super::layout_geometry::{compute_total_dimensions, nest_frame, normalize_coordinates};
use super::layout_grouping::{
    CanvasAxis, CanvasScope, GroupedCanvas, GroupingInput, canvas_layout_hints,
    canvas_membership_for, collapse_and_assign_group_layers, container_grid_hint, overlay_states,
};
use super::layout_measure::CardMaker;
use super::layout_options::{DiffStates, LayoutOptions, Membership};
use super::layout_result::LayoutResult;
use super::layout_types::{ContainerRect, LayoutEdge, Nodes};
use crate::view::model::{Card, EdgeAt, KrsNode, Model, NodeAt};
use crate::view::view_slice::{EdgeDetails, ViewSlice};

/// The id of the frame around what belongs to no system.
pub const UNASSIGNED: &str = "__unassigned__";

/// The key of the edges of a frame in the slice. A second system of the same id is
/// a frame of its own.
fn system_frame_key(model: &Model, systems: &[NodeAt], index: usize) -> String {
    let id = &model[systems[index]].id;
    let before = systems[..index]
        .iter()
        .filter(|&&at| model[at].id == *id)
        .count();
    match before {
        0 => id.clone(),
        _ => card_key(id, &before.to_string()),
    }
}

pub fn layout_multiple_systems(
    view: &ViewSlice,
    maker: &CardMaker,
    width_budget: f64,
) -> LayoutResult {
    let options = maker.options;
    let model = options.model;
    let mut out = LayoutResult::default();
    let mut remap = CrossSystemRemap::new(view, model);
    let mut x = CONTAINER_PADDING;
    for index in 0..view.systems.len() {
        let frame = SystemFrame::new(view, options, index, &mut remap);
        let laid_out = frame.lay_out(maker, width_budget, x, &mut out);
        // The next system starts where the routes of this one end.
        x = laid_out.right + GHOST_MARGIN * 3.0;
        for (id, node) in laid_out.nodes.into_entries() {
            out.nodes.set(card_key(&frame.system.id, &id), node);
        }
        out.edges.extend(laid_out.edges);
    }

    let ports = options.ports_of(&out.nodes);
    let crossing = remap.layout_cross_system_edges(&out.nodes, ports.as_ref());
    out.edges.extend(crossing);
    normalize_coordinates(&mut out.containers, &mut out.nodes, &mut out.edges);
    let node_gap = options.display_mode.gaps().node;
    (out.width, out.height) =
        compute_total_dimensions(&out.containers, &out.nodes, &out.edges, node_gap);
    out
}

/// The canvas of one system.
struct SystemFrame<'a> {
    options: &'a LayoutOptions<'a>,
    system: &'a KrsNode,
    /// The cards before any was folded.
    nodes: Vec<&'a KrsNode>,
    scope: CanvasScope<'a>,
    grouped: GroupedCanvas<'a>,
    membership: Option<Membership>,
    /// The diff states of this frame's edges: an edge of another system may have
    /// the same key.
    diff_states: Option<DiffStates>,
    folded_states: DiffStates,
    details: Option<&'a EdgeDetails>,
}

struct LaidOutSystem {
    nodes: Nodes,
    edges: Vec<LayoutEdge>,
    /// How far the frame and its routes reach.
    right: f64,
}

impl<'a> SystemFrame<'a> {
    fn new(
        view: &'a ViewSlice,
        options: &'a LayoutOptions<'a>,
        index: usize,
        remap: &mut CrossSystemRemap<'a>,
    ) -> Self {
        let (model, render) = (options.model, options.render);
        let at = view.systems[index];
        let system = &model[at];
        // Those that belong to no system are in the slice's own list.
        let is_first = index == 0;
        let nodes = if is_first {
            &view.child_nodes
        } else {
            &system.children
        };
        let nodes: Vec<&KrsNode> = nodes.iter().map(|&at| &model[at]).collect();
        let frame_key = system_frame_key(model, &view.systems, index);
        let frame = view
            .system_edges
            .as_ref()
            .and_then(|frames| frames.get(&frame_key));
        let paths = remap.claim_frame_paths(at);
        let own: Vec<EdgeAt> = match frame {
            Some(frame) => frame.edges.clone(),
            None => with_child_anchored_edges(model, system),
        };
        let edges = canvas_edges_of(model, &own, &paths);
        let shared = render.edge_diff_state.as_ref();
        let own_states = frame.and_then(|frame| frame.edge_diff_state.as_ref());
        let path_states = path_diff_states(model, &paths, shared);
        let diff_states = overlay_states(own_states.or(shared), &path_states);
        let diff_states = diff_states.map(Cow::into_owned);
        let cards: Vec<Card> = nodes.iter().map(|&node| Card::Borrowed(node)).collect();
        let folded = collapse_categories(
            cards,
            edges,
            render.collapsed_categories(),
            Some(&system.id),
            diff_states.as_ref(),
        );
        let mut folded_states = folded.edge_diff_state.clone();

        let path = match system.id.as_str() {
            UNASSIGNED => Vec::new(),
            id => vec![id],
        };
        let expanded = if is_first {
            &view.expanded_frames[..]
        } else {
            &[]
        };
        let scope = CanvasScope::new(path, expanded);
        let membership = canvas_membership_for(&scope, render);
        let axis = CanvasAxis::resolve(membership.as_ref(), &folded.nodes, options, &scope);
        let grouped = axis.group_index.and_then(|group_index| {
            let states = overlay_states(diff_states.as_ref(), &folded.edge_diff_state);
            let input = GroupingInput {
                group_index,
                band_order: axis.band_order.as_deref(),
                membership: membership.as_ref(),
                collapsed: render.collapsed_groups(),
                diff_states: states.as_deref(),
                stub_scope: Some(&system.id),
            };
            let (nodes, edges) = (folded.nodes.clone(), folded.edges.clone());
            let grouped = collapse_and_assign_group_layers(nodes, edges, input);
            grouped.layers.is_some().then_some(grouped)
        });
        let categories = folded.stubs.clone();
        let mut grouped = grouped.unwrap_or_else(|| GroupedCanvas::ungrouped(folded));
        for (key, state) in grouped.canvas.edge_diff_state.entries() {
            folded_states.set(key.clone(), state.clone());
        }
        let stubs = match grouped.layers {
            Some(_) => vec![categories, std::mem::take(&mut grouped.canvas.stubs)],
            None => vec![categories],
        };
        remap.record_system_folds(&system.id, nodes.iter().copied(), &Remap(stubs));
        Self {
            options,
            system,
            nodes,
            scope,
            grouped,
            membership,
            diff_states,
            folded_states,
            details: frame.map(|frame| &frame.implicit_edge_details),
        }
    }

    /// Places the system from `x` on. Its frames go to `out`, with what else the
    /// systems are asked for together.
    fn lay_out(
        &self,
        maker: &CardMaker,
        width_budget: f64,
        x: f64,
        out: &mut LayoutResult,
    ) -> LaidOutSystem {
        let (options, system) = (self.options, self.system);
        let canvas = &self.grouped.canvas;
        let layers = self.grouped.layers.as_ref();
        let own_layers = layers.map(|grouped| grouped.layers.clone());
        let (rows, forced) = compute_layers(
            &canvas.nodes,
            &canvas.edges,
            own_layers,
            &options.directions,
        );
        let hints = canvas_layout_hints(options.styles, self.nodes.iter().copied(), &self.scope);
        let placement = CardPlacement {
            maker,
            scope: &self.scope,
            nodes: &canvas.nodes,
            edges: &canvas.edges,
            layers: &rows,
            forced,
            grouped: layers,
            hints: &hints,
            grid_hint: container_grid_hint(options.styles, &system.id, &[&system.id]),
            width_budget,
            row_gaps: None,
            column_gaps: None,
        };
        let (mut nodes, placed) = placement.place();
        out.width_bound |= placed.width_bound;
        for (key, state) in self.folded_states.entries() {
            out.folded_edge_diff_state.set(key.clone(), state.clone());
        }

        let y = CONTAINER_PADDING;
        for node in nodes.values_mut() {
            node.rect
                .translate(x + CONTAINER_PADDING / 2.0, y + CONTAINER_LABEL_HEIGHT);
        }
        let height = placed.height + CONTAINER_LABEL_HEIGHT + CONTAINER_PADDING;
        let frame = Rect {
            x,
            y,
            width: (placed.width + CONTAINER_PADDING).max(200.0),
            height: height.max(100.0),
        };
        let frame_at = out.containers.len();
        let path = vec![system.id.clone()];
        out.containers.push(nest_frame(system, path, frame, false));
        let (group_frames, degraded) = self.group_frames(&mut nodes);
        out.containers.extend(group_frames);
        out.degraded_memberships.extend(degraded);
        let sides = match layers {
            Some(_) => SideColumns::new(),
            None => place_external_services_on_sides(
                canvas.nodes.iter().map(|card| &**card),
                &HashSet::from([system.id.as_str()]),
                &mut nodes,
                &mut out.containers,
                &canvas.edges,
                &hints,
            ),
        };

        let mut edges = self.edges_of(&nodes, &rows, &sides);
        let frames = &mut out.containers[frame_at..];
        let ports = options.ports_of(&nodes);
        let routing = RoutingOptions {
            expanded_frames: None,
            grouped: layers.is_some(),
            ports: ports.as_ref(),
            enclosure: None,
            labels: &|_, _| Vec::new(),
        };
        let mut band = BandRouting::default();
        run_routing_chain(&mut nodes, &mut edges, &frames[1..], &routing, &mut band);
        slide_right_of(x, &mut nodes, &mut edges, frames);
        let routes = Bounds::around(edges.iter().flat_map(LayoutEdge::path));
        let frame = frames[0].rect;
        let right = (x.max(frame.x) + frame.width).max(routes.max_x);
        mark_parallel_bundles(&mut edges, |id| nodes.get(id).map(|node| node.rect));
        LaidOutSystem {
            nodes,
            edges,
            right,
        }
    }

    fn group_frames(&self, nodes: &mut Nodes) -> (Vec<ContainerRect>, Vec<DegradedMembership>) {
        let Some(layers) = &self.grouped.layers else {
            return (Vec::new(), Vec::new());
        };
        let render = self.options.render;
        let labels = render.group_labels.as_ref();
        let labels = labels.map(|labels| CanvasGroupLabels::at(labels, &[&self.system.id]));
        let frames = GroupFrames {
            order: &layers.group_order,
            group_of: &|id| self.grouped.groups.of(id),
            label_of: &|group| labels?.get(group),
            axis: render.group_by,
            reach: self.membership.as_ref(),
            hue_order: render
                .declared_group_order
                .as_ref()
                .unwrap_or(&layers.group_order),
        };
        let (built, degraded) = frames.build(nodes);
        frames.mark_degraded(&degraded, nodes);
        (built, degraded)
    }

    fn edges_of(&self, nodes: &Nodes, layers: &Layers, sides: &SideColumns) -> Vec<LayoutEdge> {
        let anchors = EdgeAnchors {
            nodes,
            layers,
            sides,
            expanded_frames: None,
        };
        let system = &self.system.id;
        let edges = self.grouped.canvas.edges.iter().filter_map(|edge| {
            let mut drawn = anchors.compute_edge_points(edge)?;
            let detail = &mut drawn.detail;
            detail.domain_edges = self
                .details
                .and_then(|details| listed_domain_edges(details, edge));
            // The keys are not unique across frames, so the state is on the edge.
            let states = self.diff_states.as_ref();
            let state = states.and_then(|states| edge.diff_identity().state_in(states));
            detail.diff_state = state.map(String::from);
            detail.from_key = Some(card_key(system, &edge.from));
            detail.to_key = Some(card_key(system, &edge.to));
            Some(drawn)
        });
        edges.collect()
    }
}

/// The states of the edges into the content of a card. A frame's own map has none
/// of them.
fn path_diff_states(model: &Model, paths: &[EdgeAt], states: Option<&DiffStates>) -> DiffStates {
    let keys = paths
        .iter()
        .flat_map(|&at| model[at].diff_identity().keys());
    let known = keys.filter_map(|key| {
        let state = states?.get(&key)?.clone();
        Some((key, state))
    });
    known.collect()
}

/// Moves a system whose routes run left of `x`, where the one before it may have
/// its own.
fn slide_right_of(
    x: f64,
    nodes: &mut Nodes,
    edges: &mut [LayoutEdge],
    frames: &mut [ContainerRect],
) {
    let routes = Bounds::around(edges.iter().flat_map(LayoutEdge::path));
    let dx = x - routes.min_x;
    if dx <= 0.0 {
        return;
    }
    for node in nodes.values_mut() {
        node.rect.x += dx;
    }
    for frame in frames {
        frame.translate(dx, 0.0);
    }
    for edge in edges {
        edge.translate(dx, 0.0);
    }
}
