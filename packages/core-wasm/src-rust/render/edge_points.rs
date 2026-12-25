//! The edges of a canvas before the routing: where each starts and ends, and what
//! is drawn of it (the first half of `layout-edges.ts`).

use serde_json::value::RawValue;

use super::collapse_stub::Remap;
use super::external_columns::{ColumnSide, SideColumns};
use super::geometry::{Point, Rect};
use super::layer_assignment::Layers;
use super::layout_types::{ContainerRect, EdgeDetail, ExpandedFrames, LayoutEdge, Nodes};
use crate::view::edge_key::edge_style_key;
use crate::view::model::{CardEdge, EdgeAt, KrsEdge, Model};
use crate::view::view_slice::{EdgeDetails, ViewSlice};

/// What the edges of a canvas are anchored on.
pub struct EdgeAnchors<'a> {
    pub nodes: &'a Nodes,
    pub layers: &'a Layers,
    pub sides: &'a SideColumns,
    /// The frames an edge can end on instead of a card.
    pub expanded_frames: Option<&'a ExpandedFrames>,
}

/// The edges of a canvas of one system: its own, then those of the ghosts. Only
/// the canvas's own were folded, so `remap` names the cards the others end on.
pub fn compute_layout_edges(
    view: &ViewSlice,
    model: &Model,
    edges: &[CardEdge],
    anchors: &EdgeAnchors,
    containers: &[ContainerRect],
    remap: &Remap,
) -> Vec<LayoutEdge> {
    let own = edges.iter().filter_map(|edge| {
        let mut drawn = anchors.compute_edge_points(edge)?;
        drawn.detail.domain_edges = listed_domain_edges(&view.implicit_edge_details, edge);
        Some(drawn)
    });
    let ghosts = GhostEdges {
        model,
        nodes: anchors.nodes,
        main: containers
            .iter()
            .find(|frame| frame.is_main())
            .map(|frame| frame.rect),
        remap,
        container_id: view.container_node.map_or("", |at| &model[at].id),
    };
    let ghost_edges = [
        ghosts.lines(&view.ghost_system_edges, GhostEdges::outgoing),
        ghosts.lines(&view.caller_ghost_system_edges, GhostEdges::incoming),
        ghosts.lines(&view.ghost_user_edges, GhostEdges::of_user),
        ghosts.lines(&view.ghost_domain_edges, GhostEdges::of_band),
        ghosts.lines(&view.ghost_entity_edges, GhostEdges::of_band),
    ];
    own.chain(ghost_edges.into_iter().flatten()).collect()
}

struct GhostEdges<'a> {
    model: &'a Model,
    nodes: &'a Nodes,
    /// The focus frame, where an edge ends whose card is not on the canvas.
    main: Option<Rect>,
    remap: &'a Remap,
    container_id: &'a str,
}

impl GhostEdges<'_> {
    fn lines(
        &self,
        edges: &[EdgeAt],
        line: impl Fn(&Self, &KrsEdge) -> Option<LayoutEdge>,
    ) -> Vec<LayoutEdge> {
        let lines = edges.iter().filter_map(|&at| line(self, &self.model[at]));
        let ghost = |edge| LayoutEdge {
            ghost: true,
            ..edge
        };
        lines.map(ghost).collect()
    }

    fn card(&self, id: &str) -> Option<Rect> {
        self.nodes.get(id).map(|node| node.rect)
    }

    fn outgoing(&self, edge: &KrsEdge) -> Option<LayoutEdge> {
        let to = self.card(&edge.to)?;
        let from_id = self.remap.of(&edge.from);
        let from = self.card(from_id).or(self.main)?;
        Some(edge.drawn(from_id, &edge.to, right_middle(&from), left_middle(&to)))
    }

    fn incoming(&self, edge: &KrsEdge) -> Option<LayoutEdge> {
        let from = self.card(&edge.from)?;
        let to_id = self.remap.of(&edge.to);
        let to = self.card(to_id).or(self.main)?;
        Some(edge.drawn(&edge.from, to_id, right_middle(&from), left_middle(&to)))
    }

    /// Between a user and the focus frame, level with the user.
    fn of_user(&self, edge: &KrsEdge) -> Option<LayoutEdge> {
        let [from, to] = [&edge.from, &edge.to].map(|end| self.remap.of(end));
        let is_to_user = from == self.container_id;
        let user = self.card(if is_to_user { to } else { from })?;
        let at_user = right_middle(&user);
        let at_frame = Point {
            x: self.main?.x,
            ..at_user
        };
        let (from_point, to_point) = match is_to_user {
            true => (at_frame, at_user),
            false => (at_user, at_frame),
        };
        Some(edge.drawn(from, to, from_point, to_point))
    }

    /// Between a card and a ghost of the band above or below it.
    fn of_band(&self, edge: &KrsEdge) -> Option<LayoutEdge> {
        let [from_id, to_id] = [&edge.from, &edge.to].map(|end| self.remap.of(end));
        let (from, to) = (self.card(from_id)?, self.card(to_id)?);
        let (from_point, to_point) = match from.centre().y < to.centre().y {
            true => (bottom_middle(&from), top_middle(&to)),
            false => (top_middle(&from), bottom_middle(&to)),
        };
        Some(LayoutEdge {
            band: true,
            ..edge.drawn(from_id, to_id, from_point, to_point)
        })
    }
}

impl KrsEdge {
    /// The edge as a line between two points, with what is drawn of it.
    pub fn drawn(&self, from: &str, to: &str, from_point: Point, to_point: Point) -> LayoutEdge {
        LayoutEdge {
            kind: self.kind.clone(),
            detail: EdgeDetail {
                label: self.label.clone(),
                implicit: self.is_implicit(),
                description: self.description.clone(),
                links: self.links.clone().filter(|links| !links.is_empty()),
                facets: self.facets.clone().filter(|facets| !facets.is_empty()),
                ..EdgeDetail::default()
            },
            ..LayoutEdge::straight(from.into(), to.into(), from_point, to_point)
        }
    }
}

