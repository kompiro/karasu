//! Which teams depend on which, by what they own and the edges between it
//! (`view/team-dependency-extract.ts`).

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use super::anchored_edges::{child_end, is_source_rejected};
use super::krs_file::KrsFile;
use super::model::KrsEdge;
use crate::locale::locale_compare;
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::render::team_dependency_graph::{Dependency, Team};
use crate::resolver::model_endpoints::{DeclaredPlaces, PathAt, PlaceAt};

/// All paths in it are written by `node_path_ref_id`.
#[derive(Serialize)]
pub struct TeamDependencyReport {
    /// In the order of declaration, each path once.
    pub teams: Vec<Team>,
    pub dependencies: Vec<Dependency>,
    /// The ends of edges that could have an owner and have none.
    pub unowned: Vec<UnownedEndpoint>,
    pub overlaps: Vec<StructuralOverlap>,
}

/// An edge of the model behind a dependency.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamDependencyEdge {
    /// The ends as the author wrote them.
    pub from: String,
    pub to: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    pub from_path: String,
    pub to_path: String,
    /// Whether the owner is that of a node around the end.
    pub from_inherited: bool,
    pub to_inherited: bool,
}

#[derive(Serialize)]
pub struct UnownedEndpoint {
    pub path: String,
    pub kind: String,
    pub via: Vec<UnownedEdge>,
}

#[derive(Serialize)]
pub struct UnownedEdge {
    pub from: String,
    pub to: String,
    pub kind: String,
}

/// A node with an owner that is none of the node around it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StructuralOverlap {
    pub path: String,
    pub kind: String,
    /// The owners that the node around it does not have.
    pub teams: Vec<String>,
    pub team_paths: Vec<String>,
    /// The nearest node around it that has owners itself.
    pub inside_path: String,
    pub inside_kind: String,
    pub inside_teams: Vec<String>,
    pub inside_team_paths: Vec<String>,
    /// As of a [`Dependency`].
    pub relation: String,
}

/// A place in [`Ownership::teams`].
type TeamAt = usize;

/// The declared teams and what each owns. A team declared twice at one path is one.
struct Ownership {
    teams: Vec<Team>,
    /// The ids of the path of each team.
    team_paths: Vec<Vec<String>>,
    /// Per path of a node, the teams that name it (`buildTeamOwnership()`).
    owners: Vec<Vec<TeamAt>>,
    /// Per path of a node, the nearest path that has owners: itself or one above it.
    owned_at: Vec<Option<PathAt>>,
    /// Per path of a node, whether it or one above it can have an owner.
    could_be_owned: Vec<bool>,
}

/// `OWNS_TARGET_KINDS`
fn can_have_owner(kind: &str) -> bool {
    matches!(
        kind,
        "service" | "domain" | "client" | "database" | "queue" | "storage"
    )
}

impl Ownership {
    fn new(file: &KrsFile, declared: &DeclaredPlaces) -> Self {
        let mut teams = Vec::new();
        let mut team_paths: Vec<Vec<String>> = Vec::new();
        let mut known = HashMap::new();
        let mut owners = vec![Vec::new(); declared.paths.len()];
        file.org.for_each_team(|at, ids| {
            let own = &file.org[at];
            let path = node_path_ref_id(ids);
            let team = *known.entry(path.clone()).or_insert_with(|| {
                teams.push(Team {
                    id: own.id.clone(),
                    label: own.label.clone(),
                    path,
                });
                team_paths.push(ids.iter().map(ToString::to_string).collect());
                teams.len() - 1
            });
            for reference in &own.owns {
                // What names nothing is left out: no node asks for it.
                for place in declared.resolve(&as_strs(reference)) {
                    let owners: &mut Vec<TeamAt> = &mut owners[declared.places[place].path];
                    if can_have_owner(declared.places[place].kind) && !owners.contains(&team) {
                        owners.push(team);
                    }
                }
            }
        });

        let mut owned_at: Vec<Option<PathAt>> = Vec::with_capacity(owners.len());
        let mut could_be_owned: Vec<bool> = Vec::with_capacity(owners.len());
        for (at, path) in declared.paths.iter().enumerate() {
            let above = path.above;
            owned_at.push(match owners[at].is_empty() {
                false => Some(at),
                true => above.and_then(|above| owned_at[above]),
            });
            could_be_owned.push(
                can_have_owner(declared.places[path.first].kind)
                    || above.is_some_and(|above| could_be_owned[above]),
            );
        }
        Self {
            teams,
            team_paths,
            owners,
            owned_at,
            could_be_owned,
        }
    }

