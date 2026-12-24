//! What a view shows (`view/view-slice.ts`), with the fields of its nodes and
//! edges (`types/ast.ts`) the layout reads.

use std::borrow::Cow;
use std::ops::Index;

use serde::Deserialize;
use serde_json::Value;
use serde_json::value::RawValue;

use crate::ordered_map::OrderedMap;

/// A node's place in [`Model::nodes`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize)]
#[serde(transparent)]
pub struct NodeAt(usize);

/// An edge's place in [`Model::edges`]. Two places in the slice with the same
/// one hold one edge, and not two that look alike.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize)]
#[serde(transparent)]
pub struct EdgeAt(usize);

/// The nodes and edges the slice names. A table, so that a deep model is no deep
/// JSON.
#[derive(Default, Deserialize)]
pub struct Model {
    pub nodes: Vec<KrsNode>,
    pub edges: Vec<KrsEdge>,
}

impl Index<NodeAt> for Model {
    type Output = KrsNode;

    fn index(&self, at: NodeAt) -> &KrsNode {
        &self.nodes[at.0]
    }
}

impl Index<EdgeAt> for Model {
    type Output = KrsEdge;

    fn index(&self, at: EdgeAt) -> &KrsEdge {
        &self.edges[at.0]
    }
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct KrsNode {
    pub kind: String,
    pub id: String,
    pub label: Option<String>,
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub annotations: Vec<String>,
    /// Of a card: whether there is something in it.
    #[serde(default, rename = "hasChildren")]
    pub has_children: bool,
    /// Those a system is drawn with, or whose annotations a card may take.
    #[serde(default)]
    pub children: Vec<NodeAt>,
    #[serde(default)]
    pub edges: Vec<EdgeAt>,
    #[serde(default)]
    pub properties: NodeProperties,
}

/// What only a card shows is kept as the JSON it came in.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct NodeProperties {
    pub description: Option<String>,
    #[serde(default)]
    pub links: Vec<Value>,
    /// Of a user.
    pub role: Option<String>,
    /// Of a client.
    #[serde(default)]
    pub resources: Vec<Value>,
    /// Of a client.
    #[serde(default)]
    pub capabilities: Vec<Value>,
}

impl KrsNode {
    pub fn has_tag(&self, tag: &str) -> bool {
        has_tag(self.tags.as_deref(), tag)
    }

    /// The label, or the id where the author gave none.
    pub fn name(&self) -> &str {
        self.label.as_ref().unwrap_or(&self.id)
    }

    /// The description, unless it is empty.
    pub fn description(&self) -> Option<&str> {
        let text = self.properties.description.as_deref();
        text.filter(|text| !text.is_empty())
    }
}

/// An edge as a canvas draws it: `KrsEdge` and the `CardEdge` of `card-edge.ts`.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KrsEdge {
    pub from: String,
    pub to: String,
    /// The path of the node this edge ends on.
    pub target: Option<Vec<String>>,
    pub label: Option<String>,
    pub kind: Option<String>,
    pub tags: Option<Vec<String>>,
    pub cyclic: Option<bool>,
    pub description: Option<String>,
    pub links: Option<Vec<Value>>,
    pub facets: Option<Vec<String>>,
    pub canonical_id: Option<String>,
    /// Whether the label is no text of the author's.
    #[serde(default)]
    pub synthetic_label: bool,
    /// The end the model names, where `to` is the card that holds it.
    #[serde(skip)]
    pub written_to: Option<String>,
}

impl KrsEdge {
    /// Whether the edge between two services comes from edges of their domains.
    pub fn is_implicit(&self) -> bool {
        has_tag(self.tags.as_deref(), "implicit")
    }
}

/// A node on a canvas: one of the model's, or a stub that stands for several.
pub type Card<'a> = Cow<'a, KrsNode>;

/// An edge on a canvas: one of the model's, or one turned to another end.
pub type CardEdge<'a> = Cow<'a, KrsEdge>;

fn has_tag(tags: Option<&[String]>, tag: &str) -> bool {
    tags.is_some_and(|tags| tags.iter().any(|own| own == tag))
}

/// The domain edges behind an aggregated edge, by the edge's key. They go
/// back to the host as they are, the order of their fields included.
pub type EdgeDetails = OrderedMap<String, Vec<Box<RawValue>>>;

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewSlice {
    pub container_node: Option<NodeAt>,
    pub child_nodes: Vec<NodeAt>,
    pub child_edges: Vec<EdgeAt>,
    pub ancestor_chain: Vec<NodeAt>,
    pub ghost_users: Vec<NodeAt>,
    pub ghost_user_edges: Vec<EdgeAt>,
    pub systems: Vec<NodeAt>,
    pub cross_system_edges: Vec<EdgeAt>,
    pub ghost_systems: Vec<GhostSystem>,
    pub ghost_system_edges: Vec<EdgeAt>,
    pub caller_ghost_systems: Vec<GhostSystem>,
    pub caller_ghost_system_edges: Vec<EdgeAt>,
    pub ghost_domains: Vec<GhostDomain>,
    pub ghost_domain_edges: Vec<EdgeAt>,
    pub ghost_entities: Vec<GhostEntity>,
    pub ghost_entity_edges: Vec<EdgeAt>,
    pub resource_label_map: OrderedMap<String, String>,
    pub implicit_edge_details: EdgeDetails,
    /// Only of the root view, by the key of the system's frame.
    pub system_edges: Option<OrderedMap<String, SystemFrameEdges>>,
    pub expanded_frames: Vec<ExpandedFrame>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostSystem {
    pub system_node: NodeAt,
    pub visible_services: Vec<GhostService>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostService {
    pub node: NodeAt,
    /// The full path, which names the card.
    pub path: Vec<String>,
    pub sub_label: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostDomain {
    pub node: NodeAt,
    /// The card's id, and the ghost's end of its edges.
    pub key: String,
    pub path: Vec<String>,
    pub parent_service_label: String,
    pub parent_service_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostEntity {
    pub node: NodeAt,
    /// The card's id, and the ghost's end of its edges.
    pub key: String,
    pub path: Vec<String>,
    pub parent_domain_label: String,
    pub parent_domain_id: String,
}

/// The edges inside the frame of one system.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFrameEdges {
    pub edges: Vec<EdgeAt>,
    #[serde(default)]
    pub implicit_edge_details: EdgeDetails,
    pub edge_diff_state: Option<OrderedMap<String, String>>,
}

/// A container whose children are drawn on the canvas, in a frame.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpandedFrame {
    pub container_id: String,
    pub label: String,
    pub member_ids: Vec<String>,
}

/// Nodes and edges for the tests of the passes.
#[cfg(test)]
pub mod samples {
    use super::*;

    pub fn node<'a>(kind: &str, id: &str) -> Card<'a> {
        Cow::Owned(KrsNode {
            kind: kind.into(),
            id: id.into(),
            ..KrsNode::default()
        })
    }

    pub fn edges<'a>(pairs: &[(&str, &str)]) -> Vec<CardEdge<'a>> {
        let edge = |&(from, to): &(&str, &str)| {
            Cow::Owned(KrsEdge {
                from: from.into(),
                to: to.into(),
                kind: Some("sync".into()),
                ..KrsEdge::default()
            })
        };
        pairs.iter().map(edge).collect()
    }
}
