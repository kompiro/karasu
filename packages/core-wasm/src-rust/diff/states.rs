//! How a node or an edge differs between two revisions, and which edge is which in them.

use std::collections::{HashMap, HashSet};

use serde::Serialize;
use serde_json::value::RawValue;

use crate::ordered_map::OrderedMap;
use crate::render::layout_options::{ListChange, NodeChanges, NodeDiffMeta, TextChange};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DiffState {
    Unchanged,
    Added,
    Removed,
    Changed,
}

impl DiffState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Unchanged => "unchanged",
            Self::Added => "added",
            Self::Removed => "removed",
            Self::Changed => "changed",
        }
    }
}

impl From<DiffState> for NodeDiffMeta {
    fn from(state: DiffState) -> Self {
        Self::with_changes(state, None)
    }
}

impl NodeDiffMeta {
    pub fn with_changes(state: DiffState, changes: Option<NodeChanges>) -> Self {
        Self {
            state: Some(state.as_str().into()),
            changes,
        }
    }

    pub fn is(&self, state: DiffState) -> bool {
        self.state.as_deref() == Some(state.as_str())
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct EdgeDiffMeta {
    pub state: DiffState,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changes: Option<EdgeChanges>,
}

/// Of an edge that is there twice, while the edges of domains behind it are others.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeChanges {
    pub domain_edges: DetailChange,
}

#[derive(Clone, Debug, Serialize)]
pub struct DetailChange {
    pub added: Vec<Box<RawValue>>,
    pub removed: Vec<Box<RawValue>>,
}

impl From<DiffState> for EdgeDiffMeta {
    fn from(state: DiffState) -> Self {
        Self {
            state,
            changes: None,
        }
    }
}

pub type NodeDiff = OrderedMap<String, NodeDiffMeta>;
pub type EdgeDiff = OrderedMap<String, EdgeDiffMeta>;

/// `toDiffStateMaps()`: the states alone, as the drawing reads them.
pub fn node_states(diff: &NodeDiff) -> OrderedMap<String, String> {
    let entries = diff.entries().iter();
    let states = entries.filter_map(|(id, meta)| Some((id.clone(), meta.state.clone()?)));
    states.collect()
}

/// The other half of `toDiffStateMaps()`.
pub fn edge_states(diff: &EdgeDiff) -> OrderedMap<String, String> {
    let entries = diff.entries().iter();
    let states = entries.map(|(key, meta)| (key.clone(), meta.state.as_str().into()));
    states.collect()
}

/// What an author changed of a text. An empty one is as good as none.
pub fn text_change(before: &Option<String>, after: &Option<String>) -> Option<TextChange> {
    let text = |own: &Option<String>| own.clone().unwrap_or_default();
    (text(before) != text(after)).then(|| TextChange {
        before: before.clone(),
        after: after.clone(),
    })
}

/// What came and went of a list, each once.
pub fn list_change(before: &[String], after: &[String]) -> Option<ListChange> {
    let missing_in = |other: &[String], own: &[String]| -> Vec<String> {
        let mut known: HashSet<&String> = other.iter().collect();
        let missing = own.iter().filter(|name| known.insert(name));
        missing.cloned().collect()
    };
    let change = ListChange {
        added: missing_in(before, after),
        removed: missing_in(after, before),
    };
    (!change.added.is_empty() || !change.removed.is_empty()).then_some(change)
}

/// `pairEdgesOneByOne()`: all edges, those of `after` first, each with its state. `keys_of`
/// answers the key of the edge itself and that of all between its ends. In `diff` a pair of
/// ends has the state its edges share, or is changed.
pub fn pair_edges<E: Copy>(
    before: &[E],
    after: &[E],
    keys_of: impl Fn(E) -> [String; 2],
    diff: &mut EdgeDiff,
) -> Vec<(E, DiffState)> {
    let mut unpaired: HashMap<String, usize> = HashMap::new();
    for &edge in before {
        let [own, _] = keys_of(edge);
        *unpaired.entry(own).or_default() += 1;
    }
    // Whether there was one left in `before` that is not paired yet.
    let mut take = |key: &str| match unpaired.get_mut(key) {
        Some(left) if *left > 0 => {
            *left -= 1;
            true
        }
        _ => false,
    };
    let mut union = Vec::with_capacity(before.len().max(after.len()));
    let mut of_edges: OrderedMap<String, DiffState> = OrderedMap::default();
    let mut of_ends: OrderedMap<String, DiffState> = OrderedMap::default();
    let mut record = |edge: E, [own, ends]: [String; 2], state: DiffState| {
        // Of two edges alike one may be gone while the other is there.
        if of_edges.get(&own) != Some(&DiffState::Unchanged) {
            of_edges.set(own, state);
        }
        let shared = match of_ends.get(&ends) {
            Some(&known) if known != state => DiffState::Changed,
            _ => state,
        };
        of_ends.set(ends, shared);
        union.push((edge, state));
    };
    for &edge in after {
        let keys = keys_of(edge);
        let state = match take(&keys[0]) {
            true => DiffState::Unchanged,
            false => DiffState::Added,
        };
        record(edge, keys, state);
    }
    for &edge in before {
        let keys = keys_of(edge);
        if take(&keys[0]) {
            record(edge, keys, DiffState::Removed);
        }
    }
    let states = of_edges.into_entries().into_iter();
    for (key, state) in states.chain(of_ends.into_entries()) {
        diff.set(key, state.into());
    }
    union
}

#[cfg(test)]
mod tests {
    use super::*;

