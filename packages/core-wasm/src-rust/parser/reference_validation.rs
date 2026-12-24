//! The indexes keyed by node and the checks of references to nodes
//! (`packages/core/src/parser/reference-validation.ts`).

use std::collections::{HashMap, HashSet};

use super::node_path::{node_path_key, node_path_ref_id};
use crate::ast::{FacetBlock, KrsFile, KrsNode, NodeKind, TeamNode, Text};
use crate::diagnostic::{Candidate, Diagnostic, Params, Severity, params};
use crate::ordered_map::OrderedMap;

/// A node's place in [`DeclaredNodes`].
pub type NodeAt = usize;

/// One declared node with its place in the model.
pub struct DeclaredNode<'f, 't> {
    pub node: &'f KrsNode<'t>,
    pub parent: Option<NodeAt>,
    /// The top-level block it is in, or itself.
    pub root: NodeAt,
    /// How many segments its full path has.
    pub depth: usize,
    /// Stands for the full path: two nodes have the same number when their
    /// paths are equal, whatever their kinds.
    pub path_id: usize,
}

/// Every declared node, each parent before its children, in the order
/// `collectDeclaredNodePaths` walks them in.
pub struct DeclaredNodes<'f, 't> {
    pub nodes: Vec<DeclaredNode<'f, 't>>,
    by_id: HashMap<&'f str, Vec<NodeAt>>,
    path_ids: HashMap<(Option<usize>, &'f str), usize>,
}

impl<'f, 't> DeclaredNodes<'f, 't> {
    pub fn new(file: &'f KrsFile<'t>) -> Self {
        let mut declared = Self {
            nodes: Vec::new(),
            by_id: HashMap::new(),
            path_ids: HashMap::new(),
        };
        let buckets = [
            &file.systems,
            &file.services,
            &file.clients,
            &file.domains,
            &file.databases,
            &file.queues,
            &file.storages,
        ];
        for root in buckets.into_iter().flatten() {
            declared.add(root, None);
        }
        declared
    }

    fn add(&mut self, node: &'f KrsNode<'t>, parent: Option<NodeAt>) {
        let at = self.nodes.len();
        let above = parent.map(|parent| &self.nodes[parent]);
        let (root, depth) = above.map_or((at, 1), |above| (above.root, above.depth + 1));
        let path = (above.map(|above| above.path_id), &*node.id);
        let next = self.path_ids.len();
        let path_id = *self.path_ids.entry(path).or_insert(next);
        self.nodes.push(DeclaredNode {
            node,
            parent,
            root,
            depth,
            path_id,
        });
        self.by_id.entry(&node.id).or_default().push(at);
        for child in &node.children {
            self.add(child, Some(at));
        }
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    /// One more than the largest `path_id`.
    pub fn path_count(&self) -> usize {
        self.path_ids.len()
    }

    /// The node and the blocks it is in, innermost first.
    pub fn upwards(&self, at: NodeAt) -> impl Iterator<Item = &'f KrsNode<'t>> {
        let mut next = Some(at);
        std::iter::from_fn(move || {
            let declared = &self.nodes[next?];
            next = declared.parent;
            Some(declared.node)
        })
    }

    pub fn path(&self, at: NodeAt) -> Vec<&'f str> {
        let mut path: Vec<_> = self.upwards(at).map(|node| &*node.id).collect();
        path.reverse();
        path
    }

    /// Whether a reference equals the tail of the node's full path.
    fn matches_suffix(&self, at: NodeAt, reference: &[&str]) -> bool {
        let segments = reference.iter().rev();
        reference.len() <= self.nodes[at].depth
            && self
                .upwards(at)
                .zip(segments)
                .all(|(node, segment)| node.id == *segment)
    }

    /// Every node the reference names, in declaration order. A bare id names
    /// each node that has it.
    pub fn resolve(&self, reference: &[&str]) -> Vec<NodeAt> {
        let last = reference.last().copied().unwrap_or_default();
        let candidates = self.by_id.get(last).into_iter().flatten().copied();
        candidates
            .filter(|&at| self.matches_suffix(at, reference))
            .collect()
    }

    fn resolve_below_systems(&self, reference: &[&str]) -> Vec<NodeAt> {
        let mut matches = self.resolve(reference);
        matches.retain(|&at| self.nodes[at].node.kind != NodeKind::System);
        matches
    }

