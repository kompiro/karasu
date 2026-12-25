//! What the panel of a card shows (`buildNodeMetadata()` of `compile.ts`).

use std::collections::{HashMap, HashSet};

use serde::Serialize;

use super::client_storage_metadata::{ClientStorageTarget, StorageUsecases, client_storage};
use crate::annotations::draft_confidence::{DraftState, draft_state};
use crate::annotations::migration_intent::{MigrationIntent, migration_intent};
use crate::group_key::{display_group_id, team_path_of};
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::render::description_summary::summarize_description;
use crate::resolver::bare_id_view::bare_id_view;
use crate::spec::physical_targets::PhysicalTargets;
use crate::view::krs_file::FileIndexes;
use crate::view::model::{Model, NodeAt};
use crate::view::unassigned_system::system_path;
use crate::view::view_slice::{GhostSystem, ViewSlice};

/// What is worked out of a node. The host has the node, and takes the rest from it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeMetadata {
    node: NodeAt,
    #[serde(skip_serializing)]
    id: String,
    /// Where they are not those of the host's node.
    #[serde(skip_serializing_if = "Option::is_none")]
    tags: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    description_summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    team: Option<Team>,
    #[serde(skip_serializing_if = "Option::is_none")]
    migration_intent: Option<MigrationIntent>,
    #[serde(skip_serializing_if = "Option::is_none")]
    draft: Option<DraftState>,
    /// Of a client: who uses each of its storages.
    #[serde(skip_serializing_if = "Option::is_none")]
    usecases: Option<Vec<Option<Vec<String>>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    client_storage: Option<ClientStorageTarget>,
    /// Of a node whose card has a button for it.
    #[serde(skip_serializing_if = "Option::is_none")]
    has_deploy_container: Option<bool>,
    view_path: Vec<String>,
}

#[derive(Debug, Serialize)]
struct Team {
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageMetadata {
    by_path: OrderedMap<String, NodeMetadata>,
    /// For each bare id the place in `by_path` of the node it stands for.
    by_id: Vec<(String, usize)>,
}

/// What of the model the metadata is made from.
pub struct MetadataSources<'a> {
    pub model: &'a Model,
    pub indexes: &'a FileIndexes,
    pub team_labels: Option<&'a OrderedMap<String, String>>,
    pub targets: &'a PhysicalTargets,
    pub usecases: StorageUsecases<'a>,
    /// The ids the deploy view has a container for.
    pub deployed: HashSet<&'a str>,
}

/// The kinds a team owns by name and a deploy container is shown for.
fn has_affordances(kind: &str) -> bool {
    matches!(kind, "service" | "domain" | "client")
}

impl MetadataSources<'_> {
    pub fn of_page(&self, slice: &ViewSlice) -> PageMetadata {
        let model = self.model;
        let ids = |nodes: &[NodeAt]| -> Vec<String> {
            nodes.iter().map(|&at| model[at].id.clone()).collect()
        };
        let canvas = slice.container_node.map_or(Vec::new(), |container| {
            ids(&[&slice.ancestor_chain[..], &[container]].concat())
        });
        let mut by_path = OrderedMap::default();
        let mut add = |at, around: &[String]| {
            let node = self.of_node(at, around);
            by_path.set(node_path_ref_id(&node.view_path), node);
        };

        let expanded = Self::prefixes_of_expanded(slice, &canvas);
        for &at in &slice.child_nodes {
            add(at, expanded.get(&*model[at].id).unwrap_or(&canvas));
        }
        for &at in &slice.ghost_users {
            add(at, &[]);
        }
        for system in slice.systems.iter().map(|&at| &model[at]) {
            for &child in &system.children {
                add(child, system_path(system));
            }
        }
        let ghosts = slice
            .ghost_systems
            .iter()
            .chain(&slice.caller_ghost_systems);
        for ghost in ghosts.flat_map(
            |GhostSystem {
                 visible_services, ..
             }| visible_services,
        ) {
            let around = ghost
                .path
                .split_last()
                .map_or(&[][..], |(_, around)| around);
            add(ghost.node, around);
        }

        let ranking = &self.indexes.node_path_ranking;
        let places = bare_id_view(&by_path, |node: &NodeMetadata| &node.id, Some(ranking));
        let by_id = places
            .into_iter()
            .map(|at| (by_path.entries()[at].1.id.clone(), at));
        PageMetadata {
            by_id: by_id.collect(),
            by_path,
        }
    }

    /// The path around each domain that is drawn in place of its service. TypeScript looks
    /// for the system of the service, which can only be the one the canvas is of.
    fn prefixes_of_expanded<'s>(
        slice: &'s ViewSlice,
        canvas: &[String],
    ) -> HashMap<&'s str, Vec<String>> {
        let frames = slice.expanded_frames.iter();
        let members = frames.flat_map(|frame| {
            let around = [canvas, std::slice::from_ref(&frame.container_id)].concat();
            let ids = frame.member_ids.iter();
            ids.map(move |id| (&**id, around.clone()))
        });
        members.collect()
    }

    fn of_node(&self, at: NodeAt, around: &[String]) -> NodeMetadata {
        let model = self.model;
        let node = &model[at];
        let view_path = [around, std::slice::from_ref(&node.id)].concat();
        let has_affordances = has_affordances(&node.kind);
        let owner = has_affordances.then(|| {
            let owners = &self.indexes.owner_team_keys;
            owners.get(&node_path_ref_id(&view_path))
        });
        let team = owner.flatten().map(|key| Team {
            id: display_group_id(key),
            path: team_path_of(key),
            label: self.team_labels.and_then(|labels| labels.get(key).cloned()),
        });
        let is_storing = node.kind == "client" && !node.properties.resources.is_empty();
        NodeMetadata {
            node: node.original.unwrap_or(at),
            id: node.id.clone(),
            tags: node.original.and(node.tags.clone()),
            description_summary: node.description().map(summarize_description),
            team,
            migration_intent: migration_intent(node),
            draft: draft_state(node),
            usecases: is_storing.then(|| self.usecases.of(model, node)),
            client_storage: client_storage(node, self.targets),
            has_deploy_container: has_affordances.then(|| self.deployed.contains(&*node.id)),
            view_path,
        }
    }
}
