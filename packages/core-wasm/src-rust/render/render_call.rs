//! `render()` as the host calls it (`svg-renderer.ts`).

use serde::{Deserialize, Serialize};

use super::group_frames::DegradedMembership;
use super::icons::Icons;
use super::layout::layout;
use super::layout_constants::DisplayMode;
use super::layout_options::{LayoutOptions, RenderOptions};
use super::layout_result::{Layout, LayoutAnswer};
use super::resolved_styles::ResolvedStyles;
use super::svg_renderer::Drawing;
use crate::ordered_map::OrderedMap;
use crate::view::model::Model;
use crate::view::view_slice::ViewSlice;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderCall {
    model: Model,
    view_slice: ViewSlice,
    styles: ResolvedStyles,
    /// Those a host registered, beside the built-in ones.
    #[serde(default)]
    icons: Icons,
    #[serde(default)]
    service_ids_with_deploy: Vec<String>,
    owner_index: Option<OrderedMap<String, String>>,
    #[serde(default)]
    display_mode: DisplayMode,
    #[serde(default)]
    options: RenderOptions,
    /// Whether the answer holds the placement, which most hosts have no use for.
    #[serde(default)]
    with_placement: bool,
}

#[derive(Serialize)]
pub struct RenderAnswer {
    #[serde(skip_serializing_if = "Option::is_none")]
    placement: Option<LayoutAnswer>,
    svg: String,
    diagnostics: Vec<Diagnostic>,
}

#[derive(Debug, PartialEq, Serialize)]
struct Diagnostic {
    severity: &'static str,
    code: &'static str,
    params: DegradedMembership,
}

/// What the drawing cannot show, each once: the memberships no frame reaches.
fn diagnostics_of(layout: &Layout) -> Vec<Diagnostic> {
    let mut diagnostics: Vec<Diagnostic> = Vec::new();
    for membership in &layout.result.degraded_memberships {
        let diagnostic = Diagnostic {
            severity: "info",
            code: "boundary-membership-not-drawn",
            params: membership.clone(),
        };
        if !diagnostics.contains(&diagnostic) {
            diagnostics.push(diagnostic);
        }
    }
    diagnostics
}

impl RenderCall {
    pub fn run(self) -> RenderAnswer {
        let options = LayoutOptions::new(
            &self.model,
            &self.styles,
            &self.icons,
            self.display_mode,
            self.owner_index.as_ref(),
            &self.service_ids_with_deploy,
            &self.options,
        );
        let layout = layout(&self.view_slice, &options);
        let canvas = &layout.result;
        let shown = self.view_slice.container_node.map(|at| &self.model[at]);
        let shown = shown.filter(|_| canvas.containers.is_empty());
        let drawing = Drawing {
            canvas,
            options: &options,
            palette: self.options.theme.palette(),
            title: shown.map(|node| node.label.as_ref().unwrap_or(&node.id).as_str()),
            is_expandable: self.view_slice.systems.len() <= 1,
            applies_shape_insets: layout.shape_insets_applied,
        };
        RenderAnswer {
            svg: drawing.render(),
            diagnostics: diagnostics_of(&layout),
            placement: self.with_placement.then(|| layout.into()),
        }
    }
}
