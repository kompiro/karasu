//! Folds the cards of a team or a boundary into one (`group-collapse.ts`).

use super::collapse_stub::{Folded, Stubs, fold_edges, make_stub_node};
use super::group_labels::display_group_id;
use super::layout_options::{DiffStates, Membership};
use super::view_slice::{Card, CardEdge};
use crate::ordered_map::OrderedMap;

const GROUP_STUB_TAG: &str = "__group_stub__";

/// The group each card is placed in.
pub type GroupIndex = OrderedMap<String, String>;

/// The id of a stub. `scope` tells the stubs of several systems apart.
fn group_stub_id(group_id: &str, scope: Option<&str>) -> String {
    match scope {
        Some(scope) => format!("__group_collapsed_{scope}_{group_id}__"),
        None => format!("__group_collapsed_{group_id}__"),
    }
}

/// The canvas with the cards of the `collapsed` groups folded, and the group of
/// each stub. A card that is in an expanded group too is kept.
pub fn collapse_groups<'a>(
    nodes: Vec<Card<'a>>,
    edges: Vec<CardEdge<'a>>,
    group_index: &GroupIndex,
    collapsed: &[String],
    diff_states: Option<&DiffStates>,
    scope: Option<&str>,
    membership: Option<&Membership>,
) -> (Folded<'a>, GroupIndex) {
    let mut stub_groups = GroupIndex::default();
    if collapsed.is_empty() {
        let canvas = Folded {
            nodes,
            edges,
            ..Folded::default()
        };
        return (canvas, stub_groups);
    }
    let is_folded = |id: &str, group: &String| {
        let declared = membership.and_then(|membership| membership.get(id));
        let mut others = declared.into_iter().flatten();
        collapsed.contains(group) && others.all(|other| collapsed.contains(other))
    };
    let stubs: Stubs = group_index
        .entries()
        .iter()
        .filter(|(id, group)| is_folded(id, group))
        .map(|(id, group)| (id.clone(), group_stub_id(group, scope)))
        .collect();

    let (folded, mut kept): (Vec<Card>, Vec<Card>) = nodes
        .into_iter()
        .partition(|node| stubs.contains_key(&node.id));
    let mut counts: OrderedMap<&String, usize> = OrderedMap::default();
    for group in folded.iter().filter_map(|node| group_index.get(&node.id)) {
        *counts.or_default(group) += 1;
    }
    for (group, count) in counts.into_entries() {
        let id = group_stub_id(group, scope);
        stub_groups.set(id.clone(), group.clone());
        let label = format!("{} ({count})", display_group_id(group));
        kept.push(make_stub_node(id, label, "service", &[GROUP_STUB_TAG]));
    }
    let (edges, edge_diff_state) = fold_edges(edges, &stubs, diff_states);
    let canvas = Folded {
        nodes: kept,
        edges,
        stubs,
        edge_diff_state,
    };
    (canvas, stub_groups)
}

#[cfg(test)]
mod tests {
    use super::super::view_slice::samples::node;
    use super::*;

    #[test]
    fn a_card_of_an_expanded_group_too_is_kept() {
        let entry = |(id, groups): (&str, &[&str])| {
            (
                id.to_string(),
                groups.iter().map(|&group| group.into()).collect(),
            )
        };
        let membership: Membership = [("a", &["x"][..]), ("b", &["x", "y"])]
            .map(entry)
            .into_iter()
            .collect();
        let index = [("a", "x"), ("b", "x")].map(|(id, group)| (id.into(), group.into()));
        let (canvas, stub_groups) = collapse_groups(
            vec![node("service", "a"), node("service", "b")],
            Vec::new(),
            &index.into_iter().collect(),
            &["x".into()],
            None,
            None,
            Some(&membership),
        );
        let labels: Vec<&str> = canvas.nodes.iter().map(|node| node.name()).collect();
        assert_eq!(labels, ["b", "x (1)"]);
        assert_eq!(
            stub_groups.entries(),
            [("__group_collapsed_x__".into(), "x".into())]
        );
    }
}
