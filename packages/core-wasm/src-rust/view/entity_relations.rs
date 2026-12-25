//! The relations between entities (`view/entity-relations.ts`): on the canvas of a domain's
//! entities, and on that of a `database` between its tables.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use super::anchored_edges::{anchored_edges_of, derived_edge, is_anchored_at, with_target};
use super::edge_key::edge_key;
use super::model::{EdgeAt, KrsEdge, KrsNode, Model, NodeAt};
use super::path_index::{PathIndex, Placed};
use super::unassigned_system::system_path;
use super::view_path::resolve_container_chain;
use super::view_slice::{GhostEntity, ViewSlice};
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;

/// The entities of a domain. Of two with one id the later one counts, at the place of
/// the first.
fn entities_of(model: &Model, domain: NodeAt) -> Vec<NodeAt> {
    let entities = model.children_of_kind(domain, "entity").into_iter();
    let by_id: OrderedMap<&str, NodeAt> = entities.map(|at| (&*model[at].id, at)).collect();
    by_id.values().copied().collect()
}

/// The entity `edge` ends on, with the place of its domain, among those in `system`.
fn entity_at(
    model: &Model,
    index: &PathIndex,
    system: NodeAt,
    edge: &KrsEdge,
) -> Option<(Placed, NodeAt)> {
    let (id, domain) = edge.target.as_deref()?.split_last()?;
    let domain = domain.strip_prefix(system_path(&model[system]))?;
    index.entity_at(system, domain, id)
}

/// A relation of an entity to one of another domain.
struct Incoming {
    /// The place of the domain the relation is from.
    domain: Placed,
    entity: NodeAt,
    edge: EdgeAt,
    target: NodeAt,
}

/// The relations between the domains of each system, by the system and the domain they end
/// in: every domain has a page, and none has to look through all others.
pub struct IncomingRelations {
    by_domain: HashMap<(NodeAt, NodeAt), Vec<Incoming>>,
}

impl IncomingRelations {
    pub fn new(model: &Model, index: &PathIndex) -> Self {
        let mut by_domain: HashMap<_, Vec<Incoming>> = HashMap::new();
        for &domain in &index.placed {
            if model[domain.node].kind != "domain" {
                continue;
            }
            for entity in entities_of(model, domain.node) {
                for edge in anchored_edges_of(model, entity) {
                    let end = entity_at(model, index, domain.system, &model[edge]);
                    let Some((to, target)) = end.filter(|(to, _)| to.node != domain.node) else {
                        continue;
                    };
                    let incoming = by_domain.entry((domain.system, to.node)).or_default();
                    incoming.push(Incoming {
                        domain,
                        entity,
                        edge,
                        target,
                    });
                }
            }
        }
        Self { by_domain }
    }
}

/// The entities of other domains on a canvas, by the id of their card.
#[derive(Default)]
struct Ghosts {
    by_key: OrderedMap<String, GhostEntity>,
}

impl Ghosts {
    /// The id of the card. Two domains of one id share it: the first one is shown.
    fn add(&mut self, model: &Model, index: &PathIndex, domain: Placed, entity: NodeAt) -> String {
        let (block, entity_id) = (&model[domain.node], &model[entity].id);
        let key = node_path_ref_id(&[&block.id, entity_id]);
        if !self.by_key.contains_key(&key) {
            let mut path = index.path_of(model, &domain);
            path.push(entity_id.clone());
            let ghost = GhostEntity {
                node: entity,
                key: key.clone(),
                path,
                parent_domain_label: block.name().into(),
                parent_domain_id: block.id.clone(),
            };
            self.by_key.set(key.clone(), ghost);
        }
        key
    }
}

