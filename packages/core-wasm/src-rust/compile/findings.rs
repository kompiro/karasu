//! What the steps after the parser report.

use std::collections::HashSet;

use serde::Serialize;
use serde_json::Value;

use crate::bundle::anchor_owner::SharedAnchor;
use crate::render::group_frames::DegradedMembership;
use crate::render::render_call::Diagnostic;
use crate::resolver::canonical_id::{AmbiguousEdgeBase, DuplicateEdgeId};

#[derive(Serialize)]
#[serde(untagged)]
pub enum Finding {
    Duplicate(DuplicateEdgeId),
    Ambiguous(AmbiguousEdgeBase),
    Drawing(Diagnostic),
    Anchor(SharedAnchor),
    /// Of the parser of the style sheets.
    Style(Value),
}

/// Those of all pages of a bundle.
#[derive(Default)]
pub struct Findings {
    pub list: Vec<Finding>,
    undrawn: HashSet<DegradedMembership>,
}

impl Findings {
    /// What a page does not show, once for all pages.
    pub fn add_undrawn(&mut self, found: Vec<Diagnostic>) {
        for diagnostic in found {
            if self.undrawn.insert(diagnostic.params.clone()) {
                self.list.push(Finding::Drawing(diagnostic));
            }
        }
    }
}
