//! Two pages of the system view in one (`diff/view-diff.ts`). Both are of one table of
//! nodes and edges.

use std::collections::{HashMap, HashSet};

use serde_json::value::{RawValue, to_raw_value};

use super::states::{
    DetailChange, DiffState, EdgeChanges, EdgeDiff, EdgeDiffMeta, NodeDiff, edge_states,
    list_change, pair_edges, text_change,
};
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::render::layout_grouping::CanvasScope;
use crate::render::layout_options::{NodeChanges, NodeDiffMeta};
use crate::resolver::bare_id_view::bare_id_view;
use crate::view::edge_key::edge_style_key;
use crate::view::model::{EdgeAt, KrsEdge, KrsNode, Model, NodeAt};
use crate::view::unassigned_system::{is_unassigned_system, system_path};
use crate::view::view_extract::system_frame_keys;
use crate::view::view_slice::{DomainEdgeDetail, EdgeDetails, SystemFrameEdges, ViewSlice};

/// All paths of each id, the one a bare id means first.
pub type Ranking = OrderedMap<String, Vec<Vec<String>>>;

pub struct DiffedView {
    pub slice: ViewSlice,
    /// By the bare id: the cards, and with them the systems and the ghosts of users.
    pub nodes: NodeDiff,
    /// The cards alone, by their path.
    pub nodes_by_path: NodeDiff,
    /// The bare ids of the cards.
    pub card_ids: HashSet<String>,
    /// By the edge itself, and by its two ends.
    pub edges: EdgeDiff,
}

fn node_changes(before: &KrsNode, after: &KrsNode) -> Option<NodeChanges> {
    let description = |node: &KrsNode| node.properties.description.clone();
    let changes = NodeChanges {
        label: text_change(&before.label, &after.label),
        annotations: list_change(&before.annotations, &after.annotations),
        description: text_change(&description(before), &description(after)),
    };
    (changes != NodeChanges::default()).then_some(changes)
}

/// `diffNodeArray()`: all nodes, those of `after` first. Each comes with the key that finds
/// it on the other side; of two with one key the later counts.
fn diff_keyed_nodes(
    model: &Model,
    before: &[(&str, NodeAt)],
    after: &[(&str, NodeAt)],
    mut record: impl FnMut(&str, NodeDiffMeta),
) -> Vec<NodeAt> {
    let earlier: HashMap<&str, NodeAt> = before.iter().copied().collect();
    let mut merged = Vec::with_capacity(after.len());
    for &(key, at) in after {
        let node = &model[at];
        let meta = match earlier.get(key) {
            None => DiffState::Added.into(),
            Some(&previous) => {
                let changes = node_changes(&model[previous], node);
                // New annotations are shown on their badge, and the card is as it was.
                let is_changed = changes
                    .as_ref()
                    .is_some_and(|own| own.label.is_some() || own.description.is_some());
                let state = match is_changed {
                    true => DiffState::Changed,
                    false => DiffState::Unchanged,
                };
                NodeDiffMeta::with_changes(state, changes)
            }
        };
        record(&node.id, meta);
        merged.push(at);
    }
    let kept: HashSet<&str> = after.iter().map(|&(key, _)| key).collect();
    for &(key, at) in before {
        if !kept.contains(key) {
            record(&model[at].id, DiffState::Removed.into());
            merged.push(at);
        }
    }
    merged
}

/// [`diff_keyed_nodes`] by the ids of the nodes.
fn diff_nodes(
    model: &Model,
    before: &[NodeAt],
    after: &[NodeAt],
    record: impl FnMut(&str, NodeDiffMeta),
) -> Vec<NodeAt> {
    let [before, after] = [before, after].map(|nodes| -> Vec<(&str, NodeAt)> {
        nodes.iter().map(|&at| (&*model[at].id, at)).collect()
    });
    diff_keyed_nodes(model, &before, &after, record)
}

fn keyed<'k>(keys: &'k [String], nodes: &[NodeAt]) -> Vec<(&'k str, NodeAt)> {
    let keys = keys.iter().map(String::as_str);
    keys.zip(nodes.iter().copied()).collect()
}

