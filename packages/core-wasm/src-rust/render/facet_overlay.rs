//! The facets a viewer selected (`facet-overlay.ts`): which of them a card or an
//! edge has, and those of the cards that stand for folded ones.

use super::collapse_stub::Remap;
use super::geometry::Rect;
use super::layout_grouping::CanvasScope;
use super::layout_options::{FacetOverlay, Membership};
use super::svg_builder::Element;
use crate::view::model::KrsNode;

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
