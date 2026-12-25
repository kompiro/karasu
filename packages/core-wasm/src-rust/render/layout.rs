//! Lays out what a view shows (`layout.ts`): places the cards at the width that
//! gives the best page, routes the edges, and places once more with the room the
//! routes and the labels lacked.

use std::collections::{HashMap, HashSet};

use super::aspect_search::{CanvasSize, search_width_budget};
use super::band_reservations::band_gap_reservations;
use super::band_routing::BandRouting;
use super::canvas_grouping::{CanvasGrouping, prepare_canvas_grouping};
use super::card_placement::CardPlacement;
use super::edge_labels::{LabelledCanvas, drawn_label_boxes_of};
use super::edge_points::{EdgeAnchors, compute_layout_edges};
use super::edge_routing_bundles::mark_parallel_bundles;
use super::external_columns::{SideColumns, place_external_services_on_sides};
use super::facet_overlay::fold_facet_membership;
use super::geometry::Rect;
use super::ghost_band::{BandGaps, GhostBandRun};
use super::ghost_layout::{
    place_caller_ghost_systems, place_ghost_bands, place_ghost_users, place_outgoing_ghost_systems,
};
use super::group_frames::{DegradedMembership, GroupFrames};
use super::group_labels::CanvasGroupLabels;
use super::inherited_annotations::build_inherited_annotations;
use super::label_room::{LabelRoomInput, choose_label_room};
use super::layer_assignment::{Layers, compute_layers};
use super::layer_layout_logics::{ColumnGaps, RowGaps};
use super::layout_constants::CONTAINER_PADDING;
use super::layout_edges::{RoutingOptions, run_routing_chain};
use super::layout_geometry::{
    build_containers_for_empty, compute_total_dimensions, nest_containers, normalize_coordinates,
};
use super::layout_grouping::{
    CanvasScope, canvas_layout_hints, canvas_membership_for, container_grid_hint,
};
use super::layout_measure::CardMaker;
use super::layout_multi_system::{UNASSIGNED, layout_multiple_systems};
use super::layout_options::{LayoutOptions, Membership};
use super::layout_reservations::{
    FrameSides, channel_reservations, column_reservations, gutter_reservations,
};
use super::layout_result::{Layout, LayoutResult, LayoutRun};
use super::layout_types::{ContainerRect, ExpandedFrames, LayoutEdge, Nodes};
use super::mutual_pair::apply_mutual_pairs;
use super::resolved_styles::LayoutHints;
use crate::view::model::{Card, KrsNode};
use crate::view::view_slice::ViewSlice;

pub fn layout(view: &ViewSlice, options: &LayoutOptions) -> Layout {
    let model = options.model;
    let roots = view.container_node.as_slice();
    let roots = if roots.is_empty() {
        &view.systems[..]
    } else {
        roots
    };
    let maker = CardMaker {
        options,
        inherited: build_inherited_annotations(model, roots.iter().copied()),
        resource_labels: &view.resource_label_map,
    };
    // What belongs to no system gets a frame of its own too.
    let is_multi_system = match view.systems[..] {
        [only] => model[only].id == UNASSIGNED,
        _ => view.systems.len() > 1,
    };
    let single = (!is_multi_system).then(|| SingleCanvas::new(view, &maker));
    let place = |room: &Room| match &single {
        Some(canvas) => canvas.place(room),
        // Each system has rows of its own, so there are none to reserve room in.
        None => LayoutRun {
            result: layout_multiple_systems(view, &maker, room.width_budget),
            crossing_marks_pending: true,
            ..LayoutRun::default()
        },
    };

    let floor = options.display_mode.gaps().max_layer_width;
    let at_budget = |width_budget| {
        place(&Room {
            width_budget,
            ..Room::default()
        })
    };
    let size = |run: &LayoutRun| CanvasSize {
        width: run.result.width,
        height: run.result.height,
        exhausted: !run.result.width_bound,
    };
    let (first, width_budget) = search_width_budget(floor, at_budget, size);

    // The routes show where they lack room. The canvas is placed only once more,
    // at the same width: another one could wrap the rows elsewhere.
    let enclosure = first.enclosure.as_ref();
    let rows = channel_reservations(&first.result, &first.rows, enclosure);
    let columns = column_reservations(&first.result, &first.rows);
    let sides = gutter_reservations(&first.result, enclosure);
    let band = band_gap_reservations(&first.result);
    let with_room = |rows: &RowGaps, columns: &ColumnGaps| {
        place(&Room {
            width_budget,
            rows: Some(rows),
            columns: Some(columns),
            sides,
            band: band.as_ref(),
        })
    };
    let lacks_room = !rows.is_empty() || !columns.is_empty() || sides.is_some() || band.is_some();
    let input = LabelRoomInput {
        structural: lacks_room.then(|| with_room(&rows, &columns)),
        first,
        rows: &rows,
        columns: &columns,
    };
    let mut chosen = choose_label_room(input, options, with_room);
    chosen.run.settle(options);
    Layout {
        result: chosen.run.result,
        width_budget,
        placement_passes: chosen.passes,
        label_room: chosen.label_room,
        shape_insets_applied: options.applies_shape_insets(),
    }
}

