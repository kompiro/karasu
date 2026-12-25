//! The deploy blocks of a model as tables (`DeployBlock` and `DeployNode` of
//! `types/ast.ts`), with the fields their readers in Rust need.

use std::ops::Index;

use serde::{Deserialize, Serialize};

/// A unit's place in [`DeployModel::units`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct UnitAt(usize);

#[derive(Default, Deserialize)]
pub struct DeployModel {
    pub blocks: Vec<DeployBlock>,
    pub units: Vec<DeployUnit>,
}

#[derive(Debug, Deserialize)]
pub struct DeployBlock {
    pub id: String,
    pub label: Option<String>,
    pub units: Vec<UnitAt>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct DeployUnit {
    pub kind: String,
    pub id: String,
    pub label: Option<String>,
    pub properties: DeployUnitProperties,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct DeployUnitProperties {
    pub runtime: Option<String>,
    #[serde(rename = "type")]
    pub store_type: Option<String>,
    pub image: Option<String>,
    pub schedule: Option<String>,
    pub realizes: Option<Vec<RealizesTarget>>,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct RealizesTarget {
    /// As the author wrote it: the end of the path of a node.
    pub path: Vec<String>,
}

impl DeployUnit {
    /// The label, or the id where the author gave none.
    pub fn name(&self) -> &str {
        self.label.as_ref().unwrap_or(&self.id)
    }
}

impl UnitAt {
    /// The place after the table was put behind one with `count` units.
    pub fn behind(self, count: usize) -> Self {
        Self(self.0 + count)
    }
}

impl Index<UnitAt> for DeployModel {
    type Output = DeployUnit;

    fn index(&self, at: UnitAt) -> &DeployUnit {
        &self.units[at.0]
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn reads_units_with_and_without_what_is_optional() {
        let deploy: DeployModel = serde_json::from_value(json!({
            "blocks": [{"id": "prod", "label": "Production", "units": [1, 0]}, {"id": "dev", "units": []}],
            "units": [
                {"kind": "job", "id": "batch", "properties": {}},
                {"kind": "store", "id": "db", "label": "DB", "properties": {
                    "runtime": "pg", "type": "rds", "image": "pg:16", "schedule": "daily",
                    "realizes": [{"path": ["Shop", "Db"]}, {"path": ["Log"]}]
                }}
            ]
        }))
        .unwrap();
        let [prod, dev] = &deploy.blocks[..] else {
            panic!("two blocks");
        };
        assert_eq!(
            (prod.label.as_deref(), &dev.label),
            (Some("Production"), &None)
        );
        let units: Vec<_> = prod.units.iter().map(|&at| deploy[at].name()).collect();
        assert_eq!(units, ["DB", "batch"]);
        let store = &deploy[prod.units[0]].properties;
        assert_eq!(store.store_type.as_deref(), Some("rds"));
        assert_eq!(store.realizes.as_ref().unwrap()[0].path, ["Shop", "Db"]);
        assert_eq!(deploy[prod.units[1]].properties.realizes, None);
    }
}
