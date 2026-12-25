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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalTargets {
    /// A block written twice has the leaves of both.
    pub infra: OrderedMap<String, Leaves>,
    /// The kind of each block of `infra`: that of its first declaration.
    pub infra_kinds: HashMap<String, InfraKind>,
    /// Without the clients an infra block shares its id with.
    pub clients: OrderedMap<String, Storages>,
    /// Of each of `clients` the storages without an id, which no reference can name.
    unidentified: OrderedMap<String, Vec<StorageAt>>,
    /// The clients left out of `clients` that have a storage with an id.
    shadowed_clients: Vec<String>,
}

impl PhysicalTargets {
    pub fn new(model: &Model, file: &FileLists) -> Self {
        let roots = file.roots();
        let (infra, infra_kinds) = declared_infra(model, &roots);
        let mut clients = OrderedMap::default();
        let mut unidentified = OrderedMap::default();
        let mut shadowed_clients = Vec::new();
        for (id, client) in declared_clients(model, &roots).into_entries() {
            if !infra.contains_key(&id) {
                clients.set(id.clone(), client.storages);
                unidentified.set(id, client.unidentified);
            } else if !client.storages.is_empty() {
                shadowed_clients.push(id);
            }
        }
        Self {
            infra,
            infra_kinds,
            clients,
            unidentified,
            shadowed_clients,
        }
    }

    /// The storage `<parent>.<child>` names, where it is that of one client.
    pub fn client_storage(&self, parent: &str, child: &str) -> Option<StorageAt> {
        match self.clients.get(parent)?.get(child)?[..] {
            [only] => Some(only),
            _ => None,
        }
    }
}

/// What the clients of one id store.
#[derive(Default)]
struct DeclaredClient {
    storages: Storages,
    unidentified: Vec<StorageAt>,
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

fn declared_clients(model: &Model, roots: &[NodeAt]) -> OrderedMap<String, DeclaredClient> {
    let mut clients: OrderedMap<String, DeclaredClient> = OrderedMap::default();
    // One client that several imports bring is there as copies with the same storages.
    let mut seen = HashSet::new();
    for at in model.walk(roots, |node| node.kind != "client") {
        let client = &model[at];
        if client.kind != "client" {
            continue;
        }
        let declared = clients.or_default(client.id.clone());
        let mut ids_here = HashSet::new();
        for &storage in &client.properties.resources {
            if !seen.insert(storage) {
                continue;
            }
            match model[storage]["id"].as_str() {
                None => declared.unidentified.push(storage),
                Some(id) if ids_here.insert(id) => {
                    declared.storages.or_default(id.into()).push(storage);
                }
                Some(_) => {}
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
        assert!(targets.client_storage("Web", "a").is_none());
        assert!(targets.client_storage("Web", "b").is_some());
        assert_eq!(targets.shadowed_clients, ["Db"]);
    }
}