    /// The parameters of an ambiguity warning, when the matches differ in kind
    /// or depth. Alike ones are several places meant at once.
    fn ambiguity<'d>(&self, reference: &[&str], matches: &[NodeAt]) -> Option<Params<'d>> {
        let shape = |at: NodeAt| (self.nodes[at].node.kind, self.nodes[at].depth);
        let (&first, rest) = matches.split_first()?;
        if rest.iter().all(|&at| shape(at) == shape(first)) {
            return None;
        }
        let candidates = matches.iter().map(|&at| Candidate {
            kind: self.nodes[at].node.kind.name(),
            path: node_path_key(&self.path(at)),
        });
        Some(params![
            "path" => node_path_key(reference),
            "candidates" => candidates.collect::<Vec<_>>(),
        ])
    }

    /// The keys a claim over a reference is stored under: the node paths it
    /// names, or the reference as written when it names nothing here.
    fn claim_keys(&self, reference: &[&str], matches: &[NodeAt]) -> Vec<String> {
        if matches.is_empty() {
            return vec![node_path_ref_id(reference)];
        }
        let keys = matches.iter().map(|&at| node_path_ref_id(&self.path(at)));
        keys.collect()
    }
}

/// Which of two places of one id comes first: a migration's target before an
/// unmarked place, and that before a deprecated one.
fn migration_priority(annotations: &[Text<'_>]) -> u8 {
    if annotations.iter().any(|name| name == "migration_target") {
        2
    } else if annotations.iter().any(|name| name == "deprecated") {
        0
    } else {
        1
    }
}

/// Every team of the file, each before the teams in it.
fn all_teams<'f, 't>(file: &'f KrsFile<'t>) -> impl Iterator<Item = &'f TeamNode<'t>> {
    let organizations = file.organizations.iter();
    organizations.flat_map(|organization| organization.all_teams())
}

pub fn validate_owns_references<'t>(
    file: &KrsFile<'t>,
    declared: &DeclaredNodes<'_, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) {
    if !file.node_imports.is_empty() || declared.is_empty() {
        return;
    }
    for team in all_teams(file) {
        for owned in &team.properties.owns {
            let matches = declared.resolve(owned);
            let (code, params) = if matches.is_empty() {
                (
                    "owns-target-not-found",
                    params!["ownedId" => node_path_key(owned)],
                )
            } else if let Some(params) = declared.ambiguity(owned, &matches) {
                ("owns-target-ambiguous", params)
            } else {
                continue;
            };
            diagnostics.push(Diagnostic::new(Severity::Warning, code, params, team.loc));
        }
    }
}

pub fn validate_contains_references<'t>(
    file: &KrsFile<'t>,
    declared: &DeclaredNodes<'_, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) {
    if !file.node_imports.is_empty() {
        return;
    }
    for boundary in &file.boundaries {
        for member in &boundary.contains {
            let matches = declared.resolve_below_systems(member);
            let (code, params) = if matches.is_empty() {
                (
                    "contains-target-not-found",
                    params!["memberId" => node_path_key(member)],
                )
            } else if let Some(params) = declared.ambiguity(member, &matches) {
                ("contains-target-ambiguous", params)
            } else {
                continue;
            };
            let loc = boundary.loc;
            diagnostics.push(Diagnostic::new(Severity::Warning, code, params, loc));
        }
    }
}

/// Only ambiguity: whether the target exists is judged by the resolver.
pub fn validate_realizes_references<'t>(
    file: &KrsFile<'t>,
    declared: &DeclaredNodes<'_, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) {
    if !file.node_imports.is_empty() {
        return;
    }
    for node in file.deploys.iter().flat_map(|deploy| &deploy.nodes) {
        for target in &node.properties.realizes {
            let mut matches = declared.resolve(&target.path);
            matches.retain(|&at| declared.nodes[at].node.kind.is_realizes_target());
            if let Some(params) = declared.ambiguity(&target.path, &matches) {
                let code = "realizes-target-ambiguous";
                diagnostics.push(Diagnostic::new(Severity::Warning, code, params, target.loc));
            }
        }
    }
}

impl<'f, 't> DeclaredNodes<'f, 't> {
    /// The direct child of a block that a scoped `contains` names. The child's
    /// path is the block's and its id.
    fn scoped_member(&self, scope: NodeAt, member: &[&str]) -> Option<&'f KrsNode<'t>> {
        let (id, above) = member.split_last()?;
        if !self.matches_suffix(scope, above) {
            return None;
        }
        let children = &self.nodes[scope].node.children;
        children.iter().find(|child| child.id == *id)
    }
}

