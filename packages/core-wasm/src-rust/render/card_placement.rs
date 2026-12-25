//! Places the cards of one canvas in its layers: what `layout.ts` and
//! `layout-multi-system.ts` do between the grouping and the frames.

use std::collections::HashMap;

use super::geometry::Rect;
use super::group_frames::GROUP_FRAME_TITLE_GAP;
use super::group_layout::GroupedLayers;
use super::layer_assignment::Layers;
use super::layer_layout_logics::{
    ColumnGaps, PlaceNodesInput, PlacedLayers, RowGaps, place_nodes_in_layers,
};
use super::layout_geometry::center_rows_horizontally;
use super::layout_grouping::CanvasScope;
use super::layout_measure::{CardInput, CardMaker, make_layout_node};
use super::layout_types::Nodes;
use super::resolved_styles::LayoutHints;
use crate::view::model::{Card, CardEdge, KrsNode};

pub struct CardPlacement<'s> {
    pub maker: &'s CardMaker<'s>,
    pub scope: &'s CanvasScope<'s>,
    pub nodes: &'s [Card<'s>],
    pub edges: &'s [CardEdge<'s>],
    pub layers: &'s Layers,
    /// Whether the layers are by kind, which keeps the order of declaration.
    pub forced: bool,
    pub grouped: Option<&'s GroupedLayers>,
    pub hints: &'s HashMap<&'s str, LayoutHints>,
    pub grid_hint: Option<f64>,
    pub width_budget: f64,
    pub row_gaps: Option<&'s RowGaps>,
    pub column_gaps: Option<&'s ColumnGaps>,
}

impl CardPlacement<'_> {
    /// The cards from the origin, each row in the middle.
    pub fn place(&self) -> (Nodes, PlacedLayers) {
        let maker = self.maker;
        let options = maker.options;
        let by_id: HashMap<&str, &KrsNode> = self
            .nodes
            .iter()
            .map(|node| (node.id.as_str(), &**node))
            .collect();
        let owner_of = |node: &KrsNode| {
            let path_id = self.scope.path_id_of(&node.id);
            maker.owner_of(&node.kind, &path_id)
        };
        let bands = self.grouped.map(|grouped| grouped.group_bands.values());
        let gaps = options.display_mode.gaps();
        let placed = place_nodes_in_layers(&PlaceNodesInput {
            layers: self.layers,
            forced: self.forced,
            edges: self.edges,
            directions: &options.directions,
            hints: self.hints,
            grid_hint: self.grid_hint,
            group_starts: &bands.into_iter().flatten().map(|band| band.min).collect(),
            group_title_gap: GROUP_FRAME_TITLE_GAP,
            gaps,
            width_budget: self.width_budget,
            row_gaps: self.row_gaps,
            column_gaps: self.column_gaps,
            measure: &|id| {
                let node = by_id[id];
                maker.measure(node, owner_of(node).as_ref(), Some(&self.scope.path_of(id)))
            },
        });
        let card = |(id, rect): &(String, Rect)| {
            let node = by_id[id.as_str()];
            let input = CardInput {
                label: maker.drawn_label(node),
                annotations: maker.effective_annotations(node),
                owner: owner_of(node),
                rect: *rect,
                path: Some(self.scope.path_of(id)),
                ..CardInput::default()
            };
            (
                id.clone(),
                make_layout_node(maker.options.model, node, id, input),
            )
        };
        let mut nodes: Nodes = placed.placements.entries().iter().map(card).collect();
        // Packed anew, a row would lose the room a gap opened in it.
        let keeps_gaps = self.column_gaps.is_some_and(|gaps| !gaps.is_empty());
        center_rows_horizontally(&mut nodes, placed.width, gaps.node, keeps_gaps);
        (nodes, placed)
    }
}
