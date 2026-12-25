//! Which entity a bare `resource` means (`packages/core/src/resolver/resource-entity.ts`).

use std::collections::HashMap;

use crate::view::model::{KrsNode, Model, NodeAt};

struct Declared {
    first: NodeAt,
    is_ambiguous: bool,
}

/// The entities of the whole model by their id. A declaration that stands in several
/// systems is one entity, which its `loc` tells.
pub struct EntityResolver {
    by_id: HashMap<String, Declared>,
}

impl EntityResolver {
    pub fn new(model: &Model, roots: &[NodeAt]) -> Self {
        let mut by_id: HashMap<String, Declared> = HashMap::new();
        for at in model.walk(roots, |_| true) {
            let node = &model[at];
            if node.kind != "entity" {
                continue;
            }
            match by_id.get_mut(&node.id) {
                Some(declared) => declared.is_ambiguous |= model[declared.first].loc != node.loc,
                None => {
                    let declared = Declared {
                        first: at,
                        is_ambiguous: false,
                    };
                    by_id.insert(node.id.clone(), declared);
                }
            }
        }
        Self { by_id }
    }

    /// The entity of a resource that names no table or the like itself.
    pub fn entity_of<'m>(&self, model: &'m Model, resource: &KrsNode) -> Option<&'m KrsNode> {
        if resource.reference.is_some() {
            return None;
        }
        let declared = self.by_id.get(&resource.id)?;
        (!declared.is_ambiguous).then(|| &model[declared.first])
    }

    /// The parent the resource names, itself or by its entity. It is a store only where
    /// the caller finds an infra block of that id: it may be a client, or nothing.
    pub fn infra_parent<'m>(&self, model: &'m Model, resource: &'m KrsNode) -> Option<&'m str> {
        let table = || self.entity_of(model, resource)?.table_ref.as_ref();
        let names = resource.reference.as_ref().or_else(table)?;
        Some(&names.parent)
    }
}
