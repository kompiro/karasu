//! The facets a viewer selected (`facet-overlay.ts`): which of them a card or an
//! edge has, and those of the cards that stand for folded ones.

use std::collections::{HashMap, HashSet};

use super::collapse_stub::Remap;
use super::geometry::Rect;
use super::layout_grouping::CanvasScope;
use super::layout_options::{FacetEntry, FacetOverlay, Membership};
use super::layout_types::by_id;
use super::svg_builder::Element;
use crate::view::krs_file::KrsFile;
use crate::view::model::KrsNode;

/// One for each facet of the model, and again from the first one on.
const COLORS: [&str; 8] = [
    "#3B82F6", "#14B8A6", "#F59E0B", "#A855F7", "#EF4444", "#22C55E", "#EC4899", "#0EA5E9",
];

/// `knownFacetIds()`: the facets that are declared, as they are, and then by their name
/// those a node or an edge names only.
pub fn known_facet_ids(file: &KrsFile) -> Vec<&str> {
    let mut known: Vec<&str> = file.facets.iter().map(|facet| &*facet.id).collect();
    let mut seen: HashSet<&str> = known.iter().copied().collect();
    let model = &file.model;
    let nodes = model.walk(&file.lists.facet_roots(), |_| true);
    let edges = nodes.iter().flat_map(|&at| &model[at].edges);
    let of_edges = edges.flat_map(|&at| model[at].facets.iter().flatten());
    let of_nodes = file.indexes.facet_index.values().flatten();
    let named = of_nodes.chain(of_edges).map(String::as_str);
    let mut named: Vec<&str> = named.filter(|id| seen.insert(id)).collect();
    named.sort_by(|a, b| by_id(a, b));
    known.append(&mut named);
    known
}

/// `resolveFacetOverlay()`: `None` where nothing of the model is selected. The colour of a
/// facet is that of its place among all, so that it stays when the selection changes.
pub fn facet_overlay(file: &KrsFile, selected: &[String]) -> Option<FacetOverlay> {
    if selected.is_empty() {
        return None;
    }
    let known = known_facet_ids(file);
    let mut place_of = HashMap::new();
    for (place, &id) in known.iter().enumerate() {
        place_of.entry(id).or_insert(place);
    }
    let selected: HashSet<&str> = selected.iter().map(String::as_str).collect();
    let mut active = known;
    active.retain(|id| selected.contains(id));
    if active.is_empty() {
        return None;
    }
    // Of a facet declared twice the later one counts.
    let declared: HashMap<&str, _> = file.facets.iter().map(|own| (&*own.id, own)).collect();
    let entries = active.iter().map(|&id| {
        let label = declared.get(id).and_then(|own| own.label.as_deref());
        FacetEntry {
            id: id.into(),
            label: label.unwrap_or(id).into(),
            color: COLORS[place_of[id] % COLORS.len()].into(),
        }
    });
    let entries: Vec<FacetEntry> = entries.collect();
    let selected_of = |index: &Membership| -> Membership {
        let own = index.entries().iter().map(|(key, ids)| {
            let own = active.iter().filter(|&&id| ids.iter().any(|own| own == id));
            (key.clone(), own.map(|&id| id.into()).collect::<Vec<_>>())
        });
        own.filter(|(_, ids)| !ids.is_empty()).collect()
    };
    Some(FacetOverlay {
        membership: selected_of(&file.indexes.facet_index),
        membership_by_path: Some(selected_of(&file.indexes.facet_index_by_path)),
        color_of: entries
            .iter()
            .map(|entry| (entry.id.clone(), entry.color.clone()))
            .collect(),
        entries,
    })
}

/// The facets the cards folded into each stub were in, in the order of the
/// overlay. A card is looked up by its path: one elsewhere may have its id.
pub fn fold_facet_membership<'a>(
    nodes: impl IntoIterator<Item = &'a KrsNode>,
    remap: &Remap,
    overlay: &FacetOverlay,
    scope: &CanvasScope,
) -> Option<Membership> {
    let mut folded = Membership::default();
    for node in nodes {
        let stub = remap.of(&node.id);
        if stub == node.id {
            continue;
        }
        let own = match &overlay.membership_by_path {
            Some(by_path) => by_path.get(&scope.path_id_of(&node.id)),
            None => overlay.membership.get(&node.id),
        };
        if let Some(own) = own.filter(|own| !own.is_empty()) {
            folded.or_default(stub.into()).extend(own.iter().cloned());
        }
    }
    for facets in folded.values_mut() {
        let order = overlay.entries.iter().map(|entry| &entry.id);
        *facets = order.filter(|id| facets.contains(id)).cloned().collect();
    }
    (!folded.is_empty()).then_some(folded)
}

/// The opacity of what has none of the selected facets.
pub const FACET_DIM_OPACITY: f64 = 0.28;
const RING_WIDTH: f64 = 3.0;
const RING_GAP: f64 = 1.0;

/// The selected facets a card or an edge has, in the order of the overlay.
#[derive(Clone, Copy)]
pub struct Facets<'a> {
    pub ids: &'a [String],
    pub overlay: Option<&'a FacetOverlay>,
}

impl<'a> Facets<'a> {
    pub fn is_dimmed(&self) -> bool {
        self.overlay.is_some() && self.ids.is_empty()
    }

    /// The value of `data-facet-member`.
    pub fn members(&self) -> Option<String> {
        (!self.ids.is_empty()).then(|| self.ids.join(" "))
    }

    /// Each facet that has a colour, with that and its place.
    pub fn colored(&self) -> impl Iterator<Item = (usize, &'a str, &'a str)> {
        let overlay = self.overlay;
        let ids = self.ids.iter().enumerate();
        ids.filter_map(move |(at, id)| {
            let color = overlay?.color_of.get(id)?;
            (!color.is_empty()).then_some((at, id.as_str(), color.as_str()))
        })
    }

    /// The rings around a card, from the inside.
    pub fn render_rings(&self, card: &Rect) -> Vec<String> {
        let ring = |(at, id, color)| {
            let offset = RING_WIDTH / 2.0 + at as f64 * (RING_WIDTH + RING_GAP);
            Element::new("rect")
                .at("x", card.x - offset)
                .at("y", card.y - offset)
                .at("width", card.width + offset * 2.0)
                .at("height", card.height + offset * 2.0)
                .at("rx", 6.0 + offset)
                .attr("fill", "none")
                .attr("stroke", color)
                .attr("stroke-width", RING_WIDTH)
                .attr("data-facet-ring", id)
                .empty()
        };
        self.colored().map(ring).collect()
    }
}
