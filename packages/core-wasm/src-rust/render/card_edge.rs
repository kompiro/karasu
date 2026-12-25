//! The edges as a canvas draws them (`card-edge.ts`).

use std::borrow::Cow;

use super::layout_options::DiffStates;
use super::layout_types::LayoutEdge;
use crate::view::edge_key::{edge_diff_key, edge_key};
use crate::view::model::{CardEdge, EdgeAt, KrsEdge, Model};

/// What names an edge across two revisions.
pub struct DiffIdentity<'a> {
    from: &'a str,
    /// The end the model names.
    to: &'a str,
    kind: Option<&'a str>,
    /// The author's label; empty where the text is no one's.
    label: &'a str,
}

impl DiffIdentity<'_> {
    /// The key of the edge itself, and that of all edges between its ends.
    pub fn keys(&self) -> [String; 2] {
        [
            edge_diff_key(self.from, self.to, self.kind, self.label),
            edge_key(self.from, self.to),
        ]
    }

    /// The edge's own state, or that of all edges between its ends.
    pub fn state_in<'s>(&self, states: &'s DiffStates) -> Option<&'s str> {
        let keys = self.keys();
        let state = keys.iter().find_map(|key| states.get(key));
        state.map(String::as_str)
    }
}

impl KrsEdge {
    pub fn diff_identity(&self) -> DiffIdentity<'_> {
        let is_authored = !self.synthetic_label && !self.is_implicit();
        DiffIdentity {
            from: &self.from,
            to: self.written_to.as_ref().unwrap_or(&self.to),
            kind: self.kind.as_deref(),
            label: self
                .label
                .as_deref()
                .filter(|_| is_authored)
                .unwrap_or_default(),
        }
    }

    /// The edge between the stubs its ends were folded into. What describes one
    /// of the edges a stub's edge stands for does not describe them all.
    pub fn folded(&self, from: &str, to: &str) -> Self {
        Self {
            from: from.into(),
            to: to.into(),
            label: None,
            description: None,
            links: None,
            written_to: None,
            ..self.clone()
        }
    }
}

impl LayoutEdge {
    pub fn diff_identity(&self) -> DiffIdentity<'_> {
        let is_authored = !self.detail.synthetic_label && !self.detail.implicit;
        let label = self.detail.label.as_deref();
        DiffIdentity {
            from: &self.from,
            to: self.written_to(),
            kind: self.kind.as_deref(),
            label: label.filter(|_| is_authored).unwrap_or_default(),
        }
    }
}

/// The edges between the cards of a canvas: its own, and those into the content
/// of a card, which end on that card. One into the source's own content is drawn
/// on the page of the source.
pub fn canvas_edges_of<'a>(
    model: &'a Model,
    own: &[EdgeAt],
    deeper: &[EdgeAt],
) -> Vec<CardEdge<'a>> {
    let own = own.iter().map(|&at| Cow::Borrowed(&model[at]));
    let deeper = deeper.iter().filter_map(|&at| {
        let edge = &model[at];
        let card = edge
            .target
            .as_ref()?
            .get(1)
            .filter(|card| **card != edge.from)?;
        Some(Cow::Owned(KrsEdge {
            to: card.clone(),
            written_to: Some(edge.to.clone()),
            ..edge.clone()
        }))
    });
    own.chain(deeper).collect()
}
