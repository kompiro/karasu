//! What a view shows (`view/view-slice.ts`).

use std::borrow::Cow;
use std::rc::Rc;

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::value::RawValue;

use super::model::{EdgeAt, NodeAt};
use crate::ordered_map::OrderedMap;

/// The domain edges behind an aggregated edge, by the edge's key. They go
/// back to the host as they are, the order of their fields included.
pub type EdgeDetails = OrderedMap<String, Vec<Box<RawValue>>>;

/// A domain edge as [`EdgeDetails`] holds it.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainEdgeDetail<'a> {
    #[serde(borrow)]
    pub from_domain_id: Cow<'a, str>,
    #[serde(borrow)]
    pub from_domain_label: Cow<'a, str>,
    #[serde(borrow)]
    pub to_domain_id: Cow<'a, str>,
    #[serde(borrow)]
    pub to_domain_label: Cow<'a, str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<Cow<'a, str>>,
    /// Set where two revisions are compared.
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    pub diff_state: Option<&'static str>,
}

#[derive(Default, Serialize, Deserialize)]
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
    /// One map for all pages of a model.
    #[serde(skip_serializing, deserialize_with = "shared")]
    pub resource_label_map: Rc<OrderedMap<String, String>>,
    pub implicit_edge_details: EdgeDetails,
    /// Only of the root view, by the key of the system's frame.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub system_edges: Option<OrderedMap<String, SystemFrameEdges>>,
    pub expanded_frames: Vec<ExpandedFrame>,
}

fn shared<'de, D: Deserializer<'de>, T: Deserialize<'de>>(input: D) -> Result<Rc<T>, D::Error> {
    T::deserialize(input).map(Rc::new)
}

impl ViewSlice {
    /// `emptySlice()`: the page of a path that leads nowhere.
    pub fn empty(resource_label_map: Rc<OrderedMap<String, String>>) -> Self {
        Self {
            resource_label_map,
            system_edges: Some(OrderedMap::default()),
            ..Self::default()
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostSystem {
    pub system_node: NodeAt,
    pub visible_services: Vec<GhostService>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostService {
    pub node: NodeAt,
    /// The full path, which names the card.
    pub path: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sub_label: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GhostDomain {
    pub node: NodeAt,
    /// The card's id, and the ghost's end of its edges.
    pub key: String,
    pub path: Vec<String>,
    pub parent_service_label: String,
    pub parent_service_id: String,
}

#[derive(Serialize, Deserialize)]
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
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemFrameEdges {
    pub edges: Vec<EdgeAt>,
    #[serde(default)]
    pub implicit_edge_details: EdgeDetails,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub edge_diff_state: Option<OrderedMap<String, String>>,
}

/// A container whose children are drawn on the canvas, in a frame.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpandedFrame {
    pub container_id: String,
    pub label: String,
    pub member_ids: Vec<String>,
}
