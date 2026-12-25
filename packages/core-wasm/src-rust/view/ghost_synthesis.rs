//! What the page of a service shows of the nodes around it (`view/ghost-synthesis.ts`).

use std::collections::HashSet;

use super::anchored_edges::{
    ChildEnds, anchored_edges_of, peer_end, with_child_anchored_edges, with_target,
};
use super::derived_edges::DomainsByPath;
use super::model::{EdgeAt, KrsEdge, Model, NodeAt};
use super::path_index::{PathIndex, Placed};
use super::unassigned_system::system_path;
use super::view_slice::{GhostDomain, GhostService, GhostSystem, ViewSlice};
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_key;

/// The first node a whole path from a system names.
fn ghost_endpoint<'i>(
    model: &'i Model,
    index: &'i PathIndex,
    path: &'i [String],
) -> Option<&'i Placed> {
    let (system, below) = path.split_first()?;
    let mut places = index.at(model, below);
    places.find(|place| model[place.system].id == *system)
}

/// The frame of a system among `frames`, by the system's id.
fn frame_of<'f>(
    frames: &'f mut OrderedMap<String, GhostSystem>,
    model: &Model,
    system_node: NodeAt,
) -> Option<&'f mut GhostSystem> {
    let id = &model[system_node].id;
    if !frames.contains_key(id) {
        let frame = GhostSystem {
            system_node,
            visible_services: Vec::new(),
        };
        frames.set(id.clone(), frame);
    }
    frames.get_mut(id)
}

fn frames_in_order(frames: OrderedMap<String, GhostSystem>) -> Vec<GhostSystem> {
    let frames = frames.into_entries().into_iter();
    frames.map(|(_, frame)| frame).collect()
}

/// The callers in other systems, and their edges from the ghosts.
fn caller_ghost_systems(
    model: &mut Model,
    container: NodeAt,
    system: NodeAt,
    systems: &[NodeAt],
) -> (Vec<GhostSystem>, Vec<EdgeAt>) {
    let (system_id, container_id) = (&model[system].id, &model[container].id);
    let mut frames = OrderedMap::default();
    let mut made = Vec::new();
    for &other in systems {
        if model[other].id == *system_id {
            continue;
        }
        for at in with_child_anchored_edges(model, other) {
            let edge = &model[at];
            let is_call = match edge.target.as_deref() {
                Some([system, node]) => system == system_id && node == container_id,
                _ => false,
            };
            let mut children = model[other].children.iter().copied();
            let caller = children.find(|&child| is_call && model[child].id == edge.from);
            let Some(caller) = caller else {
                continue;
            };
            let path = vec![model[other].id.clone(), edge.from.clone()];
            made.push(KrsEdge {
                from: node_path_key(&path),
                to: container_id.clone(),
                written: Some(at),
                ..edge.clone()
            });
            if let Some(frame) = frame_of(&mut frames, model, other)
                && !frame.visible_services.iter().any(|own| own.path == path)
            {
                frame.visible_services.push(GhostService {
                    node: caller,
                    path,
                    sub_label: None,
                });
            }
        }
    }
    let edges = made.into_iter().map(|edge| model.add_edge(edge)).collect();
    (frames_in_order(frames), edges)
}

/// The nodes of other systems `edges` end on, and the edges that end on one.
fn ghost_systems(
    model: &Model,
    index: &PathIndex,
    edges: &[EdgeAt],
) -> (Vec<GhostSystem>, Vec<EdgeAt>) {
    let mut frames = OrderedMap::default();
    let mut found = Vec::new();
    for &at in edges {
        let path = model[at].target.as_deref().unwrap_or_default();
        let Some(place) = ghost_endpoint(model, index, path) else {
            continue;
        };
        found.push(at);
        if let Some(frame) = frame_of(&mut frames, model, place.system)
            && !frame.visible_services.iter().any(|own| own.path == path)
        {
            let ancestors = index.ancestors(place);
            let names: Vec<_> = ancestors.iter().map(|&at| model[at].name()).collect();
            frame.visible_services.push(GhostService {
                node: place.node,
                path: path.to_vec(),
                sub_label: (!names.is_empty()).then(|| names.join(" › ")),
            });
        }
    }
    (frames_in_order(frames), found)
}

/// The ghosts of domains by their node, each with a key no other card has.
struct GhostDomains<'m> {
    model: &'m Model,
    system_path: &'m [String],
    taken_keys: HashSet<String>,
    ghosts: OrderedMap<NodeAt, GhostDomain>,
}

impl GhostDomains<'_> {
    fn key_of(&mut self, node: NodeAt, service: NodeAt) -> String {
        if let Some(known) = self.ghosts.get(&node) {
            return known.key.clone();
        }
        let (domain, service) = (&self.model[node], &self.model[service]);
        let mut key = domain.id.clone();
        // An id may spell the longer key too.
        while self.taken_keys.contains(&key) {
            key = node_path_key(&[&service.id, &key]);
        }
        self.taken_keys.insert(key.clone());
        let mut path = self.system_path.to_vec();
        path.extend([service.id.clone(), domain.id.clone()]);
        let ghost = GhostDomain {
            node,
            key: key.clone(),
            path,
            parent_service_label: service.name().into(),
            parent_service_id: service.id.clone(),
        };
        self.ghosts.set(node, ghost);
        key
    }
}