    /// `nested` when in each of the pairs one team is in the other.
    fn relation(&self, mut pairs: impl Iterator<Item = (TeamAt, TeamAt)>) -> String {
        let is_nested = pairs.all(|(a, b)| {
            let (a, b) = (&self.team_paths[a], &self.team_paths[b]);
            a.len() != b.len() && (a.starts_with(b) || b.starts_with(a))
        });
        if is_nested { "nested" } else { "cross-team" }.into()
    }

    fn ids(&self, teams: &[TeamAt]) -> Vec<String> {
        teams.iter().map(|&at| self.teams[at].id.clone()).collect()
    }

    fn paths(&self, teams: &[TeamAt]) -> Vec<String> {
        teams
            .iter()
            .map(|&at| self.teams[at].path.clone())
            .collect()
    }
}

fn as_strs(segments: &[String]) -> Vec<&str> {
    segments.iter().map(String::as_str).collect()
}

/// The places an end names in an edge declared in `container`: those in its scope, or
/// else all below the same top-level block. A domain depends on one of another service,
/// which is no peer of it.
fn endpoint_places(
    declared: &DeclaredPlaces,
    container: PlaceAt,
    reference: &[&str],
) -> Vec<PlaceAt> {
    let mut matches = declared.resolve(reference);
    let in_scope = declared.in_scope(container, reference, &matches);
    if !in_scope.is_empty() {
        return in_scope;
    }
    let root_of = |at: PlaceAt| declared.paths[declared.places[at].path].root;
    matches.retain(|&at| root_of(at) == root_of(container));
    matches
}

/// The places `edge` ends on. A bare id stands for all it names and not only for the
/// node a view draws, unless that is a child of `container`.
fn target_places(declared: &DeclaredPlaces, container: PlaceAt, edge: &KrsEdge) -> Vec<PlaceAt> {
    let path = declared.segments(declared.places[container].path);
    let path: Vec<String> = path.into_iter().map(String::from).collect();
    // As in TypeScript, an empty text is no child.
    let is_inside = child_end(edge, &path).is_some_and(|end| !end.is_empty());
    let target = edge.target.as_deref().filter(|_| is_inside);
    if let Some(path) = target.or(edge.to_path.as_deref()) {
        return endpoint_places(declared, container, &as_strs(path));
    }
    // A lone `"b.c"` is one id first, and a path if there is none.
    let places = endpoint_places(declared, container, &[&edge.to]);
    if !places.is_empty() || !edge.to.contains('.') {
        return places;
    }
    let path: Vec<&str> = edge.to.split('.').collect();
    endpoint_places(declared, container, &path)
}

/// An end of an edge that has an owner.
struct OwnedEnd<'o> {
    path: String,
    teams: &'o [TeamAt],
    inherited: bool,
}

