//! What a deploy diagram shows (`view/deploy-view-extract.ts`), with the fields the
//! layout reads.

use serde::{Deserialize, Serialize};

use crate::view::deploy_model::UnitAt;

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployViewSlice {
    /// Empty where the model has no deploy block.
    pub deploy_label: String,
    /// The units by what they realize.
    pub containers: Vec<DeployContainer>,
    /// The units that realize nothing.
    pub unclassified_units: Vec<UnitAt>,
    /// The edges between what the containers realize.
    pub ghost_edges: Vec<DeployGhostEdge>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployContainer {
    /// The container's own id. It may be a path, where a bare id names two.
    pub service_id: String,
    pub service_label: String,
    /// The id of the realized node, where that names nothing else.
    pub node_id: Option<String>,
    pub units: Vec<UnitAt>,
    /// Set where every unit is of this kind. Only [`JOB_KIND`] has a band.
    pub kind_band: Option<String>,
}

/// The one kind whose containers stand together, below the others.
pub const JOB_KIND: &str = "job";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployGhostEdge {
    pub from: String,
    pub to: String,
    pub label: Option<String>,
    pub kind: Option<String>,
    /// Set where two revisions are compared: two lines between the same containers
    /// may differ in it.
    pub diff_state: Option<String>,
}
