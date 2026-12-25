//! A card that stands for several folded ones, and the edges that end on it
//! (`collapse-stub.ts`, and the edge part of `category-collapse.ts` and
//! `group-collapse.ts`).

use std::borrow::Cow;
use std::collections::HashMap;

use super::layout_options::DiffStates;
use crate::ordered_map::OrderedMap;
use crate::view::edge_key::edge_key;
use crate::view::model::{Card, CardEdge, KrsNode};

/// The stub each folded id is drawn as.
pub type Stubs = HashMap<String, String>;

/// Where the ends of the edges went when a canvas was folded, once for the
/// categories and then once for the groups.
#[derive(Default)]
pub struct Remap(pub Vec<Stubs>);

impl Remap {
    /// The card `id` is drawn on now.
    pub fn of<'s>(&'s self, id: &'s str) -> &'s str {
        self.0
            .iter()
            .fold(id, |id, stubs| stubs.get(id).map_or(id, String::as_str))
    }
}

/// A canvas after some of its cards were folded.
#[derive(Default)]
pub struct Folded<'a> {
    pub nodes: Vec<Card<'a>>,
    pub edges: Vec<CardEdge<'a>>,
    pub stubs: Stubs,
    /// The diff states of the edges on the stubs. Those of the canvas are by the
    /// ends the edges had before.
    pub edge_diff_state: DiffStates,
}

pub fn make_stub_node<'a>(id: String, label: String, kind: &str, tags: &[&str]) -> Card<'a> {
    Cow::Owned(KrsNode {
        id,
        kind: kind.into(),
        label: Some(label),
        tags: Some(tags.iter().map(|&tag| tag.into()).collect()),
        ..KrsNode::default()
    })
}

/// Moves the edges of folded cards onto their stubs. Of the edges between the
/// same two cards one is left, and those inside a stub go.
pub fn fold_edges<'a>(
    edges: Vec<CardEdge<'a>>,
    stubs: &Stubs,
    diff_states: Option<&DiffStates>,
) -> (Vec<CardEdge<'a>>, DiffStates) {
    let mut out: Vec<CardEdge> = Vec::with_capacity(edges.len());
    let mut stub_edges: HashMap<String, usize> = HashMap::new();
    let mut states: OrderedMap<String, &str> = OrderedMap::default();
    for edge in edges {
        let ends = [&edge.from, &edge.to];
        if ends.iter().all(|&end| !stubs.contains_key(end)) {
            // The edge keeps what the author wrote, and so do those beside it.
            out.push(edge);
            continue;
        }
        let [from, to] = ends.map(|end| stubs.get(end).unwrap_or(end));
        if from == to {
            continue;
        }
        if let Some(diff_states) = diff_states {
            let state = edge.diff_identity().state_in(diff_states);
            let state = state.unwrap_or("unchanged");
            let key = edge_key(from, to);
            match states.get_mut(&key) {
                Some(folded) if *folded == state => {}
                Some(folded) => *folded = "changed",
                None => states.set(key, state),
            }
        }
        // The key of the TypeScript, which is the same for `a b` -> `c` and
        // `a` -> `b c`.
        let kind = edge.kind.as_deref().unwrap_or("undefined");
        let key = format!("{from} {to} {kind}");
        match stub_edges.get(&key) {
            Some(&at) => {
                let facets = edge.facets.as_deref().unwrap_or_default();
                if !facets.is_empty() {
                    add_facets(&mut out[at].to_mut().facets, facets);
                }
            }
            None => {
                stub_edges.insert(key, out.len());
                out.push(Cow::Owned(edge.folded(from, to)));
            }
        }
    }
    let states = states.into_entries().into_iter();
    let is_drawn = |(_, state): &(String, &str)| *state != "unchanged";
    let states = states
        .filter(is_drawn)
        .map(|(key, state)| (key, state.into()));
    (out, states.collect())
}

/// An edge that stands for several is in the facets of each.
pub fn add_facets(own: &mut Option<Vec<String>>, more: &[String]) {
    for facet in more {
        let own = own.get_or_insert_default();
        if !own.contains(facet) {
            own.push(facet.clone());
        }
    }
}

/// The states with those of the stubs' edges over them.
pub fn with_folded<'a>(states: &'a DiffStates, folded: &DiffStates) -> Cow<'a, DiffStates> {
    if folded.is_empty() {
        return Cow::Borrowed(states);
    }
    let mut merged = states.clone();
    for (key, state) in folded.entries() {
        merged.set(key.clone(), state.clone());
    }
    Cow::Owned(merged)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::view::model::samples::edges;

    #[test]
    fn the_edges_of_folded_cards_meet_on_the_stub() {
        let mut edges = edges(&[("a", "x"), ("a", "y"), ("x", "y"), ("a", "b"), ("a", "b")]);
        edges[0].to_mut().label = Some("reads".into());
        edges[1].to_mut().facets = Some(vec!["pci".into()]);
        let stubs = Stubs::from(["x", "y"].map(|id| (id.into(), "stub".into())));
        let states = [("a->x", "added"), ("a->y", "added"), ("a->b", "removed")];
        let states = states.map(|(key, state)| (key.into(), state.into()));
        let (folded, states) = fold_edges(edges, &stubs, Some(&states.into_iter().collect()));
        let ends: Vec<(&str, &str)> = folded.iter().map(|e| (&*e.from, &*e.to)).collect();
        assert_eq!(ends, [("a", "stub"), ("a", "b"), ("a", "b")]);
        assert_eq!(folded[0].label, None);
        assert_eq!(folded[0].facets, Some(vec!["pci".into()]));
        assert_eq!(states.entries(), [("a->stub".into(), "added".into())]);
    }
}