/// `extractTeamDependencies()`
pub fn extract_team_dependencies(file: &KrsFile) -> TeamDependencyReport {
    let declared = DeclaredPlaces::new(&file.model, &file.lists);
    let ownership = Ownership::new(file, &declared);
    let mut dependencies: OrderedMap<(TeamAt, TeamAt, &str), Vec<TeamDependencyEdge>> =
        OrderedMap::default();
    let mut unowned: OrderedMap<PathAt, UnownedEndpoint> = OrderedMap::default();
    let path_text = |path: PathAt| node_path_ref_id(&declared.segments(path));
    let path_of = |place: PlaceAt| declared.places[place].path;
    let owned_end = |place: PlaceAt| {
        let path = path_of(place);
        let owned_at = ownership.owned_at[path]?;
        Some(OwnedEnd {
            path: path_text(path),
            teams: &ownership.owners[owned_at],
            inherited: owned_at != path,
        })
    };

    for place in 0..declared.places.len() {
        let block = declared.node(place);
        // Between entities there are relations and no calls.
        if block.kind == "entity" {
            continue;
        }
        let container = declared.first_place_of(place);
        for edge in block.edges.iter().map(|&at| &file.model[at]) {
            if is_source_rejected(block, edge) {
                continue;
            }
            let kind = edge.kind.as_deref().unwrap_or_default();
            let source: Vec<&str> = edge.from.split('.').collect();
            let sources = endpoint_places(&declared, container, &source);
            let targets = target_places(&declared, container, edge);

            // Once per edge, and also where the other end names nothing.
            let mut noted = HashSet::new();
            for &end in sources.iter().chain(&targets) {
                let path = path_of(end);
                let is_gap = ownership.owned_at[path].is_none() && ownership.could_be_owned[path];
                if !is_gap || !noted.insert(path) {
                    continue;
                }
                if !unowned.contains_key(&path) {
                    let endpoint = UnownedEndpoint {
                        path: path_text(path),
                        kind: declared.places[end].kind.into(),
                        via: Vec::new(),
                    };
                    unowned.set(path, endpoint);
                }
                if let Some(endpoint) = unowned.get_mut(&path) {
                    endpoint.via.push(UnownedEdge {
                        from: edge.from.clone(),
                        to: edge.to.clone(),
                        kind: kind.into(),
                    });
                }
            }

            let targets: Vec<_> = targets.into_iter().filter_map(owned_end).collect();
            for from in sources.into_iter().filter_map(owned_end) {
                for to in &targets {
                    for &from_team in from.teams {
                        for &to_team in to.teams.iter().filter(|&&team| team != from_team) {
                            let via = dependencies.or_default((from_team, to_team, kind));
                            via.push(TeamDependencyEdge {
                                from: edge.from.clone(),
                                to: edge.to.clone(),
                                kind: kind.into(),
                                label: edge.label.clone(),
                                from_path: from.path.clone(),
                                to_path: to.path.clone(),
                                from_inherited: from.inherited,
                                to_inherited: to.inherited,
                            });
                        }
                    }
                }
            }
        }
    }

    let mut dependencies = dependencies.into_entries();
    dependencies.sort_by(|((from_a, to_a, kind_a), _), ((from_b, to_b, kind_b), _)| {
        let by_teams = (from_a, to_a).cmp(&(from_b, to_b));
        by_teams.then_with(|| locale_compare(kind_a, kind_b))
    });
    let dependencies = dependencies.into_iter().map(|((from, to, kind), via)| {
        let (from_team, to_team) = (&ownership.teams[from], &ownership.teams[to]);
        Dependency {
            from_team: from_team.id.clone(),
            to_team: to_team.id.clone(),
            from_team_path: from_team.path.clone(),
            to_team_path: to_team.path.clone(),
            kind: kind.into(),
            relation: ownership.relation([(from, to)].into_iter()),
            via,
        }
    });
    let unowned = unowned.into_entries().into_iter();
    let mut unowned: Vec<_> = unowned.map(|(_, endpoint)| endpoint).collect();
    unowned.sort_by(|a, b| locale_compare(&a.path, &b.path));
    TeamDependencyReport {
        dependencies: dependencies.collect(),
        unowned,
        overlaps: find_structural_overlaps(&declared, &ownership),
        teams: ownership.teams,
    }
}