/// The members of a boundary inside a node block are that block's children.
pub fn validate_scoped_contains_references<'t>(
    file: &KrsFile<'t>,
    declared: &DeclaredNodes<'_, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) {
    if !file.node_imports.is_empty() {
        return;
    }
    for (scope, DeclaredNode { node, .. }) in declared.nodes.iter().enumerate() {
        for boundary in &node.boundaries {
            for member in &boundary.contains {
                if declared.scoped_member(scope, member).is_none() {
                    diagnostics.push(Diagnostic::new(
                        Severity::Warning,
                        "contains-target-not-found",
                        params!["memberId" => node_path_key(member)],
                        boundary.loc,
                    ));
                }
            }
        }
    }
}

pub fn validate_facet_declarations<'t>(
    facets: &[FacetBlock<'t>],
    diagnostics: &mut Vec<Diagnostic<'t>>,
) {
    let mut seen = HashSet::new();
    for facet in facets {
        if !seen.insert(facet.id) {
            diagnostics.push(Diagnostic::new(
                Severity::Error,
                "duplicate-facet-id",
                params!["facetId" => facet.id],
                facet.loc,
            ));
        }
    }
}

type FacetsByPath<'f> = Vec<(String, Vec<&'f str>)>;
type FacetsById<'f> = OrderedMap<&'f str, Vec<&'f str>>;

