//! The indexes and checks made once every declaration is read
//! (`packages/core/src/parser/finalize-file.ts`).

use std::collections::HashSet;

use serde::Serialize;

use super::cyclic_dependencies::mark_cyclic_edges;
use super::owner_index::index_owners;
use super::physical_ref_validation::validate_physical_refs;
use super::reference_validation::{
    DeclaredNodes, FacetsById, FacetsByPath, build_boundary_membership, build_facet_indexes,
    build_node_path_ranking, build_scoped_boundary_membership, validate_contains_references,
    validate_facet_declarations, validate_owns_references, validate_realizes_references,
    validate_scoped_contains_references,
};
use crate::ast::{DeployBlock, KrsFile, KrsNode};
use crate::diagnostic::{Diagnostic, Severity, params};
use crate::ordered_map::OrderedMap;
use crate::resolver::edge_target::settle_edge_targets;

/// The derived fields of a `KrsFile`. `nodePathIndex` is not among them: it is
/// the first path of each `nodePathRanking` entry, and the host takes it from there.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Indexes<'f> {
    pub owner_index: OrderedMap<String, &'f str>,
    pub owner_team_keys: OrderedMap<String, String>,
    pub boundary_membership: OrderedMap<String, Vec<&'f str>>,
    pub scoped_boundary_membership: OrderedMap<String, OrderedMap<&'f str, Vec<&'f str>>>,
    pub facet_index: FacetsById<'f>,
    pub facet_index_by_path: FacetsByPath<'f>,
    pub node_path_ranking: Vec<(&'f str, Vec<Vec<&'f str>>)>,
}

/// Builds the indexes, and writes `target` and `cyclic` on the edges. The checks
/// append their diagnostics in the order the TypeScript runs them in.
pub fn finalize_file<'f, 't>(
    file: &'f KrsFile<'t>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) -> Indexes<'f> {
    let declared = DeclaredNodes::new(file);
    let owners = index_owners(file, &declared, diagnostics);
    let boundary_membership = build_boundary_membership(file, &declared, diagnostics);
    settle_edge_targets(&declared);
    mark_cyclic_edges(file);
    let (facet_index_by_path, facet_index) = build_facet_indexes(&declared);
    let scoped_boundary_membership = build_scoped_boundary_membership(&declared, diagnostics);
    let parents = file
        .services
        .iter()
        .chain(&file.databases)
        .chain(&file.queues)
        .chain(&file.storages)
        .chain(&file.systems)
        .chain(&file.domains);
    for parent in parents {
        collect_node_ids(&parent.children, diagnostics);
    }
    for deploy in &file.deploys {
        collect_deploy_node_ids(deploy, diagnostics);
    }
    let node_path_ranking = build_node_path_ranking(&declared, diagnostics);
    validate_owns_references(file, &declared, diagnostics);
    validate_contains_references(file, &declared, diagnostics);
    validate_scoped_contains_references(file, &declared, diagnostics);
    validate_realizes_references(file, &declared, diagnostics);
    validate_physical_refs(file, &declared, diagnostics);
    validate_facet_declarations(&file.facets, diagnostics);
    Indexes {
        owner_index: owners.team_ids,
        owner_team_keys: owners.team_keys,
        boundary_membership,
        scoped_boundary_membership,
        facet_index,
        facet_index_by_path,
        node_path_ranking,
    }
}

/// Reports each node whose id an earlier child of the same parent has.
fn collect_node_ids<'t>(nodes: &[KrsNode<'t>], diagnostics: &mut Vec<Diagnostic<'t>>) {
    let mut seen = HashSet::new();
    for node in nodes {
        if !seen.insert(&*node.id) {
            diagnostics.push(Diagnostic::new(
                Severity::Error,
                "duplicate-node-id-parent",
                params!["nodeId" => node.id.clone()],
                node.loc,
            ));
        }
        collect_node_ids(&node.children, diagnostics);
    }
}

fn collect_deploy_node_ids<'t>(deploy: &DeployBlock<'t>, diagnostics: &mut Vec<Diagnostic<'t>>) {
    let mut seen = HashSet::new();
    for node in &deploy.nodes {
        if !seen.insert(node.id) {
            diagnostics.push(Diagnostic::new(
                Severity::Error,
                "duplicate-node-in-deploy",
                params!["nodeId" => node.id, "deployId" => deploy.id],
                node.loc,
            ));
        }
    }
}
