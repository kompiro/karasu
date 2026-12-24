//! The cards, frames and edges of a layout (`layout-types.ts`). The routing works
//! on the places; what else is drawn is beside them, in [`CardDetail`],
//! [`FrameDetail`] and [`EdgeDetail`].

use std::cmp::Ordering;
use std::rc::Rc;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use serde_json::value::RawValue;

use super::geometry::{Point, Rect};
use crate::ordered_map::OrderedMap;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutNode {
    pub id: String,
    #[serde(flatten)]
    pub rect: Rect,
    #[serde(default)]
    pub ghost: bool,
    /// Set on a ghost card in the ghost band: the side of the focus frame it is on.
    pub ghost_band: Option<BandSide>,
    /// Set on a ghost card that shows a node: that node's path.
    pub source_path: Option<Vec<String>>,
    /// Shared by the copies of the card: only its place changes.
    #[serde(skip)]
    pub card: Rc<CardDetail>,
    /// The boundaries the card is in whose frame does not reach it.
    #[serde(skip)]
    pub degraded_boundaries: Vec<DegradedBoundary>,
}

/// The side of the focus frame a part of the ghost band is on.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BandSide {
    Above,
    Below,
}

/// What is drawn on a card.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardDetail {
    pub kind: String,
    /// The full path of the node; ghosts and stubs have none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<Vec<String>>,
    /// The id of the node in the model, where that is not the card's: a deploy unit
    /// may have several cards.
    #[serde(skip)]
    pub model_id: Option<String>,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    pub annotations: Vec<String>,
    pub properties: CardProperties,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description_summary: Option<String>,
    pub link_count: usize,
    pub has_children: bool,
    pub has_description: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sub_label: Option<String>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardProperties {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub links: Vec<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    /// The id of the owning team.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub team: Option<String>,
    /// Its path, organization first.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub team_path: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub team_label: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub resources: Vec<Value>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub capabilities: Vec<Value>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DegradedBoundary {
    pub id: String,
    pub label: String,
    pub hue_index: usize,
}

impl CardDetail {
    pub fn has_tag(&self, tag: &str) -> bool {
        self.tags.iter().flatten().any(|own| own == tag)
    }
}

impl LayoutNode {
    /// The path of the node the card shows, for its style.
    pub fn style_path(&self) -> Option<&[String]> {
        self.card.path.as_deref().or(self.source_path.as_deref())
    }

    /// The id the model has for the node the card shows.
    pub fn model_id(&self) -> &str {
        self.card.model_id.as_deref().unwrap_or(&self.id)
    }
}

/// The cards by the id an edge names them with.
pub type Nodes = OrderedMap<String, LayoutNode>;

#[derive(Clone, Debug, Default, Deserialize)]
pub struct ContainerRect {
    pub id: String,
    #[serde(flatten)]
    pub rect: Rect,
    /// The boxes the frame covers, where that is not `rect`.
    pub coverage: Option<Vec<Rect>>,
    /// Whether this is the frame of a group.
    #[serde(default)]
    pub group: bool,
    #[serde(skip)]
    pub detail: FrameDetail,
}

/// What is drawn of a frame, and what it stands for.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameDetail {
    pub label: String,
    /// Whether this is the frame of an ancestor or of another system.
    pub ghost: bool,
    /// The place of the boundary in the declared order.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hue_index: Option<usize>,
    /// Set on a frame around ghosts of one owner: the side of the focus frame it
    /// is on.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ghost_band: Option<BandSide>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_axis: Option<GroupAxis>,
    /// Set on the frame of a container expanded in place, to the container's id.
    #[serde(rename = "nodeId", skip_serializing_if = "Option::is_none")]
    pub expanded_node: Option<String>,
    /// The full path of the node the frame is of.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<Vec<String>>,
    /// Of a deploy container: the id of the node it realizes, where that names
    /// nothing else.
    #[serde(skip)]
    pub realized_node_id: Option<String>,
    /// Of a deploy container: the kind all its units are of. Also set on the frame
    /// around those of the jobs.
    #[serde(skip)]
    pub kind_band: Option<String>,
}

/// What a canvas is grouped by.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GroupAxis {
    Team,
    Boundary,
}

