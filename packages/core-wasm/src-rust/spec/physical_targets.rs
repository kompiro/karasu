//! What a `<Parent>.<Child>` reference can name in a whole model: the index of
//! `packages/core/src/spec/infra-index.ts` with the labels. `infra_index.rs` is the part
//! of it the parser asks, over its own nodes.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::ordered_map::OrderedMap;
use crate::view::model::{FileLists, Model, NodeAt, StorageAt};

/// The nodes in an infra block by their id: the first of each.
pub type Leaves = OrderedMap<String, NodeAt>;
/// The storages of the clients of one id. Two under one id are two clients', and no
/// reference can tell them apart.
pub type Storages = OrderedMap<String, Vec<StorageAt>>;

/// In the order of the columns of a matrix.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InfraKind {
    Database,
    Queue,
    Storage,
}

impl InfraKind {
    fn of(kind: &str) -> Option<Self> {
        match kind {
            "database" => Some(Self::Database),
            "queue" => Some(Self::Queue),
            "storage" => Some(Self::Storage),
            _ => None,
        }
    }
}

pub struct PhysicalTargets {
    /// A block written twice has the leaves of both.
    pub infra: OrderedMap<String, Leaves>,
    /// The kind of each block of `infra`: that of its first declaration.
    pub infra_kinds: HashMap<String, InfraKind>,
    /// Without the clients an infra block shares its id with.
    pub clients: OrderedMap<String, Storages>,
}

impl PhysicalTargets {
    pub fn new(model: &Model, file: &FileLists) -> Self {
        let roots = [
            &file.systems[..],
            &file.services,
            &file.clients,
            &file.domains,
            &file.databases,
            &file.queues,
            &file.storages,
        ]
        .concat();
        let (infra, infra_kinds) = declared_infra(model, &roots);
        let clients = declared_clients(model, &roots).into_entries().into_iter();
        let clients = clients.filter(|(id, _)| !infra.contains_key(id)).collect();
        Self {
            infra,
            infra_kinds,
            clients,
        }
    }
}

/// What a canvas and a matrix call a client's storage.
pub fn client_storage_label(storage: &Value) -> String {
    let text = |name: &str| storage[name].as_str().unwrap_or_default();
    format!("{} ({})", text("name"), text("storageKind"))
}

fn declared_infra(
    model: &Model,
    roots: &[NodeAt],
) -> (OrderedMap<String, Leaves>, HashMap<String, InfraKind>) {
    let mut infra: OrderedMap<String, Leaves> = OrderedMap::default();
    let mut kinds = HashMap::new();
    for at in model.walk(roots, |node| InfraKind::of(&node.kind).is_none()) {
        let block = &model[at];
        let Some(kind) = InfraKind::of(&block.kind) else {
            continue;
        };
        kinds.entry(block.id.clone()).or_insert(kind);
        let leaves = infra.or_default(block.id.clone());
        for &leaf in &block.children {
            if !leaves.contains_key(&model[leaf].id) {
                leaves.set(model[leaf].id.clone(), leaf);
            }
        }
    }
    (infra, kinds)
}

fn declared_clients(model: &Model, roots: &[NodeAt]) -> OrderedMap<String, Storages> {
    let mut clients: OrderedMap<String, Storages> = OrderedMap::default();
    // One client that several imports bring is there as copies with the same storages.
    let mut seen = HashSet::new();
    for at in model.walk(roots, |node| node.kind != "client") {
        let client = &model[at];
        if client.kind != "client" {
            continue;
        }
        let storages = clients.or_default(client.id.clone());
        let mut ids_here = HashSet::new();
        for &storage in &client.properties.resources {
            if !seen.insert(storage) {
                continue;
            }
            if let Some(id) = model[storage]["id"].as_str()
                && ids_here.insert(id)
            {
                storages.or_default(id.into()).push(storage);
            }
        }
    }
    clients
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::view::model::samples::model_of;

    #[test]
    fn a_storage_counts_once_for_all_copies_and_an_infra_block_hides_a_client() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2, 3, 4]},
            {"kind": "client", "id": "Web", "properties": {"resources": [0, 1]}},
            {"kind": "client", "id": "Web", "properties": {"resources": [0, 2, 3]}},
            {"kind": "client", "id": "Db", "properties": {"resources": [4]}},
            {"kind": "database", "id": "Db", "children": [5]},
            {"kind": "table", "id": "T"}
        ]);
        let (mut model, file) = model_of(nodes, &[], &[0]);
        let ids = ["a", "a", "b", "a", "c"];
        model.storages = ids.iter().map(|id| json!({"id": id})).collect();
        let targets = PhysicalTargets::new(&model, &file);
        assert_eq!(targets.clients.entries().len(), 1);
        let web = targets.clients.get("Web").unwrap();
        // The second `a` in the first client is none; that of the second client is.
        assert_eq!(web.get("a").unwrap().len(), 2);
        assert_eq!(web.get("b").unwrap().len(), 1);
        assert!(targets.infra.get("Db").unwrap().contains_key("T"));
    }
}
