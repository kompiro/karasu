//! The layout as the host calls it: the arguments of `render()`
//! (`svg-renderer.ts`) as far as the layout reads them.

use serde::Deserialize;

use super::layout::layout;
use super::layout_constants::DisplayMode;
use super::layout_options::{LayoutOptions, RenderOptions};
use super::layout_result::LayoutAnswer;
use super::resolved_styles::ResolvedStyles;
use super::view_slice::{Model, ViewSlice};
use crate::ordered_map::OrderedMap;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderCall {
    model: Model,
    view_slice: ViewSlice,
    styles: ResolvedStyles,
    #[serde(default)]
    service_ids_with_deploy: Vec<String>,
    owner_index: Option<OrderedMap<String, String>>,
    #[serde(default)]
    display_mode: DisplayMode,
    #[serde(default)]
    options: RenderOptions,
}

impl RenderCall {
    pub fn run(self) -> LayoutAnswer {
        let options = LayoutOptions::new(
            &self.model,
            &self.styles,
            self.display_mode,
            self.owner_index.as_ref(),
            &self.service_ids_with_deploy,
            &self.options,
        );
        layout(&self.view_slice, &options).into()
    }
}