impl ContainerRect {
    /// Whether this is the frame of the focus or of one of its ancestors, or of a
    /// ghost system: no group's and no ghost band's.
    pub fn is_nest(&self) -> bool {
        !self.group && self.detail.ghost_band.is_none()
    }

    /// Whether this is the frame of what the canvas shows.
    pub fn is_main(&self) -> bool {
        !self.detail.ghost && self.detail.ghost_band.is_none()
    }

    pub fn translate(&mut self, dx: f64, dy: f64) {
        self.rect.translate(dx, dy);
        for piece in self.coverage.iter_mut().flatten() {
            piece.translate(dx, dy);
        }
    }

    pub fn is_expanded(&self) -> bool {
        self.detail.expanded_node.is_some()
    }
}

/// The frames of the containers expanded in place, by the container's id.
pub type ExpandedFrames = OrderedMap<String, ContainerRect>;

/// One end of an edge.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    From,
    To,
}

/// Only what the routing decides is written; [`EdgeDetail`] is written beside it.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutEdge {
    #[serde(skip_serializing)]
    pub from: String,
    #[serde(skip_serializing)]
    pub to: String,
    /// `sync` or `async`.
    #[serde(skip_serializing)]
    pub kind: Option<String>,
    #[serde(skip_serializing, default)]
    pub ghost: bool,
    /// Whether this is an edge of the ghost band, which is routed like any other.
    #[serde(skip_serializing, default)]
    pub band: bool,
    #[serde(skip_serializing, default)]
    pub cyclic: bool,
    pub from_point: Point,
    pub to_point: Point,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waypoints: Option<Vec<Point>>,
    /// The bundle that shares this edge's way into its target.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trunk_id: Option<String>,
    /// The bundle that shares this edge's way out of its source.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub out_trunk_id: Option<String>,
    /// The waypoint at which the edge meets the shared spine.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trunk_join: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_backward: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bundle_index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bundle_size: Option<usize>,
    #[serde(skip)]
    pub detail: EdgeDetail,
}

/// What of an edge the routing does not read.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeDetail {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// Whether the label is no text of the author's.
    #[serde(skip_serializing_if = "is_false")]
    pub synthetic_label: bool,
    /// The end the model names, where `to` is the card that holds it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub written_to: Option<String>,
    /// Whether the edge comes from edges between the domains of two services.
    #[serde(skip_serializing_if = "is_false")]
    pub implicit: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cyclic: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub canonical_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub links: Option<Vec<Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub facets: Option<Vec<String>>,
    /// The domain edges behind an aggregated edge, as the host wrote them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub domain_edges: Option<Vec<Box<RawValue>>>,
    /// Set where edges of several systems may have one key.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diff_state: Option<String>,
    /// The key of the source's card, where that is not `from`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from_key: Option<String>,
    /// The key of the target's card, where that is not `to`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_key: Option<String>,
    /// Whether this is one half of a line two edges share.
    #[serde(skip_serializing_if = "is_false")]
    pub pair_half: bool,
}

fn is_false(value: &bool) -> bool {
    !value
}

impl LayoutEdge {
    /// An edge without a route.
    pub fn straight(from: String, to: String, from_point: Point, to_point: Point) -> Self {
        Self {
            from,
            to,
            kind: None,
            ghost: false,
            band: false,
            cyclic: false,
            from_point,
            to_point,
            waypoints: None,
            trunk_id: None,
            out_trunk_id: None,
            trunk_join: None,
            group_backward: None,
            bundle_index: None,
            bundle_size: None,
            detail: EdgeDetail::default(),
        }
    }

    /// The end the model names.
    pub fn written_to(&self) -> &str {
        self.detail.written_to.as_ref().unwrap_or(&self.to)
    }

    /// The key of the card at one end.
    pub fn key(&self, end: End) -> &str {
        let key = match end {
            End::From => &self.detail.from_key,
            End::To => &self.detail.to_key,
        };
        key.as_deref().unwrap_or(self.id(end))
    }

    pub fn id(&self, end: End) -> &str {
        match end {
            End::From => &self.from,
            End::To => &self.to,
        }
    }

    pub fn point(&self, end: End) -> Point {
        match end {
            End::From => self.from_point,
            End::To => self.to_point,
        }
    }

    pub fn set_point(&mut self, end: End, point: Point) {
        match end {
            End::From => self.from_point = point,
            End::To => self.to_point = point,
        }
    }