/// `diffEdgeArray()`. An edge of a cycle is drawn as any other, so of that a copy is made;
/// all others stay the edge they are, which the layout knows them by.
fn diff_edges(
    model: &mut Model,
    before: &[EdgeAt],
    after: &[EdgeAt],
    diff: &mut EdgeDiff,
) -> Vec<EdgeAt> {
    let union = pair_edges(before, after, |at| model[at].diff_identity().keys(), diff);
    let edges = union.into_iter().map(|(at, _)| {
        if model[at].cyclic != Some(true) {
            return at;
        }
        let edge = KrsEdge {
            cyclic: None,
            ..model[at].clone()
        };
        model.add_edge(edge)
    });
    edges.collect()
}

/// The rows of a derived edge on one side, and what each is known by.
fn read_details(rows: &[Box<RawValue>]) -> Vec<(DetailKey, DomainEdgeDetail<'_>)> {
    let rows = rows.iter();
    let rows = rows.filter_map(|row| serde_json::from_str::<DomainEdgeDetail>(row.get()).ok());
    let with_key = rows.map(|row| {
        let label = row.label.as_deref().unwrap_or_default();
        let key = [&*row.from_domain_id, &*row.to_domain_id, label].map(String::from);
        (key, row)
    });
    with_key.collect()
}

type DetailKey = [String; 3];

fn written(detail: &DomainEdgeDetail, state: Option<DiffState>) -> Option<Box<RawValue>> {
    let detail = DomainEdgeDetail {
        from_domain_id: (&*detail.from_domain_id).into(),
        from_domain_label: (&*detail.from_domain_label).into(),
        to_domain_id: (&*detail.to_domain_id).into(),
        to_domain_label: (&*detail.to_domain_label).into(),
        label: detail.label.as_deref().map(Into::into),
        diff_state: state.map(DiffState::as_str),
    };
    // Texts alone can always be written.
    to_raw_value(&detail).ok()
}

/// `diffImplicitEdgeDetails()`: the edges of domains behind each derived one, each with its
/// state. A derived edge that is on both sides has changed if they have.
fn diff_details(
    model: &Model,
    before: &EdgeDetails,
    after: &EdgeDetails,
    edges: &[EdgeAt],
    diff: &mut EdgeDiff,
) -> EdgeDetails {
    let mut merged = EdgeDetails::default();
    if before.is_empty() && after.is_empty() {
        return merged;
    }
    let owners = edges.iter().map(|&at| &model[at]).map(|edge| {
        let key = edge_style_key(&edge.from, &edge.to, edge.kind.as_deref());
        (key, edge)
    });
    let owners: HashMap<String, &KrsEdge> = owners.collect();
    let in_after = after.entries().iter().map(|(key, _)| key);
    let in_after = in_after.filter(|key| !before.contains_key(*key));
    let keys = before.entries().iter().map(|(key, _)| key).chain(in_after);
    for key in keys {
        let sides = [before.get(key), after.get(key)];
        let [earlier, later] = sides.map(|rows| read_details(rows.map_or(&[], Vec::as_slice)));
        let known_of = |rows: &[(DetailKey, _)]| -> HashSet<DetailKey> {
            rows.iter().map(|(key, _)| key.clone()).collect()
        };
        let [in_before, in_after] = [known_of(&earlier), known_of(&later)];
        let mut change = DetailChange {
            added: Vec::new(),
            removed: Vec::new(),
        };
        let mut rows = Vec::new();
        for (key, row) in &later {
            let is_known = in_before.contains(key);
            let state = match is_known {
                true => DiffState::Unchanged,
                false => DiffState::Added,
            };
            rows.extend(written(row, Some(state)));
            if !is_known {
                change.added.extend(written(row, None));
            }
        }
        for (_, row) in earlier.iter().filter(|(key, _)| !in_after.contains(key)) {
            rows.extend(written(row, Some(DiffState::Removed)));
            change.removed.extend(written(row, None));
        }
        merged.set(key.clone(), rows);

        // What only one side has is an edge that came or went, and has that state.
        let is_on_both = sides.iter().all(Option::is_some);
        let is_changed = !change.added.is_empty() || !change.removed.is_empty();
        let Some(owner) = owners.get(key).filter(|_| is_on_both && is_changed) else {
            continue;
        };
        for key in owner.diff_identity().keys() {
            if let Some(meta) = diff.get_mut(&key)
                && meta.state == DiffState::Unchanged
            {
                *meta = EdgeDiffMeta {
                    state: DiffState::Changed,
                    changes: Some(EdgeChanges {
                        domain_edges: change.clone(),
                    }),
                };
            }
        }
    }
    merged
}

