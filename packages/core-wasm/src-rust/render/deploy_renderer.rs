//! `renderDeploy()` as the host calls it (`deploy-renderer.ts`).

use serde::Deserialize;

use super::deploy_layout::layout_deploy;
use super::deploy_view::DeployViewSlice;
use super::icons::Icons;
use super::layout_constants::DisplayMode;
use super::layout_options::{LayoutOptions, RenderOptions};
use super::resolved_styles::ResolvedStyles;
use super::svg_builder::Element;
use super::svg_renderer::Drawing;
use crate::view::deploy_model::DeployModel;
use crate::view::model::Model;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeployCall {
    /// With the units of the slice.
    deploy: DeployModel,
    slice: DeployViewSlice,
    styles: ResolvedStyles,
    /// Those a host registered, beside the built-in ones.
    #[serde(default)]
    icons: Icons,
    #[serde(default)]
    display_mode: DisplayMode,
    #[serde(default)]
    options: RenderOptions,
}

impl DeployCall {
    /// The SVG.
    pub fn run(self) -> String {
        let model = Model::default();
        let options = LayoutOptions::new(
            &model,
            &self.styles,
            &self.icons,
            self.display_mode,
            None,
            &[],
            &self.options,
        );
        draw_deploy(&self.deploy, &self.slice, &options)
    }
}

/// Draws a page of the deploy view.
pub fn draw_deploy(
    deploy: &DeployModel,
    slice: &DeployViewSlice,
    options: &LayoutOptions,
) -> String {
    let render = options.render;
    if slice.containers.is_empty() && slice.unclassified_units.is_empty() {
        return render_empty(render);
    }
    let drawing = Drawing {
        canvas: &layout_deploy(deploy, slice, &render.empty_labels),
        options,
        palette: render.theme.palette(),
        title: Some(&slice.deploy_label),
        is_expandable: false,
        // The units are measured as plain boxes, whatever their shape.
        applies_shape_insets: false,
    };
    drawing.render()
}

fn render_empty(options: &RenderOptions) -> String {
    let palette = options.theme.palette();
    let labels = &options.empty_labels;
    let background = Element::new("rect")
        .at("width", 200.0)
        .at("height", 100.0)
        .attr("fill", palette.canvas_bg);
    let line = |y, color, font_size, text| {
        Element::new("text")
            .at("x", 100.0)
            .at("y", y)
            .attr("text-anchor", "middle")
            .attr("fill", color)
            .attr("font-family", "sans-serif")
            .at("font-size", font_size)
            .text(text)
    };
    let title = line(46.0, palette.empty_state_text, 12.0, labels.deploy_title());
    let hint = line(64.0, palette.text_muted, 10.0, labels.deploy_hint());
    Element::new("svg")
        .attr("xmlns", "http://www.w3.org/2000/svg")
        .attr("viewBox", "0 0 200 100")
        .at("width", 200.0)
        .at("height", 100.0)
        .holding(&(background.empty() + &title + &hint))
}
