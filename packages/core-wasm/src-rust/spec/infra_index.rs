//! What a `<Parent>.<Child>` reference can name (`packages/core/src/spec/infra-index.ts`):
//! the leaves of the infra blocks and the storages clients declare with an id.

use std::collections::{HashMap, HashSet};

use crate::ast::{KrsNode, NodeKind};

#[derive(Default)]
pub struct PhysicalTargets<'f> {
    /// The leaf ids of each block. A block written twice has the leaves of both.
    infra: HashMap<&'f str, HashSet<&'f str>>,
    /// How many client nodes of an id declare each storage id.
    clients: HashMap<&'f str, HashMap<&'f str, usize>>,
}

/// What a reference that names nothing lacks.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Missing {
    Block,
    /// The parent is there, and is of this kind.
    Leaf(&'static str),
}

impl Missing {
    pub fn name(self) -> &'static str {
        match self {
            Self::Block => "block",
            Self::Leaf(_) => "leaf",
        }
    }
}

pub enum PhysicalRef {
    Infra {
        shadows_client: bool,
    },
    Client,
    /// Two clients of the parent id declare the child.
    Ambiguous,
    Unresolved {
        missing: Missing,
        shadows_client: bool,
    },
}

impl<'f> PhysicalTargets<'f> {
    pub fn new<'t: 'f>(roots: impl Iterator<Item = &'f KrsNode<'t>>) -> Self {
        let mut targets = Self::default();
        roots.for_each(|root| targets.visit(root));
        targets
    }

    fn visit<'t: 'f>(&mut self, node: &'f KrsNode<'t>) {
        if node.kind.is_infra() {
            let leaves = self.infra.entry(&node.id).or_default();
            leaves.extend(node.children.iter().map(|leaf| &*leaf.id));
        } else if node.kind == NodeKind::Client {
            let storages = self.clients.entry(&node.id).or_default();
            let resources = node.properties.resources.iter().flatten();
            // The second declaration of an id in one client is no second target.
            let ids: HashSet<&str> = resources.filter_map(|resource| resource.id).collect();
            for id in ids {
                *storages.entry(id).or_default() += 1;
            }
        } else {
            node.children.iter().for_each(|child| self.visit(child));
        }
    }

    /// What an entity's `table` lacks. It maps to an infra leaf only.
    pub fn missing_table(&self, parent: &str, child: &str) -> Option<Missing> {
        match self.infra.get(parent) {
            None => Some(Missing::Block),
            Some(leaves) if leaves.contains(child) => None,
            Some(_) => Some(Missing::Leaf("infra")),
        }
    }

    /// An infra block comes before a client of the same id, whose storages
    /// nothing can then name.
    pub fn resolve(&self, parent: &str, child: &str) -> PhysicalRef {
        let client = self.clients.get(parent);
        if let Some(leaves) = self.infra.get(parent) {
            let shadows_client = client.is_some_and(|storages| !storages.is_empty());
            if leaves.contains(child) {
                return PhysicalRef::Infra { shadows_client };
            }
            return PhysicalRef::Unresolved {
                missing: Missing::Leaf("infra"),
                shadows_client,
            };
        }
        let missing = match client.map(|storages| storages.get(child)) {
            None => Missing::Block,
            Some(None) => Missing::Leaf("client"),
            Some(Some(1)) => return PhysicalRef::Client,
            Some(Some(_)) => return PhysicalRef::Ambiguous,
        };
        PhysicalRef::Unresolved {
            missing,
            shadows_client: false,
        }
    }
}
