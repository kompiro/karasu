//! The facets of the cards that stand for folded ones (`foldFacetMembership` of
//! `facet-overlay.ts`).

use super::collapse_stub::Remap;
use super::layout_grouping::CanvasScope;
use super::layout_options::{FacetOverlay, Membership};
use super::view_slice::KrsNode;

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
