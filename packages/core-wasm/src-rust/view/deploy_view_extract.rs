//! What a deploy diagram shows of a deploy block (`view/deploy-view-extract.ts`): its units
//! by what they realize, and the edges between that.

use std::collections::{HashMap, HashSet};

use super::anchored_edges::{child_end, with_child_anchored_edges};
use super::deploy_model::{DeployBlock, DeployModel, UnitAt};
use super::derived_edges::derive_infra_edges;
use super::model::{KrsEdge, Model, NodeAt};
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::render::deploy_view::{DeployContainer, DeployGhostEdge, DeployViewSlice, JOB_KIND};
use crate::resolver::resource_entity::EntityResolver;

/// The id of a system and that of a node right in it.
type NodeIds<'m> = (&'m str, &'m str);

/// A node a unit can realize.
#[derive(Clone, Copy)]
struct Candidate<'m> {
    system: &'m str,
    label: &'m str,
}

/// The nodes right in the systems, by their id and in the order of declaration.
struct Candidates<'m> {
    by_id: HashMap<&'m str, Vec<Candidate<'m>>>,
    declared: HashSet<NodeIds<'m>>,
}

impl<'m> Candidates<'m> {
    fn new(model: &'m Model, systems: &[NodeAt]) -> Self {
        let mut by_id: HashMap<_, Vec<_>> = HashMap::new();
        let mut declared = HashSet::new();
        for &system in systems {
            let system = &model[system];
            for &child in &system.children {
                let child = &model[child];
                by_id.entry(&*child.id).or_default().push(Candidate {
                    system: &system.id,
                    label: child.name(),
                });
                declared.insert((&*system.id, &*child.id));
            }
        }
        Self { by_id, declared }
    }

    fn of_id(&self, id: &str) -> &[Candidate<'m>] {
        self.by_id.get(id).map_or(&[], Vec::as_slice)
    }

    /// The one node whose path ends in `path`. Where there are several the units realize
    /// all of them.
    fn only_match(&self, path: &[String]) -> Option<Candidate<'m>> {
        let (id, around) = path.split_last()?;
        let mut matches = self.of_id(id).iter().filter(|own| match around {
            [] => true,
            [system] => own.system == system,
            _ => false,
        });
        let first = matches.next()?;
        matches.next().is_none().then_some(*first)
    }
}

/// The units that realize one node, or that name one id no single node has.
struct Group<'m> {
    /// The last segment of what the first unit names.
    bare_id: &'m str,
    node: Option<Candidate<'m>>,
    units: Vec<UnitAt>,
}

struct Grouped<'m> {
    groups: Vec<Group<'m>>,
    unclassified: Vec<UnitAt>,
}

fn group_units<'m>(
    deploy: &'m DeployModel,
    block: &DeployBlock,
    candidates: &Candidates<'m>,
) -> Grouped<'m> {
    let mut groups: OrderedMap<String, Group> = OrderedMap::default();
    let mut unclassified = Vec::new();
    for &at in &block.units {
        let targets = deploy[at].properties.realizes.as_deref();
        let Some(targets) = targets.filter(|targets| !targets.is_empty()) else {
            unclassified.push(at);
            continue;
        };
        // `Api` and `Shop.Api` may name one node.
        let mut joined = HashSet::new();
        for target in targets {
            let Some(bare_id) = target.path.last() else {
                continue;
            };
            let node = candidates.only_match(&target.path);
            // As in TypeScript a bare id may be spelled like the path of another node, and
            // then joins its group.
            let path = node.map(|node| serde_json::to_string(&[node.system, bare_id]));
            let key = path.and_then(Result::ok).unwrap_or_else(|| bare_id.clone());
            if !groups.contains_key(&key) {
                let group = Group {
                    bare_id,
                    node,
                    units: Vec::new(),
                };
                groups.set(key.clone(), group);
            }
            if let Some(group) = groups.get_mut(&key)
                && joined.insert(key)
            {
                group.units.push(at);
            }
        }
    }
    let groups = groups.into_entries().into_iter();
    Grouped {
        groups: groups.map(|(_, group)| group).collect(),
        unclassified,
    }
}

/// The containers, for the ends of edges.
struct ContainerIds<'c, 'm> {
    declared: &'c HashSet<NodeIds<'m>>,
    by_node: HashMap<NodeIds<'m>, String>,
    /// Of those that realize no single node.
    without_node: HashMap<&'m str, String>,
    /// All by the bare id: the first one, and how many there are.
    by_bare_id: HashMap<&'m str, (String, usize)>,
}

