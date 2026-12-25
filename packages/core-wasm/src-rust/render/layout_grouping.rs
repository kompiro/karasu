//! How a canvas groups its cards (`layout-grouping.ts`).

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use super::collapse_stub::Folded;
use super::group_collapse::{GroupIndex, collapse_groups};
use super::group_layout::{
    GroupedLayers, GroupedNode, assign_grouped_layers, group_order_for, resolve_placement_axis,
};
use super::layer_assignment::system_tier;
use super::layout_options::{DiffStates, LayoutOptions, Membership, RenderOptions};
use super::layout_types::GroupAxis;
use super::resolved_styles::{LayoutHints, ResolvedStyles};
use crate::group_key::{boundary_scope_key, scoped_boundary_group_id};
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::{node_path_ref_id, parse_node_path_ref_id};
use crate::view::model::{Card, CardEdge, KrsNode};
use crate::view::view_slice::ExpandedFrame;

/// Where a canvas is in the model.
pub struct CanvasScope<'a> {
    /// The ids of the nodes around the canvas, from the outermost.
    pub path: Vec<&'a str>,
    /// The expanded container of each card that is drawn in its frame.
    expanded_in: HashMap<&'a str, &'a str>,
}

impl<'a> CanvasScope<'a> {
    pub fn new(path: Vec<&'a str>, expanded: &'a [ExpandedFrame]) -> Self {
        let members = expanded.iter().flat_map(|frame| {
            let ids = frame.member_ids.iter();
            ids.map(|id| (id.as_str(), frame.container_id.as_str()))
        });
        Self {
            path,
            expanded_in: members.collect(),
        }
    }

    pub fn is_expanding(&self) -> bool {
        !self.expanded_in.is_empty()
    }

    /// The expanded container `id` is drawn in.
    pub fn expanded_parent_of(&self, id: &str) -> Option<&'a str> {
        self.expanded_in.get(id).copied()
    }

    /// The full path of a card.
    pub fn path_of(&self, id: &str) -> Vec<String> {
        let around = self.path.iter().copied().chain(self.expanded_parent_of(id));
        around.chain([id]).map(String::from).collect()
    }

    pub fn path_id_of(&self, id: &str) -> String {
        node_path_ref_id(&self.path_of(id))
    }
}

/// The entries of an index by path that are of cards right inside `scope`, by the
/// id of the card.
fn project_onto_canvas<V: Clone>(
    index: &OrderedMap<String, V>,
    scope: &[&str],
) -> OrderedMap<String, V> {
    let entries = index.entries().iter().filter_map(|(key, value)| {
        let mut path = parse_node_path_ref_id(key);
        let id = path.pop()?;
        (path == scope).then(|| (id, value.clone()))
    });
    entries.collect()
}

/// The boundaries of each card. One declared inside a node replaces, on that
/// node's canvas, those the card has from the top level.
fn boundary_axis_for(scope: &[&str], options: &RenderOptions) -> Option<Membership> {
    let model = options.boundary_membership.as_ref();
    let mut membership = model.map(|model| project_onto_canvas(model, scope));
    let scoped = options.scoped_boundary_membership.as_ref();
    let scoped = scoped.and_then(|scoped| scoped.get(&boundary_scope_key(scope)));
    for (id, boundaries) in scoped.map_or(&[][..], |scoped| scoped.entries()) {
        let groups = boundaries
            .iter()
            .map(|name| scoped_boundary_group_id(scope, name));
        let membership = membership.get_or_insert_default();
        membership.set(id.clone(), groups.collect());
    }
    membership
}