impl EdgeAnchors<'_> {
    fn box_of(&self, id: &str) -> Option<Rect> {
        let node = self.nodes.get(id).map(|node| node.rect);
        node.or_else(|| Some(self.expanded_frames?.get(id)?.rect))
    }

    /// The edge from the side of its source that faces its target. `None` where an
    /// end is not on the canvas.
    pub fn compute_edge_points(&self, edge: &KrsEdge) -> Option<LayoutEdge> {
        let (from, to) = (self.box_of(&edge.from)?, self.box_of(&edge.to)?);
        let (from_point, to_point) = self.facing_sides(edge, &from, &to);
        let mut drawn = edge.drawn(&edge.from, &edge.to, from_point, to_point);
        drawn.cyclic = edge.cyclic.unwrap_or(false);
        let detail = &mut drawn.detail;
        detail.cyclic = edge.cyclic;
        detail.written_to.clone_from(&edge.written_to);
        detail.canonical_id.clone_from(&edge.canonical_id);
        detail.synthetic_label = edge.synthetic_label;
        Some(drawn)
    }

    fn facing_sides(&self, edge: &KrsEdge, from: &Rect, to: &Rect) -> (Point, Point) {
        let rightwards = (right_middle(from), left_middle(to));
        let leftwards = (left_middle(from), right_middle(to));
        // A card in a side column is met at its inner side.
        match (self.sides.get(&edge.to), self.sides.get(&edge.from)) {
            (Some(ColumnSide::Right), _) | (None, Some(ColumnSide::Left)) => return rightwards,
            (Some(ColumnSide::Left), _) | (None, Some(ColumnSide::Right)) => return leftwards,
            (None, None) => {}
        }
        let layer = |id: &str| self.layers.get(id).copied().unwrap_or(0);
        let (from_layer, to_layer) = (layer(&edge.from), layer(&edge.to));
        // The width budget can wrap a layer onto several rows: there a line from
        // side to side would run through its own cards.
        let is_same_layer = from_layer == to_layer;
        let is_same_row = from.y < to.bottom() && to.y < from.bottom();
        if is_same_layer && is_same_row {
            return if from.x < to.x { rightwards } else { leftwards };
        }
        if from_layer > to_layer || (is_same_layer && from.y > to.y) {
            (top_middle(from), bottom_middle(to))
        } else {
            (bottom_middle(from), top_middle(to))
        }
    }
}

fn left_middle(rect: &Rect) -> Point {
    Point {
        x: rect.x,
        y: rect.centre().y,
    }
}

fn right_middle(rect: &Rect) -> Point {
    Point {
        x: rect.right(),
        y: rect.centre().y,
    }
}

fn top_middle(rect: &Rect) -> Point {
    Point {
        x: rect.centre().x,
        y: rect.y,
    }
}

fn bottom_middle(rect: &Rect) -> Point {
    Point {
        x: rect.centre().x,
        y: rect.bottom(),
    }
}

/// The ends that face each other of two cards in different systems.
pub fn facing_anchors(from: &Rect, to: &Rect) -> (Point, Point) {
    match to.x < from.x {
        true => (left_middle(from), right_middle(to)),
        false => (right_middle(from), left_middle(to)),
    }
}

/// The domain edges behind an edge between services. One alone is the edge itself
/// and is not listed.
pub fn listed_domain_edges(details: &EdgeDetails, edge: &KrsEdge) -> Option<Vec<Box<RawValue>>> {
    let is_derived = edge.synthetic_label || edge.is_implicit();
    if edge.written_to.is_some() || !is_derived {
        return None;
    }
    let kind = edge.kind.as_deref().unwrap_or("undefined");
    let rows = details.get(&edge_style_key(&edge.from, &edge.to, Some(kind)))?;
    (rows.len() > 1).then(|| rows.clone())
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{nodes, p, rect};
    use super::*;

    fn ends(target: Rect, layers: [usize; 2], side: Option<ColumnSide>) -> (Point, Point) {
        let nodes = nodes(&[("a", rect(0.0, 100.0, 100.0, 40.0)), ("b", target)]);
        let layers = ["a", "b"]
            .map(String::from)
            .into_iter()
            .zip(layers)
            .collect();
        let sides = side
            .map(|side| ("b".to_string(), side))
            .into_iter()
            .collect();
        let anchors = EdgeAnchors {
            nodes: &nodes,
            layers: &layers,
            sides: &sides,
            expanded_frames: None,
        };
        let edge = KrsEdge {
            from: "a".into(),
            to: "b".into(),
            ..KrsEdge::default()
        };
        let drawn = anchors.compute_edge_points(&edge).unwrap();
        (drawn.from_point, drawn.to_point)
    }

    #[test]
    fn an_edge_leaves_the_side_that_faces_its_target() {
        let below = rect(0.0, 200.0, 100.0, 40.0);
        let above = rect(0.0, 0.0, 100.0, 40.0);
        let beside = rect(200.0, 100.0, 100.0, 40.0);
        let down = (p(50.0, 140.0), p(50.0, 200.0));
        let right = (p(100.0, 120.0), p(200.0, 120.0));
        assert_eq!(ends(below, [0, 1], None), down);
        assert_eq!(ends(below, [1, 1], None), down);
        assert_eq!(ends(above, [1, 1], None), (p(50.0, 100.0), p(50.0, 40.0)));
        assert_eq!(ends(beside, [1, 1], None), right);
        assert_eq!(ends(beside, [0, 9], Some(ColumnSide::Right)), right);
    }
}