/// The room a placement has: the width, and what an earlier one lacked.
#[derive(Default)]
struct Room<'a> {
    width_budget: f64,
    rows: Option<&'a RowGaps>,
    columns: Option<&'a ColumnGaps>,
    sides: Option<FrameSides>,
    band: Option<&'a BandGaps>,
}

/// The canvas of a view of one system or of what is inside a node, up to where the
/// room matters.
struct SingleCanvas<'a> {
    view: &'a ViewSlice,
    maker: &'a CardMaker<'a>,
    scope: CanvasScope<'a>,
    membership: Option<Membership>,
    hints: HashMap<&'a str, LayoutHints>,
    grouping: CanvasGrouping<'a>,
    layers: Layers,
    /// Whether the layers are by kind.
    forced: bool,
}

impl<'a> SingleCanvas<'a> {
    fn new(view: &'a ViewSlice, maker: &'a CardMaker<'a>) -> Self {
        let options = maker.options;
        let model = options.model;
        let around = view.ancestor_chain.iter().chain(&view.container_node);
        let path = match view.container_node {
            Some(_) => around.map(|&at| model[at].id.as_str()).collect(),
            None => Vec::new(),
        };
        let scope = CanvasScope::new(path, &view.expanded_frames);
        let membership = canvas_membership_for(&scope, options.render);
        let nodes = || view.child_nodes.iter().map(|&at| &model[at]);
        let cards: Vec<Card> = nodes().map(Card::Borrowed).collect();
        let grouping = prepare_canvas_grouping(view, cards, options, membership.as_ref(), &scope);
        let grouped = grouping.layers.as_ref();
        let grouped = grouped.map(|grouped| grouped.layers.clone());
        let directions = &options.directions;
        let (layers, forced) =
            compute_layers(&grouping.nodes, &grouping.edges, grouped, directions);
        Self {
            view,
            maker,
            hints: canvas_layout_hints(options.styles, nodes(), &scope),
            scope,
            membership,
            grouping,
            layers,
            forced,
        }
    }

