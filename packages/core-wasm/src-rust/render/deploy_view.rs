//! What a deploy diagram shows (`view/deploy-view-extract.ts`), with the fields the
//! layout reads.

use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployViewSlice {
    /// Empty where the model has no deploy block.
    pub deploy_label: String,
    /// The units by what they realize.
    pub containers: Vec<DeployContainer>,
    /// The units that realize nothing.
    pub unclassified_units: Vec<DeployUnit>,
    /// The edges between what the containers realize.
    pub ghost_edges: Vec<DeployGhostEdge>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployContainer {
    /// The container's own id. It may be a path, where a bare id names two.
    pub service_id: String,
    pub service_label: String,
    /// The id of the realized node, where that names nothing else.
    pub node_id: Option<String>,
    pub units: Vec<DeployUnit>,
    /// Set where every unit is of this kind. Only [`JOB_KIND`] has a band.
    pub kind_band: Option<String>,
}

/// The one kind whose containers stand together, below the others.
pub const JOB_KIND: &str = "job";

/// `DeployNode` of `types/ast.ts`.
#[derive(Debug, Default, Deserialize)]
pub struct DeployUnit {
    pub kind: String,
    pub id: String,
    pub label: Option<String>,
    pub properties: DeployUnitProperties,
}

#[derive(Debug, Default, Deserialize)]
pub struct DeployUnitProperties {
    pub runtime: Option<String>,
    #[serde(rename = "type")]
    pub store_type: Option<String>,
    pub image: Option<String>,
    pub schedule: Option<String>,
}

impl DeployUnit {
    /// The label, or the id where the author gave none.
    pub fn name(&self) -> &str {
        self.label.as_ref().unwrap_or(&self.id)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployGhostEdge {
    pub from: String,
    pub to: String,
    pub label: Option<String>,
    /// Set where two revisions are compared: two lines between the same containers
    /// may differ in it.
    pub diff_state: Option<String>,
}