/// The domains of other services that edges connect with those of this one.
fn ghost_domains(
    model: &mut Model,
    container: NodeAt,
    system: NodeAt,
) -> (Vec<GhostDomain>, Vec<EdgeAt>) {
    let system_path = system_path(&model[system]);
    let services = model.children_of_kind(system, "service");
    let domains = DomainsByPath::new(model, &services, system_path);
    let own_domains = model.children_of_kind(container, "domain");
    let own_ids = own_domains.iter().map(|&at| model[at].id.clone());
    let mut ghosts = GhostDomains {
        model,
        system_path,
        taken_keys: own_ids.collect(),
        ghosts: OrderedMap::default(),
    };

    let mut outgoing: Vec<(EdgeAt, String)> = Vec::new();
    for &domain in &own_domains {
        for at in anchored_edges_of(model, domain) {
            let target = domains.target_of(&model[at]);
            if let Some(target) = target.filter(|target| target.service != container) {
                outgoing.push((at, ghosts.key_of(target.domain, target.service)));
            }
        }
    }
    let mut incoming: Vec<(EdgeAt, String, String)> = Vec::new();
    for &service in services.iter().filter(|&&service| service != container) {
        for domain in model.children_of_kind(service, "domain") {
            for at in anchored_edges_of(model, domain) {
                let target = domains.target_of(&model[at]);
                if let Some(target) = target.filter(|target| target.service == container) {
                    let to = model[target.domain].id.clone();
                    incoming.push((at, ghosts.key_of(domain, service), to));
                }
            }
        }
    }

    let ghosts = ghosts.ghosts.into_entries().into_iter();
    let ghosts = ghosts.map(|(_, ghost)| ghost).collect();
    let mut edges = Vec::new();
    for (at, to) in &outgoing {
        edges.push(with_target(model, *at, to));
    }
    for (at, from, to) in incoming {
        let into = with_target(model, at, &to);
        let edge = KrsEdge {
            from,
            written: Some(into),
            ..model[into].clone()
        };
        edges.push(model.add_edge(edge));
    }
    (ghosts, edges)
}

/// Adds to the page of `container`, which stands directly in `system`, what is
/// connected with it: users, nodes of other systems and domains of other services.
pub fn synthesize_ghosts(
    model: &mut Model,
    index: &PathIndex,
    systems: &[NodeAt],
    system: NodeAt,
    container: NodeAt,
    slice: &mut ViewSlice,
) {
    let mut scope_edges = with_child_anchored_edges(model, system);
    let ends = ChildEnds::new(model, system, system_path(&model[system]));
    let end_of = |&at: &EdgeAt| ends.of(&model[at]).map(String::from);
    let own_ends: Vec<_> = scope_edges.iter().map(end_of).collect();
    for (at, to) in scope_edges.iter_mut().zip(&own_ends) {
        if let Some(to) = to {
            *at = with_target(model, *at, to);
        }
    }

    let users = model.children_of_kind(system, "user");
    let user_ids = model.ids_of(&users);
    let id = &*model[container].id;
    let connects = |&at: &EdgeAt| {
        let (from, to) = (&*model[at].from, &*model[at].to);
        (user_ids.contains(from) && to == id) || (user_ids.contains(to) && from == id)
    };
    slice.ghost_user_edges = scope_edges.iter().copied().filter(connects).collect();
    let ends = |&at: &EdgeAt| [&*model[at].from, &*model[at].to];
    let connected: HashSet<&str> = slice.ghost_user_edges.iter().flat_map(ends).collect();
    let is_shown = |&user: &NodeAt| model[user].id != id && connected.contains(&*model[user].id);
    slice.ghost_users = users.into_iter().filter(is_shown).collect();

    let ends = ChildEnds::new(model, system, system_path(&model[system]));
    let mut container_path = system_path(&model[system]).to_vec();
    container_path.push(id.into());
    let cards = model.drawn_children(container);
    let card_ids = model.ids_of(&cards);
    let own_edges: HashSet<EdgeAt> = model[container].edges.iter().copied().collect();
    let leaves = |&at: &EdgeAt| {
        let edge = &model[at];
        let is_on_page = || {
            own_edges.contains(&at) && peer_end(edge, &container_path, &card_ids, false).is_some()
        };
        edge.from == id && !ends.is_end_of(edge) && !is_on_page()
    };
    let leaving: Vec<_> = scope_edges.into_iter().filter(leaves).collect();
    (slice.ghost_systems, slice.ghost_system_edges) = ghost_systems(model, index, &leaving);

    (slice.caller_ghost_systems, slice.caller_ghost_system_edges) =
        caller_ghost_systems(model, container, system, systems);
    (slice.ghost_domains, slice.ghost_domain_edges) = ghost_domains(model, container, system);
}