    fn child_nodes(&self) -> impl Iterator<Item = &'a KrsNode> {
        let model = self.maker.options.model;
        self.view.child_nodes.iter().map(move |&at| &model[at])
    }

    fn is_empty(&self) -> bool {
        self.grouping.nodes.is_empty()
            && self.view.ghost_users.is_empty()
            && self.view.ghost_systems.is_empty()
            && self.view.caller_ghost_systems.is_empty()
    }

    /// The frames of a node without content.
    fn place_empty(&self) -> LayoutRun {
        let containers = build_containers_for_empty(self.view, self.maker.options.model);
        let outer = containers.first().map(|frame| frame.rect);
        let end = |end: Option<f64>| end.map_or(0.0, |end| end + CONTAINER_PADDING);
        LayoutRun {
            result: LayoutResult {
                width: end(outer.map(|rect| rect.right())),
                height: end(outer.map(|rect| rect.bottom())),
                containers,
                ..LayoutResult::default()
            },
            ..LayoutRun::default()
        }
    }

    fn place(&self, room: &Room) -> LayoutRun {
        if self.is_empty() {
            return self.place_empty();
        }
        let (view, maker, grouping) = (self.view, self.maker, &self.grouping);
        let options = maker.options;
        let model = options.model;
        let grouped = grouping.layers.as_ref();
        let container = view.container_node.map(|at| &model[at]);
        let placement = CardPlacement {
            maker,
            scope: &self.scope,
            nodes: &grouping.nodes,
            edges: &grouping.edges,
            layers: &self.layers,
            forced: self.forced,
            grouped,
            hints: &self.hints,
            grid_hint: container.and_then(|container| {
                container_grid_hint(options.styles, &container.id, &self.scope.path)
            }),
            width_budget: room.width_budget,
            row_gaps: room.rows,
            column_gaps: room.columns,
        };
        let (mut nodes, placed) = placement.place();
        let (mut containers, focus_at) = nest_containers(
            view,
            model,
            &mut nodes,
            placed.width,
            placed.height,
            room.sides,
        );
        let (group_frames, degraded_memberships) = self.group_frames(&mut nodes);
        containers.extend(group_frames);

        place_ghost_users(view, maker, &mut nodes, &mut containers);
        let band = GhostBandRun {
            maker,
            remap: &grouping.remap,
            width_budget: room.width_budget,
            gaps: room.band,
        };
        let is_band_bound = place_ghost_bands(view, band, &mut nodes, &mut containers);
        place_caller_ghost_systems(view, maker, &mut nodes, &mut containers);
        place_outgoing_ghost_systems(view, maker, &mut nodes, &mut containers);
        // In a grouped canvas the external services stay in the bands.
        let sides = match grouped {
            Some(_) => SideColumns::new(),
            None => place_external_services_on_sides(
                self.child_nodes(),
                &view
                    .systems
                    .iter()
                    .map(|&at| model[at].id.as_str())
                    .collect::<HashSet<_>>(),
                &mut nodes,
                &mut containers,
                &grouping.edges,
                &self.hints,
            ),
        };

        let edges = self.route(&mut nodes, &mut containers, &sides, focus_at);
        let mut result = LayoutResult {
            nodes,
            edges,
            containers,
            width_bound: placed.width_bound || is_band_bound,
            folded_edge_diff_state: grouping.folded_edge_diff_state.clone(),
            degraded_memberships,
            ..LayoutResult::default()
        };
        normalize_coordinates(&mut result.containers, &mut result.nodes, &mut result.edges);
        let node_gap = options.display_mode.gaps().node;
        (result.width, result.height) =
            compute_total_dimensions(&result.containers, &result.nodes, &result.edges, node_gap);
        let overlay = options.render.facet_overlay.as_ref();
        result.folded_facet_membership = overlay.and_then(|overlay| {
            fold_facet_membership(self.child_nodes(), &grouping.remap, overlay, &self.scope)
        });
        let mut rows = placed.rows;
        for row in &mut rows {
            row.retain(|id| !sides.contains_key(id));
        }
        LayoutRun {
            enclosure: focus_at.map(|at| result.containers[at].rect),
            result,
            rows,
            crossing_marks_pending: true,
        }
    }

    /// The frames of the groups, or of the containers expanded in place.
    fn group_frames(&self, nodes: &mut Nodes) -> (Vec<ContainerRect>, Vec<DegradedMembership>) {
        let Some(layers) = &self.grouping.layers else {
            return (Vec::new(), Vec::new());
        };
        let render = self.maker.options.render;
        let labels = render.group_labels.as_ref();
        let labels = labels.map(|labels| CanvasGroupLabels::at(labels, &self.scope.path));
        let expanded = &self.view.expanded_frames;
        let is_expanding = render.group_by.is_none();
        let label_of = |group: &str| match is_expanding {
            true => {
                let frame = expanded.iter().find(|frame| frame.container_id == group);
                frame.map(|frame| frame.label.as_str())
            }
            false => labels?.get(group),
        };
        let group_of = |id: &str| match is_expanding {
            true => self.scope.expanded_parent_of(id),
            false => self.grouping.groups.of(id),
        };
        let frames = GroupFrames {
            order: &layers.group_order,
            group_of: &group_of,
            label_of: &label_of,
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

    /// The edges on their routes. Those of the ghost band can grow the outermost
    /// frame and move what is beside it.
    fn route(
        &self,
        nodes: &mut Nodes,
        containers: &mut [ContainerRect],
        sides: &SideColumns,
        focus_at: Option<usize>,
    ) -> Vec<LayoutEdge> {
        let (view, grouping) = (self.view, &self.grouping);
        let options = self.maker.options;
        let is_grouped = options.render.group_by.is_some() && grouping.layers.is_some();
        let expanded = containers.iter();
        let expanded = expanded.filter_map(|frame| {
            let id = frame.detail.expanded_node.clone()?;
            Some((id, frame.clone()))
        });
        let expanded: ExpandedFrames = expanded.collect();
        let expanded = (!expanded.is_empty()).then_some(expanded);
        // An edge onto a frame is anchored as one onto the frame's first row.
        let mut layers = self.layers.clone();
        if let (Some(frames), Some(grouped)) = (&expanded, &grouping.layers) {
            for (id, _) in frames.entries() {
                if let Some(band) = grouped.group_bands.get(id) {
                    layers.set(id.clone(), band.min);
                }
            }
        }
        let anchors = EdgeAnchors {
            nodes,
            layers: &layers,
            sides,
            expanded_frames: expanded.as_ref(),
        };
        let model = options.model;
        let mut edges = compute_layout_edges(
            view,
            model,
            &grouping.edges,
            &anchors,
            containers,
            &grouping.remap,
        );

        let group_frames = containers.iter().filter(|frame| frame.group);
        let group_frames: Vec<ContainerRect> = group_frames.cloned().collect();
        let (mut band, beside_at) = BandRouting::of(containers);
        let rect_of = |nodes: &Nodes, id: &str| {
            let card = nodes.get(id).map(|node| node.rect);
            card.or_else(|| Some(expanded.as_ref()?.get(id)?.rect))
        };
        // The labels as the canvas will draw them: its edges are settled when the
        // band's are routed.
        let labels = |nodes: &Nodes, drawn: &[&LayoutEdge]| -> Vec<Rect> {
            let mut edges: Vec<LayoutEdge> = drawn.iter().map(|&edge| edge.clone()).collect();
            mark_parallel_bundles(&mut edges, |id| rect_of(nodes, id));
            apply_mutual_pairs(&mut edges, |edge| options.edge_line_key(edge));
            let canvas = LabelledCanvas {
                nodes,
                edges: &edges,
                containers,
            };
            drawn_label_boxes_of(canvas, options.styles)
        };
        let ports = options.ports_of(nodes);
        let routing = RoutingOptions {
            expanded_frames: expanded.as_ref(),
            grouped: is_grouped,
            ports: ports.as_ref(),
            enclosure: focus_at.map(|at| containers[at].rect),
            labels: &labels,
        };
        run_routing_chain(nodes, &mut edges, &group_frames, &routing, &mut band);
        band.write_back(&beside_at, containers);
        mark_parallel_bundles(&mut edges, |id| rect_of(nodes, id));
        edges
    }
}