    type Named = (&'static str, &'static str);

    fn paired(before: &[Named], after: &[Named]) -> (Vec<(Named, DiffState)>, EdgeDiff) {
        let mut diff = EdgeDiff::default();
        let keys = |(ends, label): Named| [format!("{ends}#{label}"), ends.into()];
        (pair_edges(before, after, keys, &mut diff), diff)
    }

    #[test]
    fn a_second_copy_that_is_gone_does_not_hide_the_first() {
        let (union, diff) = paired(&[("a", ""), ("a", "")], &[("a", "")]);
        let states: Vec<_> = union.iter().map(|&(_, state)| state).collect();
        assert_eq!(states, [DiffState::Unchanged, DiffState::Removed]);
        assert_eq!(diff.get("a#").unwrap().state, DiffState::Unchanged);
        assert_eq!(diff.get("a").unwrap().state, DiffState::Changed);
    }

    #[test]
    fn a_new_label_is_a_new_edge() {
        let (union, diff) = paired(&[("a", "x"), ("b", "")], &[("a", "y")]);
        assert_eq!(
            union,
            [
                (("a", "y"), DiffState::Added),
                (("a", "x"), DiffState::Removed),
                (("b", ""), DiffState::Removed)
            ]
        );
        assert_eq!(diff.get("a").unwrap().state, DiffState::Changed);
        assert_eq!(diff.get("b").unwrap().state, DiffState::Removed);
        let keys: Vec<_> = diff.entries().iter().map(|(key, _)| &**key).collect();
        assert_eq!(keys, ["a#y", "a#x", "b#", "a", "b"]);
    }

    #[test]
    fn an_empty_text_is_as_good_as_none() {
        let text = |text: &str| Some(String::from(text));
        assert_eq!(text_change(&None, &text("")), None);
        let change = text_change(&text("a"), &None).unwrap();
        assert_eq!((change.before, change.after), (text("a"), None));
    }

    #[test]
    fn a_list_changes_by_what_is_in_it() {
        let list = |names: &[&str]| -> Vec<String> { names.iter().map(|&n| n.into()).collect() };
        assert_eq!(
            list_change(&list(&["a", "b"]), &list(&["b", "a", "a"])),
            None
        );
        let change = list_change(&list(&["a"]), &list(&["b", "b"])).unwrap();
        assert_eq!((change.added, change.removed), (list(&["b"]), list(&["a"])));
    }
}