    pub fn translate(&mut self, dx: f64, dy: f64) {
        let bends = self.waypoints.iter_mut().flatten();
        for point in [&mut self.from_point, &mut self.to_point]
            .into_iter()
            .chain(bends)
        {
            point.x += dx;
            point.y += dy;
        }
    }

    pub fn bends(&self) -> &[Point] {
        self.waypoints.as_deref().unwrap_or_default()
    }

    /// Whether the edge has a route, and is not a straight line.
    pub fn is_routed(&self) -> bool {
        !self.bends().is_empty()
    }

    /// The points the edge is drawn through.
    pub fn path(&self) -> Vec<Point> {
        path_through(self.from_point, self.bends(), self.to_point)
    }

    /// Takes a route of at least two points: its ends and the bends between them.
    pub fn set_path(&mut self, path: &[Point]) {
        if let [from, bends @ .., to] = path {
            self.from_point = *from;
            self.to_point = *to;
            self.waypoints = Some(bends.to_vec());
        }
    }

    /// Moves the point at `index` of [`Self::path`].
    pub fn set_path_point(&mut self, index: usize, point: Point) {
        let bends = self.waypoints.as_deref_mut().unwrap_or_default();
        if index == 0 {
            self.from_point = point;
        } else if let Some(bend) = bends.get_mut(index - 1) {
            *bend = point;
        } else {
            self.to_point = point;
        }
    }

    /// The bundle whose spine the edge is drawn on.
    pub fn bundle(&self) -> Option<&str> {
        self.trunk_id.as_deref().or(self.out_trunk_id.as_deref())
    }
}

pub fn path_through(from: Point, bends: &[Point], to: Point) -> Vec<Point> {
    let mut path = Vec::with_capacity(bends.len() + 2);
    path.push(from);
    path.extend_from_slice(bends);
    path.push(to);
    path
}

/// Orders ids the way JavaScript's `<` does, by UTF-16 unit.
pub fn by_id(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

/// Edges, cards and frames for the tests of the passes.
#[cfg(test)]
pub mod samples {
    use super::*;

    pub fn p(x: f64, y: f64) -> Point {
        Point { x, y }
    }

    pub fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    pub fn nodes(cards: &[(&str, Rect)]) -> Nodes {
        let card = |&(id, rect): &(&str, Rect)| {
            let node = LayoutNode {
                id: id.into(),
                rect,
                ghost: false,
                ghost_band: None,
                source_path: None,
                card: Rc::default(),
                degraded_boundaries: Vec::new(),
            };
            (id.to_string(), node)
        };
        cards.iter().map(card).collect()
    }

    pub fn frame(id: &str, rect: Rect) -> ContainerRect {
        ContainerRect {
            id: id.into(),
            rect,
            group: true,
            ..ContainerRect::default()
        }
    }

    pub fn edge(from: &str, to: &str, path: &[Point]) -> LayoutEdge {
        let mut edge = LayoutEdge {
            from: from.into(),
            to: to.into(),
            kind: Some("sync".into()),
            ghost: false,
            band: false,
            cyclic: false,
            from_point: path[0],
            to_point: path[path.len() - 1],
            waypoints: None,
            trunk_id: None,
            out_trunk_id: None,
            trunk_join: None,
            group_backward: None,
            bundle_index: None,
            bundle_size: None,
            detail: EdgeDetail::default(),
        };
        if path.len() > 2 {
            edge.set_path(path);
        }
        edge
    }
}

#[cfg(test)]
mod tests {
    use super::samples::{edge, p};
    use super::*;

    #[test]
    fn moves_each_point_of_a_path() {
        let mut routed = edge("a", "b", &[p(0.0, 0.0), p(5.0, 0.0), p(5.0, 9.0)]);
        for at in 0..3 {
            routed.set_path_point(at, p(at as f64, 1.0));
        }
        assert_eq!(routed.path(), [p(0.0, 1.0), p(1.0, 1.0), p(2.0, 1.0)]);
    }

    #[test]
    fn orders_ids_by_utf16_unit() {
        assert_eq!(by_id("a", "b"), Ordering::Less);
        // UTF-8 has these the other way round.
        assert_eq!(by_id("🐦", "Ａ"), Ordering::Less);
    }
}
