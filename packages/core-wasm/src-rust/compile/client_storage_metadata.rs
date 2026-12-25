//! Who uses what the clients store (`client-storage-metadata.ts`).

use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::ordered_map::OrderedSet;
use crate::spec::physical_targets::PhysicalTargets;
use crate::view::model::{FileLists, KrsNode, Model, StorageAt};

/// The labels of the usecases by the client and the storage they name.
pub struct StorageUsecases<'m>(HashMap<(&'m str, &'m str), OrderedSet<&'m str>>);

impl<'m> StorageUsecases<'m> {
    pub fn new(model: &'m Model, file: &FileLists, targets: &PhysicalTargets) -> Self {
        let mut usecases: HashMap<_, OrderedSet<&str>> = HashMap::new();
        if targets.clients.is_empty() {
            return Self(usecases);
        }
        for at in model.walk(&file.roots(), |_| true) {
            let usecase = &model[at];
            if usecase.kind != "usecase" {
                continue;
            }
            for child in usecase.children.iter().map(|&child| &model[child]) {
                let named = child
                    .reference
                    .as_ref()
                    .filter(|_| child.kind == "resource");
                if let Some(named) = named
                    && targets
                        .client_storage(&named.parent, &named.child)
                        .is_some()
                {
                    let key = (&*named.parent, &*named.child);
                    usecases.entry(key).or_default().extend([usecase.name()]);
                }
            }
        }
        Self(usecases)
    }

    /// For each storage of a client the usecases that name it. Of two storages with one id
    /// a reference means the first.
    pub fn of(&self, model: &Model, client: &KrsNode) -> Vec<Option<Vec<String>>> {
        let mut seen = HashSet::new();
        let storages = client.properties.resources.iter().map(|&at| {
            let id = model[at]["id"].as_str().filter(|&id| seen.insert(id))?;
            let own = self.0.get(&(&*client.id, id))?.items().iter();
            Some(own.map(|&label| label.into()).collect())
        });
        storages.collect()
    }
}

/// The storage of a client a resource names.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientStorageTarget {
    client_id: String,
    storage: StorageAt,
}

pub fn client_storage(node: &KrsNode, targets: &PhysicalTargets) -> Option<ClientStorageTarget> {
    let named = node
        .reference
        .as_ref()
        .filter(|_| node.kind == "resource")?;
    Some(ClientStorageTarget {
        client_id: named.parent.clone(),
        storage: targets.client_storage(&named.parent, &named.child)?,
    })
}
