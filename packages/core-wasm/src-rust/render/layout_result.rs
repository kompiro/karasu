//! What a placement of a canvas gives (`LayoutResult` of `layout-types.ts`), and
//! how it is written for the host.

use serde::Serialize;

use super::crossing_marks::CrossingMarks;
use super::edge_labels::LabelledCanvas;
use super::geometry::Rect;
use super::group_frames::DegradedMembership;
use super::layout_options::{DiffStates, LayoutOptions, Membership};
use super::layout_types::{
    BandSide, CardDetail, ContainerRect, DegradedBoundary, EdgeDetail, FrameDetail, LayoutEdge,
    LayoutNode, Nodes,
};
use super::mutual_pair::apply_mutual_pairs;
use crate::ordered_map::OrderedMap;

#[derive(Default)]
pub struct LayoutResult {
    pub nodes: Nodes,
    pub edges: Vec<LayoutEdge>,
    pub containers: Vec<ContainerRect>,
    pub width: f64,
    pub height: f64,
    /// Whether a wider budget could place the canvas otherwise.
    pub width_bound: bool,
    /// The diff states of the edges on the stubs of folded cards.
    pub folded_edge_diff_state: DiffStates,
    pub folded_facet_membership: Option<Membership>,
    /// The cards in a boundary whose frame does not reach them.
    pub degraded_memberships: Vec<DegradedMembership>,
    pub crossing_marks: Option<CrossingMarks>,
}

impl LayoutResult {
    pub fn labelled(&self) -> LabelledCanvas<'_> {
        LabelledCanvas {
            nodes: &self.nodes,
            edges: &self.edges,
            containers: &self.containers,
        }
    }
}

/// One placement of a canvas.
#[derive(Default)]
pub struct LayoutRun {
    pub result: LayoutResult,
    /// The cards of each row from top to bottom, without those that left for a
    /// side column. Empty where the canvas has no rows of its own.
    pub rows: Vec<Vec<String>>,
    /// The frame around every card, if there is one.
    pub enclosure: Option<Rect>,
    /// Whether the mutual pairs are still two lines each: only a placement whose
    /// drawing is looked at pays for them.
    pub crossing_marks_pending: bool,
}

impl LayoutRun {
    pub fn settle(&mut self, options: &LayoutOptions) {
        if self.crossing_marks_pending {
            let line_key = |edge: &LayoutEdge| options.edge_line_key(edge);
            let marks = apply_mutual_pairs(&mut self.result.edges, line_key);
            self.result.crossing_marks = Some(marks);
            self.crossing_marks_pending = false;
        }
    }
}

/// Where a placement got the room for its labels.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub enum LabelRoom {
    #[serde(rename = "channels")]
    Channels,
    #[serde(rename = "channels+rows")]
    ChannelsAndRows,
}

/// The placement that was chosen.
pub struct Layout {
    pub result: LayoutResult,
    pub width_budget: f64,
    pub placement_passes: usize,
    pub label_room: Option<LabelRoom>,
    pub shape_insets_applied: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutAnswer {
    nodes: OrderedMap<String, NodeAnswer>,
    edges: Vec<EdgeAnswer>,
    containers: Vec<ContainerAnswer>,
    width: f64,
    height: f64,
    width_bound: bool,
    width_budget: f64,
    placement_passes: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    label_room: Option<LabelRoom>,
    shape_insets_applied: bool,
    #[serde(skip_serializing_if = "OrderedMap::is_empty")]
    folded_edge_diff_state: DiffStates,
    #[serde(skip_serializing_if = "Option::is_none")]
    folded_facet_membership: Option<Membership>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    degraded_memberships: Vec<DegradedMembership>,
    #[serde(skip_serializing_if = "Option::is_none")]
    crossing_marks: Option<CrossingMarks>,
}

impl From<Layout> for LayoutAnswer {
    fn from(layout: Layout) -> Self {
        let result = layout.result;
        let nodes = result.nodes.into_entries().into_iter();
        Self {
            nodes: nodes.map(|(key, node)| (key, node.into())).collect(),
            edges: result.edges.into_iter().map(EdgeAnswer::from).collect(),
            containers: result
                .containers
                .into_iter()
                .map(ContainerAnswer::from)
                .collect(),
            width: result.width,
            height: result.height,
            width_bound: result.width_bound,
            width_budget: layout.width_budget,
            placement_passes: layout.placement_passes,
            label_room: layout.label_room,
            shape_insets_applied: layout.shape_insets_applied,
            folded_edge_diff_state: result.folded_edge_diff_state,
            folded_facet_membership: result.folded_facet_membership,
            degraded_memberships: result.degraded_memberships,
            crossing_marks: result.crossing_marks,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NodeAnswer {
    id: String,
    #[serde(flatten)]
    rect: Rect,
    ghost: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    ghost_band: Option<BandSide>,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_path: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    degraded_boundaries: Vec<DegradedBoundary>,
    #[serde(flatten)]
    card: CardAnswer,
}

/// The card is shared by the copies of its node, and serde writes no `Rc`.
struct CardAnswer(std::rc::Rc<CardDetail>);

impl Serialize for CardAnswer {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.as_ref().serialize(serializer)
    }
}

impl From<LayoutNode> for NodeAnswer {
    fn from(node: LayoutNode) -> Self {
        Self {
            id: node.id,
            rect: node.rect,
            ghost: node.ghost,
            ghost_band: node.ghost_band,
            source_path: node.source_path,
            degraded_boundaries: node.degraded_boundaries,
            card: CardAnswer(node.card),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ContainerAnswer {
    id: String,
    #[serde(flatten)]
    rect: Rect,
    #[serde(skip_serializing_if = "Option::is_none")]
    coverage: Option<Vec<Rect>>,
    #[serde(skip_serializing_if = "is_false")]
    group: bool,
    #[serde(skip_serializing_if = "is_false")]
    expanded: bool,
    #[serde(flatten)]
    detail: FrameDetail,
}

impl From<ContainerRect> for ContainerAnswer {
    fn from(container: ContainerRect) -> Self {
        Self {
            expanded: container.is_expanded(),
            id: container.id,
            rect: container.rect,
            coverage: container.coverage,
            group: container.group,
            detail: container.detail,
        }
    }
}

/// The fields a routing call reads beside those the routing decides.
#[derive(Serialize)]
struct EdgeAnswer {
    from: String,
    to: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    kind: Option<String>,
    #[serde(skip_serializing_if = "is_false")]
    ghost: bool,
    #[serde(skip_serializing_if = "is_false")]
    band: bool,
    #[serde(flatten)]
    detail: EdgeDetail,
    #[serde(flatten)]
    route: LayoutEdge,
}

impl From<LayoutEdge> for EdgeAnswer {
    fn from(mut edge: LayoutEdge) -> Self {
        Self {
            from: std::mem::take(&mut edge.from),
            to: std::mem::take(&mut edge.to),
            kind: edge.kind.take(),
            ghost: edge.ghost,
            band: edge.band,
            detail: std::mem::take(&mut edge.detail),
            route: edge,
        }
    }
}

fn is_false(value: &bool) -> bool {
    !value
}