/// `diffSystemFrames()`: the edges of each frame, with the states they have in it. Another
/// frame may have an edge between nodes of the same ids.
fn diff_frames(
    model: &mut Model,
    before: Option<&OrderedMap<String, SystemFrameEdges>>,
    after: Option<&OrderedMap<String, SystemFrameEdges>>,
    diff: &mut EdgeDiff,
) -> Option<OrderedMap<String, SystemFrameEdges>> {
    if before.is_none() && after.is_none() {
        return None;
    }
    let frames = [before, after].into_iter().flatten();
    let frames = frames.flat_map(|frames| frames.entries());
    let keys: OrderedMap<&String, ()> = frames.map(|(key, _)| (key, ())).collect();
    let no_details = EdgeDetails::default();
    let mut merged = OrderedMap::default();
    for (key, ()) in keys.into_entries() {
        let sides = [before, after].map(|frames| frames.and_then(|frames| frames.get(key)));
        let [earlier, later] = sides.map(|frame| frame.map_or(&[][..], |own| &own.edges));
        let details = sides.map(|own| own.map_or(&no_details, |own| &own.implicit_edge_details));
        let mut own = EdgeDiff::default();
        let edges = diff_edges(model, earlier, later, &mut own);
        let details = diff_details(model, details[0], details[1], &edges, &mut own);
        let frame = SystemFrameEdges {
            edges,
            implicit_edge_details: details,
            edge_diff_state: Some(edge_states(&own)),
        };
        for (key, meta) in own.into_entries() {
            diff.set(key, meta);
        }
        merged.set(key.clone(), frame);
    }
    Some(merged)
}

/// What the cards of the page have around them, as the layout says it (`canvasCardPathOf()`).
fn path_around<'m>(model: &'m Model, slice: &ViewSlice) -> Vec<&'m str> {
    let Some(container) = slice.container_node.map(|at| &model[at]) else {
        return Vec::new();
    };
    if slice.ancestor_chain.is_empty() && is_unassigned_system(container) {
        return Vec::new();
    }
    let around = slice.ancestor_chain.iter().map(|&at| &*model[at].id);
    around.chain([&*container.id]).collect()
}

fn frame_scope(system: &KrsNode) -> CanvasScope<'_> {
    let path = system_path(system).iter().map(String::as_str);
    CanvasScope::new(path.collect(), &[])
}

struct CardDiff {
    id: String,
    meta: NodeDiffMeta,
}

/// The states of the cards by their path.
#[derive(Default)]
struct CardDiffs(OrderedMap<String, CardDiff>);

impl CardDiffs {
    fn recorder<'r>(&'r mut self, scope: &'r CanvasScope) -> impl FnMut(&str, NodeDiffMeta) + 'r {
        |id, meta| {
            let id = id.to_string();
            self.0.set(scope.path_id_of(&id), CardDiff { id, meta });
        }
    }

    /// `bareIdView()`, by the ranking of the later model and after that of the earlier one.
    fn by_id(&self, before: &Ranking, after: &Ranking) -> NodeDiff {
        let mut ranking = Ranking::default();
        for CardDiff { id, .. } in self.0.values() {
            if ranking.contains_key(id) {
                continue;
            }
            let [earlier, later] = [before, after].map(|own| own.get(id).into_iter().flatten());
            let mut known = HashSet::new();
            let paths = later.chain(earlier).filter(|path| known.insert(*path));
            ranking.set(id.clone(), paths.cloned().collect());
        }
        let places = bare_id_view(&self.0, |card| &card.id, Some(&ranking)).into_iter();
        let cards = places.map(|at| &self.0.entries()[at].1);
        cards
            .map(|card| (card.id.clone(), card.meta.clone()))
            .collect()
    }
}

