//! Folds and groups the cards of a canvas of one system (`canvas-grouping.ts`).

use super::card_edge::canvas_edges_of;
use super::category_collapse::collapse_categories;
use super::collapse_stub::{Remap, with_folded};
use super::group_layout::{GroupedLayers, GroupedNode, assign_grouped_layers};
use super::layer_assignment::system_tier;
use super::layout_grouping::{
    CanvasAxis, CanvasGroups, CanvasScope, GroupingInput, collapse_and_assign_group_layers,
    overlay_states,
};
use super::layout_options::{DiffStates, LayoutOptions, Membership};
use crate::view::model::{Card, CardEdge};
use crate::view::view_slice::ViewSlice;

pub struct CanvasGrouping<'a> {
    pub nodes: Vec<Card<'a>>,
    pub edges: Vec<CardEdge<'a>>,
    /// Where the ends of the ghosts' edges went, which are not folded.
    pub remap: Remap,
    pub folded_edge_diff_state: DiffStates,
    /// The bands of the groups, or of the containers expanded in place.
    pub layers: Option<GroupedLayers>,
    pub groups: CanvasGroups,
}

/// `cards` are the children of the canvas, `membership` the boundaries they are in.
pub fn prepare_canvas_grouping<'a>(
    slice: &ViewSlice,
    cards: Vec<Card<'a>>,
    options: &LayoutOptions<'a>,
    membership: Option<&Membership>,
    scope: &CanvasScope,
) -> CanvasGrouping<'a> {
    let render = options.render;
    let diff_states = render.edge_diff_state.as_ref();
    let edges = canvas_edges_of(options.model, &slice.child_edges, &slice.cross_system_edges);
    let folded = collapse_categories(
        cards,
        edges,
        render.collapsed_categories(),
        None,
        diff_states,
    );
    // After that fold: a boundary can take a card that is still on the canvas only.
    let axis = CanvasAxis::resolve(membership, &folded.nodes, options, scope);
    if let Some(group_index) = axis.group_index {
        // The fold of the categories has named the edges on its stubs anew.
        let states = overlay_states(diff_states, &folded.edge_diff_state);
        let input = GroupingInput {
            group_index,
            band_order: axis.band_order.as_deref(),
            membership,
            collapsed: render.collapsed_groups(),
            diff_states: states.as_deref(),
            stub_scope: None,
        };
        let grouped = collapse_and_assign_group_layers(folded.nodes, folded.edges, input);
        let canvas = grouped.canvas;
        let states = with_folded(&folded.edge_diff_state, &canvas.edge_diff_state).into_owned();
        return CanvasGrouping {
            nodes: canvas.nodes,
            edges: canvas.edges,
            remap: Remap(vec![folded.stubs, canvas.stubs]),
            folded_edge_diff_state: states,
            layers: grouped.layers,
            groups: grouped.groups,
        };
    }
    // The containers expanded in place are framed as groups are, unless the viewer
    // asked for groups.
    let is_expanding = render.group_by.is_none() && scope.is_expanding();
    let layers = is_expanding.then(|| {
        let grouped_node = |node: &'_ Card| (scope.expanded_parent_of(&node.id), system_tier(node));
        let placed: Vec<(Option<&str>, usize)> = folded.nodes.iter().map(grouped_node).collect();
        let nodes: Vec<GroupedNode> = folded
            .nodes
            .iter()
            .zip(placed)
            .map(|(node, (group_id, ungrouped_rank))| GroupedNode {
                id: &node.id,
                group_id,
                ungrouped_rank,
                memberships: Vec::new(),
            })
            .collect();
        let frames = slice.expanded_frames.iter();
        let order: Vec<String> = frames.map(|frame| frame.container_id.clone()).collect();
        assign_grouped_layers(&nodes, &folded.edges, &order)
    });
    CanvasGrouping {
        nodes: folded.nodes,
        edges: folded.edges,
        remap: Remap(vec![folded.stubs]),
        folded_edge_diff_state: folded.edge_diff_state,
        layers: layers.flatten(),
        groups: CanvasGroups::default(),
    }
}