/// The facets each node names, by its full path, and the union by bare id.
/// Nodes at one path share an entry, whatever their kinds.
pub fn build_facet_indexes<'f>(
    declared: &DeclaredNodes<'f, '_>,
) -> (FacetsByPath<'f>, FacetsById<'f>) {
    let mut by_path: OrderedMap<usize, (NodeAt, Vec<&'f str>)> = OrderedMap::default();
    for (at, DeclaredNode { node, path_id, .. }) in declared.nodes.iter().enumerate() {
        if !node.facets.is_empty() {
            let entry = by_path.or_default(*path_id);
            entry.0 = at;
            add_missing(&mut entry.1, &node.facets);
        }
    }
    let mut by_id = FacetsById::default();
    let mut keyed = FacetsByPath::new();
    for (_, (at, facets)) in by_path.into_entries() {
        add_missing(by_id.or_default(&declared.nodes[at].node.id), &facets);
        keyed.push((node_path_ref_id(&declared.path(at)), facets));
    }
    (keyed, by_id)
}

fn add_missing<'f>(set: &mut Vec<&'f str>, more: &[&'f str]) {
    for &name in more {
        if !set.contains(&name) {
            set.push(name);
        }
    }
}

struct PathCandidate {
    at: NodeAt,
    priority: u8,
    logical: bool,
}

/// `nodePathRanking`: for each id every place it is declared at, the one a bare
/// id leads to first. An id with several logical places that are not all
/// domains is reported at each place that lost.
pub fn build_node_path_ranking<'f, 't>(
    declared: &DeclaredNodes<'f, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) -> Vec<(&'f str, Vec<Vec<&'f str>>)> {
    let mut candidates: OrderedMap<&'f str, Vec<PathCandidate>> = OrderedMap::default();
    let nodes = &declared.nodes;

    // The nodes are ordered by the root's bucket, and here the domains come
    // before the services and clients.
    let root_bucket = |at: NodeAt| match nodes[nodes[at].root].node.kind {
        NodeKind::System => 0,
        NodeKind::Domain => 1,
        NodeKind::Service => 2,
        NodeKind::Client => 3,
        _ => 4,
    };
    let mut order: Vec<NodeAt> = (0..nodes.len()).collect();
    order.sort_by_key(|&at| root_bucket(at));
    for at in order {
        let node = nodes[at].node;
        let is_physical = root_bucket(at) == 4;
        let is_indexed = matches!(
            node.kind,
            NodeKind::Service | NodeKind::Domain | NodeKind::Client
        );
        if !is_physical && !is_indexed {
            continue;
        }
        // An unmarked domain is marked as its service is, and a leaf as its block.
        let marks = if !node.annotations.is_empty() {
            &node.annotations[..]
        } else if is_physical {
            nodes[at]
                .parent
                .map_or(&[][..], |block| &nodes[block].node.annotations)
        } else if node.kind == NodeKind::Domain {
            declared
                .upwards(at)
                .find(|above| above.kind == NodeKind::Service)
                .map_or(&[][..], |service| &service.annotations)
        } else {
            &[]
        };
        candidates.or_default(&node.id).push(PathCandidate {
            at,
            priority: migration_priority(marks),
            logical: !is_physical,
        });
    }

    let mut rankings = Vec::new();
    for (id, mut places) in candidates.into_entries() {
        // The same id twice below one parent is an error of its own.
        let mut seen = HashSet::new();
        places.retain(|place| {
            let node = &nodes[place.at];
            seen.insert(node.path_id) || node.depth == 1
        });
        let mut ranked: Vec<&PathCandidate> = places.iter().collect();
        ranked.sort_by_key(|place| std::cmp::Reverse(place.priority));
        let winner = ranked[0].at;
        let paths = ranked.iter().map(|place| declared.path(place.at));
        rankings.push((id, paths.collect()));

        let logical = || places.iter().filter(|place| place.logical);
        let all_domains = logical().all(|place| nodes[place.at].node.kind == NodeKind::Domain);
        if logical().count() < 2 || all_domains {
            continue;
        }
        for loser in logical().filter(|place| place.at != winner) {
            let node = nodes[loser.at].node;
            diagnostics.push(Diagnostic::new(
                Severity::Warning,
                "node-id-multiple-locations",
                params!["nodeId" => node.id.clone()],
                node.loc,
            ));
        }
    }
    rankings
}

/// The one team that owns each node, by the node's full path. Of several the
/// migration's target wins, then the first. Each reference that meets another
/// owner is reported once.
pub fn build_owner_index<'f, 't>(
    file: &'f KrsFile<'t>,
    declared: &DeclaredNodes<'f, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) -> OrderedMap<String, &'f str> {
    let mut owners: OrderedMap<String, (&'t str, u8)> = OrderedMap::default();
    for team in all_teams(file) {
        let priority = migration_priority(&team.annotations);
        for owned in &team.properties.owns {
            let mut existing_team = None;
            for key in declared.claim_keys(owned, &declared.resolve(owned)) {
                let Some(owner) = owners.get_mut(&key) else {
                    owners.set(key, (team.id, priority));
                    continue;
                };
                if owner.0 == team.id {
                    continue;
                }
                if priority > owner.1 {
                    *owner = (team.id, priority);
                }
                existing_team.get_or_insert(owner.0);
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
    }
    let mut index = OrderedMap::default();
    for (key, (team, _)) in owners.into_entries() {
        index.set(key, team);
    }
    index
}

/// Every top-level boundary each node is in, by the node's full path.
pub fn build_boundary_membership<'f, 't>(
    file: &'f KrsFile<'t>,
    declared: &DeclaredNodes<'f, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) -> OrderedMap<String, Vec<&'f str>> {
    let mut membership: OrderedMap<String, Vec<&'t str>> = OrderedMap::default();
    for boundary in &file.boundaries {
        for member in &boundary.contains {
            let mut existing = None;
            let matches = declared.resolve_below_systems(member);
            for key in declared.claim_keys(member, &matches) {
                let boundaries = membership.or_default(key);
                if boundaries.contains(&boundary.id) {
                    continue;
                }
                existing = existing.or(boundaries.first().copied());
                boundaries.push(boundary.id);
            }
            if let Some(existing) = existing {
                diagnostics.push(double_membership(
                    node_path_key(member).into(),
                    existing,
                    boundary.loc,
                ));
            }
        }
    }
    membership
}

fn double_membership<'t>(
    node_id: Text<'t>,
    existing: &'t str,
    loc: crate::ast::SourceRange<'t>,
) -> Diagnostic<'t> {
    Diagnostic::new(
        Severity::Info,
        "duplicate-boundary-assignment",
        params!["nodeId" => node_id, "existingBoundary" => existing],
        loc,
    )
}

/// The members of the boundaries inside each node block: the block's path as a
/// JSON array, then child id to boundary ids.
pub fn build_scoped_boundary_membership<'f, 't>(
    declared: &DeclaredNodes<'f, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) -> OrderedMap<String, OrderedMap<&'f str, Vec<&'f str>>> {
    let mut index = OrderedMap::default();
    for (scope, DeclaredNode { node, .. }) in declared.nodes.iter().enumerate() {
        let mut membership: OrderedMap<&'f str, Vec<&'t str>> = OrderedMap::default();
        let mut seen = HashSet::new();
        for boundary in &node.boundaries {
            if !seen.insert(boundary.id) {
                diagnostics.push(Diagnostic::new(
                    Severity::Error,
                    "duplicate-boundary-id",
                    params!["boundaryId" => boundary.id],
                    boundary.loc,
                ));
                continue;
            }
            for member in &boundary.contains {
                let Some(child) = declared.scoped_member(scope, member) else {
                    continue;
                };
                let boundaries = membership.or_default(&child.id);
                if boundaries.contains(&boundary.id) {
                    continue;
                }
                if let Some(existing) = boundaries.first() {
                    let info = double_membership(child.id.clone(), existing, boundary.loc);
                    diagnostics.push(info);
                }
                boundaries.push(boundary.id);
            }
        }
        if !membership.is_empty() {
            let path = declared.path(scope);
            index.set(serde_json::to_string(&path).unwrap_or_default(), membership);
        }
    }
    index
}