/// `diffSystemViewSlices()`. What only the later page has a say in, as the ghosts of other
/// systems, is taken from it.
pub fn diff_system_slices(
    model: &mut Model,
    before: ViewSlice,
    after: ViewSlice,
    [ranking_before, ranking_after]: [&Ranking; 2],
) -> DiffedView {
    let mut cards = CardDiffs::default();
    let mut edges = EdgeDiff::default();

    let mut of_systems = NodeDiff::default();
    let [keys_before, keys_after] =
        [&before.systems, &after.systems].map(|systems| system_frame_keys(model, systems));
    let by_frame = [
        keyed(&keys_before, &before.systems),
        keyed(&keys_after, &after.systems),
    ];
    let mut systems = diff_keyed_nodes(model, &by_frame[0], &by_frame[1], |id, meta| {
        of_systems.set(id.into(), meta);
    });
    let children_by_frame = by_frame.map(|systems| -> HashMap<&str, Vec<NodeAt>> {
        let children = systems.into_iter();
        children
            .map(|(key, at)| (key, model[at].children.clone()))
            .collect()
    });
    let children_of = |side: usize, key: &str| {
        let children = children_by_frame[side].get(key);
        children.map_or(&[][..], Vec::as_slice)
    };

    // The first system has its cards in the slice itself. The earlier slice has those of its
    // own first one, which may be another.
    let primary = systems.first().map(|&at| &model[at]);
    let first_before = before.systems.first().map(|&at| &model[at].id);
    let earlier_children = match primary {
        Some(system) if first_before != Some(&system.id) => children_of(0, &system.id),
        _ => &before.child_nodes,
    };
    let scope = match primary {
        // The later model has no system, and its page no place for these.
        Some(system) if after.systems.is_empty() && systems.len() > 1 => frame_scope(system),
        _ => CanvasScope::new(path_around(model, &after), &after.expanded_frames),
    };
    let child_nodes = diff_nodes(
        model,
        earlier_children,
        &after.child_nodes,
        cards.recorder(&scope),
    );
    let keys = system_frame_keys(model, &systems);
    for (system, key) in systems.iter_mut().zip(&keys).skip(1) {
        let scope = frame_scope(&model[*system]);
        let children = diff_nodes(
            model,
            children_of(0, key),
            children_of(1, key),
            cards.recorder(&scope),
        );
        let merged = KrsNode {
            children,
            ..model[*system].clone()
        };
        *system = model.add_node(merged);
    }

    let mut nodes = cards.by_id(ranking_before, ranking_after);
    for (id, meta) in of_systems.into_entries() {
        nodes.set(id, meta);
    }
    let mut merge =
        |earlier: &[EdgeAt], later: &[EdgeAt]| diff_edges(model, earlier, later, &mut edges);
    let child_edges = merge(&before.child_edges, &after.child_edges);
    let cross_system_edges = merge(&before.cross_system_edges, &after.cross_system_edges);
    let ghost_user_edges = merge(&before.ghost_user_edges, &after.ghost_user_edges);
    let ghost_users = diff_nodes(
        model,
        &before.ghost_users,
        &after.ghost_users,
        |id, meta| {
            nodes.set(id.into(), meta);
        },
    );
    let implicit_edge_details = diff_details(
        model,
        &before.implicit_edge_details,
        &after.implicit_edge_details,
        &[&child_edges[..], &cross_system_edges, &ghost_user_edges].concat(),
        &mut edges,
    );
    let system_edges = diff_frames(
        model,
        before.system_edges.as_ref(),
        after.system_edges.as_ref(),
        &mut edges,
    );
    let cards = cards.0.into_entries().into_iter();
    let mut card_ids = HashSet::new();
    let nodes_by_path = cards.map(|(path, CardDiff { id, meta })| {
        card_ids.insert(id);
        (path, meta)
    });
    DiffedView {
        nodes,
        nodes_by_path: nodes_by_path.collect(),
        card_ids,
        edges,
        slice: ViewSlice {
            child_nodes,
            child_edges,
            ghost_users,
            ghost_user_edges,
            systems,
            cross_system_edges,
            implicit_edge_details,
            system_edges,
            ..after
        },
    }
}

impl DiffedView {
    /// The path the layout gives a card with this id that stands in no frame.
    pub fn path_in_canvas(&self, model: &Model, id: &str) -> Option<String> {
        let ancestors = self.slice.ancestor_chain.iter();
        let around = ancestors.chain(&self.slice.container_node);
        let mut path: Vec<&str> = around.map(|&at| &*model[at].id).collect();
        if path.is_empty() {
            return None;
        }
        path.push(id);
        Some(node_path_ref_id(&path))
    }
}
