//! The one team that owns each node (`packages/core/src/parser/owner-index.ts`).

use super::node_path::node_path_key;
use super::reference_validation::{DeclaredNodes, migration_priority};
use crate::ast::KrsFile;
use crate::diagnostic::{Diagnostic, Severity, params};
use crate::group_key::{for_each_team, team_key};
use crate::ordered_map::OrderedMap;

/// The owner of each node, by the node's full path.
#[derive(Default)]
pub struct OwnerIndexes<'f> {
    /// The owner by its [`team_key`].
    pub team_keys: OrderedMap<String, String>,
    /// The owner by its bare id.
    pub team_ids: OrderedMap<String, &'f str>,
}

struct Owner<'t> {
    key: String,
    id: &'t str,
    priority: u8,
}

/// Of several owners the migration's target wins, then the first. Each reference
/// that meets another owner is reported once.
pub fn index_owners<'f, 't>(
    file: &'f KrsFile<'t>,
    declared: &DeclaredNodes<'f, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) -> OwnerIndexes<'f> {
    let mut owners: OrderedMap<String, Owner<'t>> = OrderedMap::default();
    for_each_team(&file.organizations, |team, path| {
        let priority = migration_priority(&team.annotations);
        let team_key = team_key(path);
        let claim = || Owner {
            key: team_key.clone(),
            id: team.id,
            priority,
        };
        for owned in &team.properties.owns {
            let mut existing_team = None;
            for node in declared.claim_keys(owned, &declared.resolve(owned)) {
                let Some(owner) = owners.get_mut(&node) else {
                    owners.set(node, claim());
                    continue;
                };
                if owner.key == team_key {
                    continue;
                }
                if priority > owner.priority {
                    *owner = claim();
                }
                existing_team.get_or_insert(owner.id);
            }
            if let Some(existing_team) = existing_team {
                diagnostics.push(Diagnostic::new(
                    Severity::Info,
                    "duplicate-owner-assignment",
                    params!["nodeId" => node_path_key(owned), "existingTeam" => existing_team],
                    team.loc,
                ));
            }
        }
    });
    let mut indexes = OwnerIndexes::default();
    for (node, owner) in owners.into_entries() {
        indexes.team_ids.set(node.clone(), owner.id);
        indexes.team_keys.set(node, owner.key);
    }
    indexes
}