impl ContainerIds<'_, '_> {
    /// The container of the node `end` names in a system. Without a path to it, a node the
    /// system has itself is not one of another system. A node it has not is known by its
    /// id alone, which must then name one container.
    fn of<'a>(&'a self, system: &'a str, end: &'a str) -> Option<&'a str> {
        if let Some(id) = self.by_node.get(&(system, end)) {
            return Some(id);
        }
        if self.declared.contains(&(system, end)) {
            return self.without_node.get(end).map(String::as_str);
        }
        let (id, count) = self.by_bare_id.get(end)?;
        (*count == 1).then_some(id)
    }
}

#[derive(Default)]
struct GhostEdges {
    edges: Vec<DeployGhostEdge>,
    seen: HashSet<String>,
}

impl GhostEdges {
    /// Of the edges between two containers the first one counts.
    fn add(&mut self, ids: &ContainerIds, system: &str, to: &str, edge: &KrsEdge) {
        let ends = ids.of(system, &edge.from).zip(ids.of(system, to));
        let Some((from, to)) = ends else {
            return;
        };
        if self.seen.insert(format!("{from}\0{to}")) {
            self.edges.push(DeployGhostEdge {
                from: from.into(),
                to: to.into(),
                label: edge.label.clone(),
                kind: edge.kind.clone(),
                diff_state: None,
            });
        }
    }

    fn add_written(&mut self, ids: &ContainerIds, model: &Model, system_at: NodeAt) {
        let system = &model[system_at];
        let path = std::slice::from_ref(&system.id);
        let mut children = HashMap::new();
        for &child in &system.children {
            children.entry(&*model[child].id).or_insert(child);
        }
        for at in with_child_anchored_edges(model, system_at) {
            let edge = &model[at];
            let settled = child_end(edge, path).or(match edge.target.as_deref() {
                Some([only]) => Some(only),
                _ => None,
            });
            // A bare id may name a child of the source, which no container realizes.
            let is_own_child = || {
                let source = children.get(&*edge.from);
                source.is_some_and(|&source| {
                    let mut children = model[source].children.iter();
                    children.any(|&child| model[child].id == edge.to)
                })
            };
            match settled {
                Some(to) => self.add(ids, &system.id, to, edge),
                None if is_own_child() => {}
                None => self.add(ids, &system.id, &edge.to, edge),
            }
        }
    }
}

