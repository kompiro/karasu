//! The cards, frames and edges of a layout (`layout-types.ts`), with the fields
//! the ported units read.

use std::cmp::Ordering;

use serde::{Deserialize, Serialize};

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
    pub ghost_band: Option<String>,
    /// Set on a ghost card that shows a node: that node's path.
    pub source_path: Option<Vec<String>>,
}

/// The cards by the id an edge names them with.
pub type Nodes = OrderedMap<String, LayoutNode>;

#[derive(Clone, Debug, Deserialize)]
pub struct ContainerRect {
    pub id: String,
    #[serde(flatten)]
    pub rect: Rect,
    /// The boxes the frame covers, where that is not `rect`.
    pub coverage: Option<Vec<Rect>>,
    /// Whether this is the frame of a group.
    #[serde(default)]
    pub group: bool,
}

/// The frames of the containers expanded in place, by the container's id.
pub type ExpandedFrames = OrderedMap<String, ContainerRect>;

/// One end of an edge.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    From,
    To,
}

/// Only what the routing decides is written.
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
}

impl LayoutEdge {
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
            };
            (id.to_string(), node)
        };
        cards.iter().map(card).collect()
    }

    pub fn frame(id: &str, rect: Rect) -> ContainerRect {
        ContainerRect {
            id: id.into(),
            rect,
            coverage: None,
            group: true,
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