/// The boundaries of each card of a canvas that is grouped by them. A removed node
/// has the first only: no other boundary may take it.
pub fn canvas_membership_for(scope: &CanvasScope, options: &RenderOptions) -> Option<Membership> {
    if options.group_by != Some(GroupAxis::Boundary) {
        return None;
    }
    let mut membership = boundary_axis_for(&scope.path, options)?;
    let Some(states) = &options.node_diff_state else {
        return Some(membership);
    };
    let by_path = options.node_diff_meta_by_path.as_ref();
    let ids: Vec<String> = membership
        .entries()
        .iter()
        .map(|(id, _)| id.clone())
        .collect();
    for id in ids {
        let path = scope.path.iter().copied().chain([id.as_str()]);
        let path_id = node_path_ref_id(&path.collect::<Vec<_>>());
        // Two systems may have a card of this id: the state of this one first.
        let own = by_path.and_then(|meta| meta.get(&path_id)?.state.as_ref());
        let state = own.or_else(|| states.get(&id));
        if state.is_some_and(|state| state == "removed")
            && let Some(groups) = membership.get_mut(&id)
        {
            groups.truncate(1);
        }
    }
    Some(membership)
}

/// The group of each card, and the order of the groups.
pub struct CanvasAxis {
    pub band_order: Option<Vec<String>>,
    pub group_index: Option<GroupIndex>,
}

impl CanvasAxis {
    pub fn resolve(
        membership: Option<&Membership>,
        cards: &[Card],
        options: &LayoutOptions,
        scope: &CanvasScope,
    ) -> Self {
        let render = options.render;
        let declared = render.declared_group_order.as_deref();
        let (axis, band_order) = match (membership, options.owner_index) {
            (Some(membership), _) => {
                let present: HashSet<&str> = cards.iter().map(|card| card.id.as_str()).collect();
                let (axis, order) = resolve_placement_axis(membership, declared, &present);
                (Some(axis), Some(order))
            }
            (None, Some(owners)) if render.group_by == Some(GroupAxis::Team) => {
                let axis = project_onto_canvas(owners, &scope.path);
                (Some(axis), declared.map(<[String]>::to_vec))
            }
            _ => (None, declared.map(<[String]>::to_vec)),
        };
        Self {
            band_order,
            group_index: axis.filter(|axis| !axis.is_empty()),
        }
    }
}

/// The group each card is drawn in.
#[derive(Default)]
pub struct CanvasGroups {
    /// The expanded group of a card that a collapsed one was placed in.
    survivors: GroupIndex,
    placed: GroupIndex,
    stubs: GroupIndex,
}

impl CanvasGroups {
    pub fn of(&self, id: &str) -> Option<&str> {
        let own = self.survivors.get(id).or_else(|| self.placed.get(id));
        own.or_else(|| self.stubs.get(id)).map(String::as_str)
    }
}

/// A canvas with its collapsed groups folded and the others in bands.
pub struct GroupedCanvas<'a> {
    pub canvas: Folded<'a>,
    pub groups: CanvasGroups,
    /// `None` where no group has a card.
    pub layers: Option<GroupedLayers>,
}

impl<'a> GroupedCanvas<'a> {
    pub fn ungrouped(canvas: Folded<'a>) -> Self {
        Self {
            canvas,
            groups: CanvasGroups::default(),
            layers: None,
        }
    }
}

pub struct GroupingInput<'s> {
    pub group_index: GroupIndex,
    pub band_order: Option<&'s [String]>,
    pub membership: Option<&'s Membership>,
    pub collapsed: &'s [String],
    pub diff_states: Option<&'s DiffStates>,
    pub stub_scope: Option<&'s str>,
}