/// `extractDeployView()`: the block with the id `selected`, or else the first one.
/// `systems` are those of the model, with the one of the top-level blocks.
pub fn extract_deploy_view(
    model: &Model,
    systems: &[NodeAt],
    entities: &EntityResolver,
    deploy: &DeployModel,
    selected: Option<&str>,
) -> DeployViewSlice {
    let mut blocks = deploy.blocks.iter();
    // An empty id asks for none, also where a block has it.
    let named = selected.filter(|id| !id.is_empty());
    let named = named.and_then(|id| blocks.find(|block| block.id == id));
    let Some(block) = named.or(deploy.blocks.first()) else {
        return DeployViewSlice::default();
    };

    let candidates = Candidates::new(model, systems);
    let Grouped {
        groups,
        unclassified,
    } = group_units(deploy, block, &candidates);
    let mut ids = ContainerIds {
        declared: &candidates.declared,
        by_node: HashMap::new(),
        without_node: HashMap::new(),
        by_bare_id: HashMap::new(),
    };
    for Group { bare_id, .. } in &groups {
        let (_, count) = ids.by_bare_id.entry(bare_id).or_default();
        *count += 1;
    }

    let mut containers = Vec::new();
    for Group {
        bare_id,
        node,
        units,
    } in groups
    {
        let same_id = ids.by_bare_id.entry(bare_id).or_default();
        // The path is the id only where the bare one would name two containers.
        let qualifying = node.filter(|_| same_id.1 > 1);
        let service_id = match qualifying {
            Some(node) => node_path_ref_id(&[node.system, bare_id]),
            None => node_path_ref_id(&[bare_id]),
        };
        // No container has an empty id: that of an empty id is quoted.
        if same_id.0.is_empty() {
            same_id.0.clone_from(&service_id);
        }
        let same_nodes = candidates.of_id(bare_id);
        match node {
            Some(node) => ids
                .by_node
                .insert((node.system, bare_id), service_id.clone()),
            None => ids.without_node.insert(bare_id, service_id.clone()),
        };
        let names_others = qualifying.is_some() || (node.is_some() && same_nodes.len() > 1);
        let label = node.or(same_nodes.last().copied());
        let is_job_only = units.iter().all(|&at| deploy[at].kind == JOB_KIND);
        containers.push(DeployContainer {
            service_id,
            service_label: label.map_or(bare_id, |node| node.label).into(),
            node_id: (!names_others).then(|| bare_id.into()),
            units,
            kind_band: is_job_only.then(|| JOB_KIND.into()),
        });
    }

    let mut ghosts = GhostEdges::default();
    for &system in systems {
        ghosts.add_written(&ids, model, system);
    }
    // A service may use a store of another system. The edge stays with the system of the
    // service, which decides what its ends name.
    let children = systems.iter().flat_map(|&system| &model[system].children);
    let is_infra = |at: &NodeAt| matches!(&*model[*at].kind, "database" | "queue" | "storage");
    let stores: Vec<NodeAt> = children.copied().filter(is_infra).collect();
    for &system in systems {
        let mut nodes = model.children_of_kind(system, "service");
        nodes.extend(&stores);
        for edge in derive_infra_edges(model, &nodes, entities) {
            ghosts.add(&ids, &model[system].id, &edge.to, &edge);
        }
    }

    DeployViewSlice {
        deploy_label: block.label.as_ref().unwrap_or(&block.id).clone(),
        containers,
        unclassified_units: unclassified,
        ghost_edges: ghosts.edges,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use crate::view::model::samples::model_of;
    use crate::view::view_extract::ViewExtractor;

    /// The slice of units that realize these paths, over the nodes and edges.
    fn slice_of(
        nodes: Value,
        edges: &[(&str, &str, &[&str])],
        systems: &[usize],
        units: &[&[&[&str]]],
    ) -> DeployViewSlice {
        let (model, file) = model_of(nodes, edges, systems);
        let rows = units.iter().enumerate().map(|(at, targets)| {
            let realizes = targets.iter().map(|path| json!({"path": path}));
            let realizes = realizes.collect::<Value>();
            json!({"kind": "oci", "id": format!("u{at}"), "properties": {"realizes": realizes}})
        });
        let places: Value = (0..units.len()).collect();
        let deploy = json!({
            "blocks": [{"id": "", "units": []}, {"id": "prod", "units": places}],
            "units": rows.collect::<Value>(),
        });
        let deploy: DeployModel = serde_json::from_value(deploy).unwrap();
        ViewExtractor::new(model, &file).deploy_page(&deploy, Some("prod"))
    }

    fn ids(slice: &DeployViewSlice) -> Vec<(&str, Option<&str>, usize)> {
        let containers = slice.containers.iter();
        containers
            .map(|own| (&*own.service_id, own.node_id.as_deref(), own.units.len()))
            .collect()
    }

    fn ghosts(slice: &DeployViewSlice) -> Vec<(&str, &str)> {
        let edges = slice.ghost_edges.iter();
        edges.map(|edge| (&*edge.from, &*edge.to)).collect()
    }

    /// Two systems with an `Api` that uses a `Db` each.
    fn two_systems() -> Value {
        json!([
            {"kind": "system", "id": "A", "children": [1, 2], "edges": [0]},
            {"kind": "service", "id": "Api", "label": "Api of A"},
            {"kind": "database", "id": "Db"},
            {"kind": "system", "id": "B", "children": [4, 5], "edges": [1]},
            {"kind": "service", "id": "Api", "label": "Api of B"},
            {"kind": "database", "id": "Db"}
        ])
    }

    const TWO_EDGES: [(&str, &str, &[&str]); 2] =
        [("Api", "Db", &["A", "Db"]), ("Api", "Db", &["B", "Db"])];

    #[test]
    fn containers_with_one_bare_id_go_by_their_paths() {
        let units: [&[&[&str]]; 4] = [
            &[&["A", "Api"]],
            &[&["B", "Api"]],
            &[&["A", "Db"]],
            &[&["B", "Db"]],
        ];
        let slice = slice_of(two_systems(), &TWO_EDGES, &[0, 3], &units);
        let expected = ["A.Api", "B.Api", "A.Db", "B.Db"].map(|id| (id, None, 1));
        assert_eq!(ids(&slice), expected);
        assert_eq!(slice.containers[0].service_label, "Api of A");
        assert_eq!(ghosts(&slice), [("A.Api", "A.Db"), ("B.Api", "B.Db")]);
    }

    #[test]
    fn a_node_of_one_system_does_not_stand_for_that_of_another() {
        let units: [&[&[&str]]; 2] = [&[&["Api"]], &[&["A", "Db"]]];
        let slice = slice_of(two_systems(), &TWO_EDGES, &[0, 3], &units);
        // `Api` means both services, `A.Db` one of two stores.
        assert_eq!(ids(&slice), [("Api", Some("Api"), 1), ("Db", None, 1)]);
        assert_eq!(slice.containers[0].service_label, "Api of B");
        assert_eq!(ghosts(&slice), [("Api", "Db")]);
        let only_b = [("Api", "Pay", &["A", "Pay"][..]), TWO_EDGES[1]];
        let slice = slice_of(two_systems(), &only_b, &[0, 3], &units);
        assert!(slice.ghost_edges.is_empty());
    }

    #[test]
    fn a_unit_joins_a_container_once_and_a_quoted_id_is_no_path() {
        let nodes = json!([
            {"kind": "system", "id": "A", "children": [1]},
            {"kind": "service", "id": "Api"}
        ]);
        let units: [&[&[&str]]; 2] = [
            &[&["Api"], &["A", "Api"], &["A.Api"], &["X", "A", "Api"]],
            // Spelled like the key of the path, as in TypeScript.
            &[&[r#"["A","Api"]"#]],
        ];
        let slice = slice_of(nodes, &[], &[0], &units);
        let expected = [
            // One group of the node, one of a path that names nothing.
            ("A.Api", None, 2),
            (r#""A.Api""#, Some("A.Api"), 1),
            ("Api", Some("Api"), 1),
        ];
        assert_eq!(ids(&slice), expected);
    }

    #[test]
    fn a_bare_end_that_names_a_child_of_its_source_is_no_container() {
        let nodes = |child: &str| {
            json!([
                {"kind": "system", "id": "A", "children": [1], "edges": [0]},
                {"kind": "service", "id": "Api", "children": [2]},
                {"kind": "domain", "id": child},
                {"kind": "system", "id": "B", "children": [4]},
                {"kind": "service", "id": "Pay"}
            ])
        };
        let edges: [(&str, &str, &[&str]); 1] = [("Api", "Pay", &["A", "Api", "Pay"])];
        let units: [&[&[&str]]; 2] = [&[&["Api"]], &[&["Pay"]]];
        let ghosts_with = |child| slice_of(nodes(child), &edges, &[0, 3], &units).ghost_edges;
        assert!(ghosts_with("Pay").is_empty());
        assert_eq!(ghosts_with("Other").len(), 1);
    }

    #[test]
    fn a_service_uses_the_store_of_another_system_but_as_its_own_names_it() {
        let nodes = json!([
            {"kind": "system", "id": "A", "children": [1]},
            {"kind": "service", "id": "Api", "children": [2]},
            {"kind": "resource", "id": "Db.T", "ref": {"parent": "Db", "child": "T"}},
            {"kind": "system", "id": "B", "children": [4]},
            {"kind": "database", "id": "Db", "children": [5]},
            {"kind": "table", "id": "T"}
        ]);
        let units: [&[&[&str]]; 3] = [&[&["Api"]], &[&["Db"]], &[]];
        let slice = slice_of(nodes, &[], &[0, 3], &units);
        assert_eq!(ghosts(&slice), [("Api", "Db")]);
        assert_eq!(slice.ghost_edges[0].kind.as_deref(), Some("sync"));
        assert_eq!(slice.unclassified_units.len(), 1);
    }

    #[test]
    fn the_first_block_is_shown_for_an_id_that_none_has() {
        let (model, file) = model_of(json!([]), &[], &[]);
        let blocks = json!([{"id": "dev", "label": "Dev", "units": []}, {"id": "", "units": []}]);
        let mut deploy: DeployModel =
            serde_json::from_value(json!({"blocks": blocks, "units": []})).unwrap();
        let pages = ViewExtractor::new(model, &file);
        for selected in [None, Some("prod"), Some("")] {
            assert_eq!(pages.deploy_page(&deploy, selected).deploy_label, "Dev");
        }
        deploy.blocks.clear();
        assert_eq!(pages.deploy_page(&deploy, None).deploy_label, "");
    }
}
