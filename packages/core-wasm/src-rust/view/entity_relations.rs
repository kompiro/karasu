//! The relations between entities (`view/entity-relations.ts`). Ported so far: those the
//! canvas of a `database` shows between its tables.

use std::collections::{HashMap, HashSet};

use super::anchored_edges::{derived_edge, is_anchored_at};
use super::edge_key::edge_key;
use super::model::{EdgeAt, KrsEdge, KrsNode, Model, NodeAt};
use super::path_index::{PathIndex, Placed};
use super::unassigned_system::system_path;
use crate::ordered_map::OrderedMap;

/// The entities of a domain. Of two with one id the later one counts, at the place of
/// the first.
fn entities_of(model: &Model, domain: NodeAt) -> Vec<NodeAt> {
    let entities = model.children_of_kind(domain, "entity").into_iter();
    let by_id: OrderedMap<&str, NodeAt> = entities.map(|at| (&*model[at].id, at)).collect();
    by_id.values().copied().collect()
}

/// The entity `edge` ends on, with the place of its domain, among those in `system`.
fn entity_at<'i>(
    model: &'i Model,
    index: &'i PathIndex,
    system: NodeAt,
    edge: &'i KrsEdge,
) -> Option<(&'i Placed, NodeAt)> {
    let (id, domain) = edge.target.as_deref()?.split_last()?;
    let domain = domain.strip_prefix(system_path(&model[system]))?;
    let mut domains = index.at(model, domain);
    let domain =
        domains.find(|place| place.system == system && model[place.node].kind == "domain")?;
    let mut children = model[domain.node].children.iter().rev().copied();
    let entity = children.find(|&at| model[at].kind == "entity" && model[at].id == *id)?;
    Some((domain, entity))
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
