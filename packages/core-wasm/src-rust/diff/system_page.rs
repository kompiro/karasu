//! What a compared page of the system view is drawn with beside its slice: what is gone has
//! the groups, the facets and the style it had (`compileSystemDiff()` of `compile-diff.ts`).

use super::states::{DiffState, NodeDiff};
use super::view_diff::DiffedView;
use crate::parser::node_path::{node_path_ref_id, parse_node_path_ref_id};
use crate::render::resolved_styles::ResolvedStyles;
use crate::view::krs_file::{FileIndexes, Membership};
use crate::view::model::Model;

fn removed(diff: &NodeDiff) -> impl Iterator<Item = &String> {
    let entries = diff.entries().iter();
    let removed = entries.filter(|(_, meta)| meta.is(DiffState::Removed));
    removed.map(|(key, _)| key)
}

impl DiffedView {
    pub fn removed_cards(&self) -> impl Iterator<Item = &String> {
        removed(&self.nodes_by_path)
    }

    /// The ids of the systems and the ghosts that are gone.
    fn removed_others(&self) -> impl Iterator<Item = &String> {
        removed(&self.nodes).filter(|id| !self.card_ids.contains(*id))
    }

    /// The path of each node that is gone. That of a node without a card is one it would
    /// have on this canvas, or, where the later model has none, the first of its id.
    pub fn removed_paths(&self, model: &Model, before: &FileIndexes) -> Vec<String> {
        let others = self.removed_others().map(|id| {
            let on_canvas = self.path_in_canvas(model, id);
            on_canvas.unwrap_or_else(|| match before.node_path_index.get(id) {
                Some(path) => node_path_ref_id(path),
                None => node_path_ref_id(&[id]),
            })
        });
        self.removed_cards().cloned().chain(others).collect()
    }

    /// Gives each card that is gone the style it had, by its own path: another card may
    /// answer for its bare id.
    pub fn restore_styles(&self, styles: &mut ResolvedStyles, before: &ResolvedStyles) {
        for path in self.removed_cards() {
            let Some(style) = before.nodes_by_path.get(path) else {
                continue;
            };
            if styles.nodes_by_path.contains_key(path) {
                continue;
            }
            styles.nodes_by_path.set(path.clone(), style.clone());
            if let Some(painted) = before.painted_colors_by_path.get(path) {
                styles.painted_colors_by_path.set(path.clone(), *painted);
            }
            let hints = before.layout_hints_by_path.as_ref();
            if let Some(hints) = hints.and_then(|hints| hints.get(path))
                && let Some(own) = &mut styles.layout_hints_by_path
            {
                own.set(path.clone(), *hints);
            }
        }
    }

    /// Gives what is gone the facets it had. A bare id has those of all its nodes, so a card
    /// adds its own to them.
    pub fn restore_facets(&self, after: &mut FileIndexes, before: &FileIndexes) {
        for path in self.removed_cards() {
            let Some(former) = before.facet_index_by_path.get(path) else {
                continue;
            };
            if let Some(id) = parse_node_path_ref_id(path).pop() {
                merge_membership(&mut after.facet_index, &id, former);
            }
            if !after.facet_index_by_path.contains_key(path) {
                after.facet_index_by_path.set(path.clone(), former.clone());
            }
        }
        for id in self.removed_others() {
            if let Some(former) = before.facet_index.get(id)
                && !after.facet_index.contains_key(id)
            {
                after.facet_index.set(id.clone(), former.clone());
            }
        }
    }

    /// Gives what is gone, by the path of [`Self::removed_paths`], back to its boundaries,
    /// and each card to those declared in the node around it.
    pub fn restore_boundaries(
        &self,
        after: &mut FileIndexes,
        before: &FileIndexes,
        removed: &[String],
    ) {
        for path in removed {
            if let Some(former) = before.boundary_membership.get(path)
                && !after.boundary_membership.contains_key(path)
            {
                after.boundary_membership.set(path.clone(), former.clone());
            }
        }
        for (scope, membership) in before.scoped_boundary_membership.entries() {
            // A `boundary_scope_key`, which is written as JSON.
            let around: Vec<String> = serde_json::from_str(scope).unwrap_or_default();
            for (id, former) in membership.entries() {
                let path = node_path_ref_id(&[&around[..], std::slice::from_ref(id)].concat());
                let meta = self.nodes_by_path.get(&path);
                if !meta.is_some_and(|meta| meta.is(DiffState::Removed)) {
                    continue;
                }
                let own = after.scoped_boundary_membership.or_default(scope.clone());
                if !own.contains_key(id) {
                    own.set(id.clone(), former.clone());
                }
            }
        }
    }
}

/// `mergeMembership()`.
fn merge_membership(membership: &mut Membership, id: &str, groups: &[String]) {
    let own = membership.or_default(id.into());
    for group in groups {
        if !own.contains(group) {
            own.push(group.clone());
        }
    }
}