pub fn collapse_and_assign_group_layers<'a>(
    nodes: Vec<Card<'a>>,
    edges: Vec<CardEdge<'a>>,
    input: GroupingInput,
) -> GroupedCanvas<'a> {
    let GroupingInput {
        group_index,
        collapsed,
        ..
    } = input;
    // A boundary without a band here has no frame to collapse, so it does not
    // keep a card from being folded.
    let banded: HashSet<&String> = group_index.values().collect();
    let on_canvas = |(id, groups): &(String, Vec<String>)| {
        let groups = groups.iter().filter(|&group| banded.contains(group));
        (id.clone(), groups.cloned().collect())
    };
    let membership: Option<Membership> = input
        .membership
        .map(|membership| membership.entries().iter().map(on_canvas).collect());
    let (canvas, stubs) = collapse_groups(
        nodes,
        edges,
        &group_index,
        collapsed,
        input.diff_states,
        input.stub_scope,
        membership.as_ref(),
    );
    let groups_of = |id: &str| {
        membership
            .as_ref()
            .and_then(|membership| membership.get(id))
    };
    let mut survivors = GroupIndex::default();
    for node in &canvas.nodes {
        let is_placed_in_collapsed = group_index
            .get(&node.id)
            .is_some_and(|group| collapsed.contains(group));
        let mut own = groups_of(&node.id).into_iter().flatten();
        if is_placed_in_collapsed
            && let Some(expanded) = own.find(|&group| !collapsed.contains(group))
        {
            survivors.set(node.id.clone(), expanded.clone());
        }
    }
    let declared = match (input.membership, input.band_order) {
        (Some(_), Some(order)) => order.to_vec(),
        (_, order) => group_order_for(&group_index, order),
    };
    let groups = CanvasGroups {
        survivors,
        placed: group_index,
        stubs,
    };
    let grouped_node = |node: &'_ Card| -> (Option<String>, Vec<String>) {
        let group = groups.of(&node.id).map(String::from);
        let memberships = match (&group, groups_of(&node.id)) {
            (Some(group), Some(own)) => {
                let others = own.iter().filter(|&other| other != group);
                [group].into_iter().chain(others).cloned().collect()
            }
            _ => Vec::new(),
        };
        (group, memberships)
    };
    let placed: Vec<(Option<String>, Vec<String>)> =
        canvas.nodes.iter().map(grouped_node).collect();
    let grouped: Vec<GroupedNode> = canvas
        .nodes
        .iter()
        .zip(&placed)
        .map(|(node, (group, memberships))| GroupedNode {
            id: &node.id,
            group_id: group.as_deref(),
            ungrouped_rank: system_tier(node),
            memberships: memberships.iter().map(String::as_str).collect(),
        })
        .collect();
    let layers = assign_grouped_layers(&grouped, &canvas.edges, &declared);
    GroupedCanvas {
        canvas,
        groups,
        layers,
    }
}

/// The layout hints of the cards of a canvas, which are `nodes`. An entry by path
/// is the card's own, and an empty one says that it has none of those by id.
pub fn canvas_layout_hints<'a>(
    styles: &'a ResolvedStyles,
    nodes: impl IntoIterator<Item = &'a KrsNode>,
    scope: &CanvasScope,
) -> HashMap<&'a str, LayoutHints> {
    let by_id = styles.layout_hints.iter().flat_map(|hints| hints.entries());
    let mut hints: HashMap<&str, LayoutHints> =
        by_id.map(|(id, hints)| (id.as_str(), *hints)).collect();
    let by_path = styles.layout_hints_by_path.as_ref();
    let Some(by_path) = by_path.filter(|by_path| !by_path.is_empty()) else {
        return hints;
    };
    for node in nodes {
        match by_path.get(&scope.path_id_of(&node.id)) {
            Some(own) if *own == LayoutHints::default() => {
                hints.remove(node.id.as_str());
            }
            Some(own) => {
                hints.insert(&node.id, *own);
            }
            None => {}
        }
    }
    hints
}

/// The columns the author asked for in the container at `path`.
pub fn container_grid_hint(styles: &ResolvedStyles, id: &str, path: &[&str]) -> Option<f64> {
    let by_path = styles.layout_hints_by_path.as_ref();
    let own = by_path.and_then(|hints| hints.get(&node_path_ref_id(path)));
    let hints = own.or_else(|| styles.layout_hints.as_ref()?.get(id));
    hints.and_then(|hints| hints.grid_columns)
}

/// The states with those of `folded` over them, where there are any.
pub fn overlay_states<'s>(
    states: Option<&'s DiffStates>,
    folded: &DiffStates,
) -> Option<Cow<'s, DiffStates>> {
    states.map(|states| super::collapse_stub::with_folded(states, folded))
}
