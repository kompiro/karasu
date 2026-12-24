//! The names of teams and boundaries (`group-labels.ts`).

use super::layout_options::GroupLabels;
use crate::group_key::boundary_scope_key;
use crate::ordered_map::OrderedMap;

/// The labels of the groups on one canvas.
#[derive(Clone, Copy)]
pub struct CanvasGroupLabels<'a> {
    model: &'a OrderedMap<String, String>,
    scoped: Option<&'a OrderedMap<String, String>>,
}

impl<'a> CanvasGroupLabels<'a> {
    pub fn at(labels: &'a GroupLabels, scope: &[&str]) -> Self {
        Self {
            model: &labels.model,
            scoped: labels.scoped.get(&boundary_scope_key(scope)),
        }
    }

    pub fn get(&self, group_id: &str) -> Option<&'a str> {
        let scoped = self.scoped.and_then(|scoped| scoped.get(group_id));
        scoped
            .or_else(|| self.model.get(group_id))
            .map(String::as_str)
    }
}