fn find_structural_overlaps(
    declared: &DeclaredPlaces,
    ownership: &Ownership,
) -> Vec<StructuralOverlap> {
    let mut overlaps = Vec::new();
    // Per place, the nearest one that has owners itself: this one or one around it.
    let mut owned_at: Vec<Option<PlaceAt>> = Vec::with_capacity(declared.places.len());
    for (at, place) in declared.places.iter().enumerate() {
        let around = place.parent.and_then(|parent| owned_at[parent]);
        let owners = &ownership.owners[place.path];
        owned_at.push(if owners.is_empty() { around } else { Some(at) });
        let Some(around) = around else { continue };
        let inside = declared.places[around].path;
        let outer = &ownership.owners[inside];
        let crossing = owners.iter().copied().filter(|team| !outer.contains(team));
        let crossing: Vec<TeamAt> = crossing.collect();
        if crossing.is_empty() {
            continue;
        }
        let pairs = crossing.iter();
        let pairs = pairs.flat_map(|&inner| outer.iter().map(move |&outer| (inner, outer)));
        overlaps.push(StructuralOverlap {
            path: node_path_ref_id(&declared.segments(place.path)),
            kind: declared.node(at).kind.clone(),
            teams: ownership.ids(&crossing),
            team_paths: ownership.paths(&crossing),
            inside_path: node_path_ref_id(&declared.segments(inside)),
            inside_kind: declared.node(around).kind.clone(),
            inside_teams: ownership.ids(outer),
            inside_team_paths: ownership.paths(outer),
            relation: ownership.relation(pairs),
        });
    }
    overlaps.sort_by(|a, b| locale_compare(&a.path, &b.path));
    overlaps
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    /// The report of a model with one system, the first node. An edge is `[from, to]`.
    fn report_of(nodes: Value, edges: &[(&str, &str)], teams: Value) -> TeamDependencyReport {
        let edges = edges
            .iter()
            .map(|(from, to)| json!({"from": from, "to": to, "kind": "sync"}));
        let edges: Vec<Value> = edges.collect();
        let tops: Vec<usize> = (0..teams.as_array().unwrap().len())
            .filter(|&at| teams[at]["top"] == true)
            .collect();
        let file = json!({
            "model": {"nodes": nodes, "edges": edges},
            "lists": {"systems": [0], "services": [], "clients": [], "domains": [],
                      "databases": [], "queues": [], "storages": []},
            "org": {"organizations": [{"id": "Acme", "teams": tops}], "nodes": teams}
        });
        extract_team_dependencies(&serde_json::from_value(file).unwrap())
    }

    fn team(id: &str, owns: Value) -> Value {
        json!({"kind": "team", "id": id, "owns": owns, "top": true})
    }

    fn pairs(report: &TeamDependencyReport) -> Vec<String> {
        let dependencies = report.dependencies.iter();
        let text =
            |own: &Dependency| format!("{} {} {}", own.from_team, own.to_team, own.via.len());
        dependencies.map(text).collect()
    }

    #[test]
    fn an_owner_is_inherited_and_a_domain_is_reached_past_its_peers() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2, 5]},
            {"kind": "service", "id": "A", "children": [3]},
            {"kind": "service", "id": "B", "children": [4]},
            {"kind": "domain", "id": "Da", "edges": [0, 1]},
            {"kind": "domain", "id": "Db"},
            {"kind": "user", "id": "Ann", "edges": [2, 3]}
        ]);
        // The second is refused for its source, and no user can have an owner.
        let edges = [("Da", "Db"), ("X", "Db"), ("Ann", "B"), ("Ann", "None")];
        let teams = json!([
            team("One", json!([["A"]])),
            team("Two", json!([["B"], ["S", "B"]]))
        ]);
        let report = report_of(nodes, &edges, teams);
        assert_eq!(pairs(&report), ["One Two 1"]);
        let via = &report.dependencies[0].via[0];
        assert_eq!((&*via.from_path, &*via.to_path), ("S.A.Da", "S.B.Db"));
        assert!(via.from_inherited && via.to_inherited);
        assert_eq!(report.dependencies[0].relation, "cross-team");
        assert!(report.unowned.is_empty());
    }

    #[test]
    fn a_gap_is_noted_once_per_edge_and_a_system_has_no_owner() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2], "edges": [0]},
            {"kind": "service", "id": "b", "edges": [1, 2]},
            {"kind": "service", "id": "A"}
        ]);
        let edges = [("S", "A"), ("b", "b"), ("b", "None")];
        let report = report_of(nodes, &edges, json!([team("One", json!([["S"]]))]));
        let unowned = report.unowned.iter().map(|own| (&*own.path, own.via.len()));
        // Sorted as the host does, where `A` is before `b`.
        assert_eq!(unowned.collect::<Vec<_>>(), [("S.A", 1), ("S.b", 2)]);
        assert!(report.dependencies.is_empty());
    }

    #[test]
    fn a_quoted_target_is_an_id_first_and_then_a_path() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2, 3]},
            {"kind": "service", "id": "A", "edges": [0, 1]},
            {"kind": "service", "id": "S.B"},
            {"kind": "service", "id": "C"}
        ]);
        let teams = json!([
            team("One", json!([["A"]])),
            team("Dot", json!([["S.B"]])),
            team("Path", json!([["S", "C"]]))
        ]);
        let report = report_of(nodes, &[("A", "S.B"), ("A", "S.C")], teams);
        assert_eq!(pairs(&report), ["One Dot 1", "One Path 1"]);
        assert_eq!(report.dependencies[0].via[0].to_path, "S.\"S.B\"");
    }

    #[test]
    fn only_owners_the_outer_node_lacks_overlap() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1]},
            {"kind": "service", "id": "A", "children": [2, 4]},
            {"kind": "domain", "id": "D", "children": [3]},
            {"kind": "usecase", "id": "U"},
            {"kind": "domain", "id": "E"}
        ]);
        let teams = json!([
            {"kind": "team", "id": "Outer", "owns": [["A"], ["D"]], "children": [1], "top": true},
            {"kind": "team", "id": "Inner", "owns": [["D"], ["E"], ["U"]]},
            team("Other", json!([["E"]]))
        ]);
        let report = report_of(nodes, &[], teams);
        let ids: Vec<_> = report.teams.iter().map(|team| &*team.path).collect();
        assert_eq!(ids, ["Acme.Outer", "Acme.Outer.Inner", "Acme.Other"]);
        let [d, e] = &report.overlaps[..] else {
            panic!("two overlaps");
        };
        assert_eq!(
            (&*d.path, &d.teams[..]),
            ("S.A.D", &["Inner".to_string()][..])
        );
        assert_eq!((&*d.inside_path, &*d.relation), ("S.A", "nested"));
        assert_eq!((&*e.relation, e.teams.len()), ("cross-team", 2));
        assert_eq!(e.team_paths, ["Acme.Outer.Inner", "Acme.Other"]);
    }
}