/// `extractEntityView()`: the entities of a domain with their relations. Without a domain
/// at `path`, or without entities in it, the page is empty.
pub fn extract_entity_view(
    model: &mut Model,
    systems: &[NodeAt],
    index: &PathIndex,
    incoming: &IncomingRelations,
    path: &[String],
) -> ViewSlice {
    let mut slice = ViewSlice::empty(Rc::default());
    let Some(chain) = resolve_container_chain(model, systems, path) else {
        return slice;
    };
    let mut ancestor_chain = chain.nodes;
    let domain = ancestor_chain.pop();
    let domain = domain.filter(|&domain| model[domain].kind == "domain");
    let (Some(&system), Some(domain)) = (ancestor_chain.first(), domain) else {
        return slice;
    };
    // All of them: of two with one id both are on the canvas.
    let entities = model.children_of_kind(domain, "entity");
    if entities.is_empty() {
        return slice;
    }

    let mut ghosts = Ghosts::default();
    for &entity in &entities {
        let edges: Vec<EdgeAt> = anchored_edges_of(model, entity).collect();
        for at in edges {
            let Some((to, target)) = entity_at(model, index, system, &model[at]) else {
                continue;
            };
            if to.node == domain {
                let id = model[target].id.clone();
                slice.child_edges.push(with_target(model, at, &id));
                continue;
            }
            let edge = KrsEdge {
                to: ghosts.add(model, index, to, target),
                ..model[at].clone()
            };
            slice.ghost_entity_edges.push(model.add_edge(edge));
        }
    }
    for relation in incoming
        .by_domain
        .get(&(system, domain))
        .into_iter()
        .flatten()
    {
        let edge = model[relation.edge].clone();
        let to = model[relation.target].id.clone();
        // As the page of the entity that holds the reference spells it.
        let written = KrsEdge {
            to: node_path_ref_id(&[&model[domain].id, &to]),
            ..edge.clone()
        };
        let edge = KrsEdge {
            from: ghosts.add(model, index, relation.domain, relation.entity),
            to,
            written: Some(model.add_edge(written)),
            ..edge
        };
        slice.ghost_entity_edges.push(model.add_edge(edge));
    }

    slice.container_node = Some(domain);
    slice.child_nodes = entities;
    slice.ancestor_chain = ancestor_chain;
    let ghosts = ghosts.by_key.into_entries().into_iter();
    slice.ghost_entities = ghosts.map(|(_, ghost)| ghost).collect();
    slice
}

/// The relations between entities whose tables are both in `store`, as edges between
/// these tables. Of the relations between two tables the first one counts.
pub fn project_store_relations(model: &Model, index: &PathIndex, store: NodeAt) -> Vec<KrsEdge> {
    let store = &model[store];
    if store.kind != "database" {
        return Vec::new();
    }
    let leaves = model.ids_of(&store.children);
    let leaf_of = |entity: &'_ KrsNode| {
        let table = entity.table_ref.as_ref()?;
        let is_here = table.parent == store.id && leaves.contains(&*table.child);
        is_here.then(|| table.child.clone())
    };
    let mut seen = HashSet::new();
    let mut projected = Vec::new();
    for domain in &index.placed {
        if model[domain.node].kind != "domain" {
            continue;
        }
        for entity in entities_of(model, domain.node) {
            let entity = &model[entity];
            let Some(from) = leaf_of(entity) else {
                continue;
            };
            let edges = entity.edges.iter().map(|&at| &model[at]);
            for edge in edges.filter(|edge| is_anchored_at(entity, edge)) {
                let target = entity_at(model, index, domain.system, edge);
                let Some(to) = target.and_then(|(_, target)| leaf_of(&model[target])) else {
                    continue;
                };
                if seen.insert((from.clone(), to.clone())) {
                    let mut tags = edge.tags.clone().unwrap_or_default();
                    tags.push("projected".into());
                    projected.push(derived_edge(edge, &from, &to, tags));
                }
            }
        }
    }
    projected
}

