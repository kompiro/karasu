//! What the panel of a deploy unit shows (`deploy-node-metadata.ts`).

use serde::Serialize;

use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_key;
use crate::render::deploy_view::DeployViewSlice;
use crate::view::deploy_model::{DeployModel, DeployUnit};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitMetadata {
    kind: String,
    /// The id, whatever label the unit has.
    label: String,
    links: [(); 0],
    tags: [(); 0],
    annotations: [(); 0],
    has_children: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    runtime: Option<String>,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    store_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    schedule: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    realizes: Option<Vec<String>>,
}

fn metadata_of(unit: &DeployUnit) -> UnitMetadata {
    let own = &unit.properties;
    let realizes = own.realizes.as_ref();
    UnitMetadata {
        kind: unit.kind.clone(),
        label: unit.id.clone(),
        links: [],
        tags: [],
        annotations: [],
        has_children: false,
        runtime: own.runtime.clone(),
        store_type: own.store_type.clone(),
        image: own.image.clone(),
        schedule: own.schedule.clone(),
        realizes: realizes.map(|own| own.iter().map(|own| node_path_key(&own.path)).collect()),
    }
}

/// By the id of the card, which names the container the unit is in.
pub fn deploy_node_metadata(
    deploy: &DeployModel,
    slice: &DeployViewSlice,
) -> OrderedMap<String, UnitMetadata> {
    let contained = slice.containers.iter().flat_map(|container| {
        let units = container.units.iter().map(|&at| &deploy[at]);
        units.map(|unit| {
            let key = format!("{}::{}", container.service_id, unit.id);
            (key, metadata_of(unit))
        })
    });
    let others = slice.unclassified_units.iter().map(|&at| &deploy[at]);
    let others = others.map(|unit| (unit.id.clone(), metadata_of(unit)));
    contained.chain(others).collect()
}