/// The edges a store has recorded, and the projected ones between tables that have none.
/// A recorded edge without a label takes that of the relation in its direction.
pub fn union_projected_relations(
    model: &mut Model,
    recorded: Vec<EdgeAt>,
    projected: Vec<KrsEdge>,
) -> Vec<EdgeAt> {
    let mut recorded_at = HashMap::new();
    let mut occupied = HashSet::new();
    for (place, &at) in recorded.iter().enumerate() {
        let KrsEdge { from, to, .. } = &model[at];
        recorded_at.entry(edge_key(from, to)).or_insert(place);
        occupied.insert(edge_key(to, from));
    }
    let mut edges = recorded;
    for edge in projected {
        let key = edge_key(&edge.from, &edge.to);
        if let Some(&place) = recorded_at.get(&key) {
            let record = &model[edges[place]];
            if record.label.is_none() && edge.label.is_some() {
                let labelled = KrsEdge {
                    label: edge.label,
                    ..record.clone()
                };
                edges[place] = model.add_edge(labelled);
            }
        } else if !occupied.contains(&key) {
            edges.push(model.add_edge(edge));
        }
    }
    edges
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::super::model::samples::model_of;
    use super::super::view_extract::ViewExtractor;
    use super::*;

    type Edges<'e> = &'e [(&'e str, &'e str, &'e [&'e str])];

    /// The page of a domain, with its edges as texts: those in it, and those of its ghosts.
    fn page_of(
        nodes: &Value,
        edges: Edges,
        path: &[&str],
    ) -> (ViewSlice, Vec<String>, Vec<String>) {
        let (model, file) = model_of(nodes.clone(), edges, &[0]);
        let mut pages = ViewExtractor::new(model, &file);
        let path: Vec<String> = path.iter().map(|&id| id.into()).collect();
        let slice = pages.entity_page(&path);
        let texts = |edges: &[EdgeAt]| -> Vec<String> {
            let edges = edges.iter().map(|&at| &pages.model[at]);
            let text = |edge: &KrsEdge| {
                let written = edge.written.map(|at| format!(" ({})", pages.model[at].to));
                format!("{}->{}{}", edge.from, edge.to, written.unwrap_or_default())
            };
            edges.map(text).collect()
        };
        let (inner, ghosts) = (texts(&slice.child_edges), texts(&slice.ghost_entity_edges));
        (slice, inner, ghosts)
    }

    /// `S.Order` with `Order` and `Line`, and `S.Pay` with `Bill`.
    fn two_domains() -> Value {
        json!([
            {"kind": "system", "id": "S", "children": [1, 4]},
            {"kind": "domain", "id": "Order", "children": [2, 3]},
            {"kind": "entity", "id": "Order", "edges": [0, 1, 2]},
            {"kind": "entity", "id": "Line"},
            {"kind": "domain", "id": "Pay", "label": "Payment", "children": [5]},
            {"kind": "entity", "id": "Bill"}
        ])
    }

    #[test]
    fn a_relation_to_another_domain_is_a_ghost_on_both_pages() {
        let nodes = two_domains();
        let edges: Edges = &[
            ("Order", "Line", &["S", "Order", "Line"]),
            ("Order", "Pay.Bill", &["S", "Pay", "Bill"]),
            // Not from the entity that declares it.
            ("Line", "Pay.Bill", &["S", "Pay", "Bill"]),
        ];
        let (order, inner, ghosts) = page_of(&nodes, edges, &["S", "Order"]);
        assert_eq!(
            (inner, ghosts),
            (vec!["Order->Line".into()], vec!["Order->Pay.Bill".into()])
        );
        let [ghost] = &order.ghost_entities[..] else {
            panic!("one ghost");
        };
        assert_eq!(
            (&*ghost.parent_domain_label, &*ghost.parent_domain_id),
            ("Payment", "Pay")
        );
        assert_eq!(ghost.path, ["S", "Pay", "Bill"]);

        let (pay, inner, ghosts) = page_of(&nodes, edges, &["S", "Pay"]);
        assert!(inner.is_empty());
        assert_eq!(ghosts, ["Order.Order->Bill (Pay.Bill)"]);
        assert_eq!(pay.ghost_entities[0].path, ["S", "Order", "Order"]);
        assert!(page_of(&nodes, edges, &["S"]).0.container_node.is_none());
    }

    #[test]
    fn two_entities_of_one_id_are_both_shown_and_the_later_one_is_meant() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 4]},
            {"kind": "domain", "id": "A", "children": [2, 3]},
            {"kind": "entity", "id": "E", "edges": [0]},
            {"kind": "entity", "id": "E", "edges": [1]},
            {"kind": "domain", "id": "B", "children": [5]},
            {"kind": "entity", "id": "F"}
        ]);
        let edges: Edges = &[
            ("E", "B.F", &["S", "B", "F"]),
            ("E", "B.F", &["S", "B", "F"]),
        ];
        let (own, _, ghosts) = page_of(&nodes, edges, &["S", "A"]);
        assert_eq!((own.child_nodes.len(), ghosts.len()), (2, 2));
        let (other, _, ghosts) = page_of(&nodes, edges, &["S", "B"]);
        assert_eq!(ghosts.len(), 1);
        assert_eq!(other.ghost_entities[0].node, own.child_nodes[1]);
    }

    #[test]
    fn domains_of_one_id_share_a_card_and_of_one_path_the_first_counts() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 3, 6, 9]},
            {"kind": "domain", "id": "Own", "children": [2]},
            {"kind": "entity", "id": "X", "edges": [0, 1, 2]},
            {"kind": "service", "id": "A", "children": [4]},
            {"kind": "domain", "id": "D", "children": [5]},
            {"kind": "entity", "id": "E"},
            {"kind": "service", "id": "B", "children": [7]},
            {"kind": "domain", "id": "D", "children": [8]},
            {"kind": "entity", "id": "E"},
            {"kind": "service", "id": "A", "children": [10]},
            {"kind": "domain", "id": "D", "children": [11]},
            {"kind": "entity", "id": "Late"}
        ]);
        let edges: Edges = &[
            ("X", "B.D.E", &["S", "B", "D", "E"]),
            ("X", "A.D.E", &["S", "A", "D", "E"]),
            ("X", "A.D.Late", &["S", "A", "D", "Late"]),
        ];
        let (own, _, ghosts) = page_of(&nodes, edges, &["S", "Own"]);
        assert_eq!(ghosts, ["X->D.E", "X->D.E"]);
        assert_eq!(own.ghost_entities.len(), 1);
        assert_eq!(own.ghost_entities[0].path, ["S", "B", "D", "E"]);
    }

    #[test]
    fn a_top_level_domain_has_ghosts_without_a_system_in_their_path() {
        let nodes = json!([
            {"kind": "domain", "id": "A", "children": [1]},
            {"kind": "entity", "id": "E", "edges": [0]},
            {"kind": "domain", "id": "B", "children": [3]},
            {"kind": "entity", "id": "F"}
        ]);
        let (model, mut file) = model_of(nodes, &[("E", "B.F", &["B", "F"])], &[]);
        file.domains = serde_json::from_value(json!([0, 2])).unwrap();
        let slice = ViewExtractor::new(model, &file).entity_page(&["A".into()]);
        assert_eq!(slice.ghost_entities[0].path, ["B", "F"]);
    }

    #[test]
    fn a_system_listed_twice_counts_once() {
        let edges: Edges = &[
            ("Order", "Line", &["S", "Order", "Line"]),
            ("Order", "Pay.Bill", &["S", "Pay", "Bill"]),
            ("Line", "Pay.Bill", &["S", "Pay", "Bill"]),
        ];
        let (model, file) = model_of(two_domains(), edges, &[0, 0]);
        let mut pages = ViewExtractor::new(model, &file);
        let slice = pages.entity_page(&["S".into(), "Pay".into()]);
        assert_eq!(slice.ghost_entity_edges.len(), 1);
    }

    #[test]
    fn only_a_domain_and_an_entity_are_meant_by_their_ids() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 3]},
            {"kind": "service", "id": "D", "children": [2]},
            {"kind": "entity", "id": "E"},
            {"kind": "domain", "id": "D", "children": [4, 5]},
            {"kind": "entity", "id": "E", "edges": [0]},
            {"kind": "usecase", "id": "E"}
        ]);
        let (slice, inner, _) = page_of(&nodes, &[("E", "E", &["S", "D", "E"])], &["S", "D"]);
        // The path of the page takes the service, which stands first.
        assert!(slice.container_node.is_none() && inner.is_empty());
        let (model, file) = model_of(nodes, &[("E", "E", &["S", "D", "E"])], &[0]);
        let places = PathIndex::new(&model, &file.systems);
        let path = ["D".to_string()];
        let (domain, entity) = places.entity_at(file.systems[0], &path, "E").unwrap();
        let system = &model[file.systems[0]];
        assert_eq!(domain.node, system.children[1]);
        assert_eq!(entity, model[domain.node].children[0]);
    }
}
