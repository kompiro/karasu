//! The views of a model in one SVG, with a tab for each (`buildAllViewsSvg()` of
//! `drill-down-svg.ts`).

use super::anchor_owner::{ROOT, anchor_id};
use super::drill_down::{BundledLevel, back_button_css};
use crate::render::palette::Palette;
use crate::render::svg_number::coordinate;

const TAB_HEIGHT: f64 = 32.0;
const TAB_WIDTH: usize = 100;

/// The pages of all views. A view without any has a tab that leads nowhere.
#[derive(Default)]
pub struct ViewLevels {
    pub system: Vec<BundledLevel>,
    /// In the pane of the system view. They have no tab, and the canvas is not made larger
    /// for them.
    pub entities: Vec<BundledLevel>,
    pub deploy: Vec<BundledLevel>,
    pub org: Vec<BundledLevel>,
}

fn pane(view: &str, levels: &[&[BundledLevel]]) -> String {
    let elements: String = levels
        .iter()
        .copied()
        .flatten()
        .map(|own| &*own.element)
        .collect();
    if elements.is_empty() {
        return elements;
    }
    format!(
        r#"<g class="krs-pane krs-pane--{view}" transform="translate(0, {TAB_HEIGHT})">{elements}</g>"#
    )
}

fn tab(at: usize, view: &str, label: &str, is_enabled: bool) -> String {
    let (x, middle) = (at * TAB_WIDTH, at * TAB_WIDTH + TAB_WIDTH / 2);
    let baseline = TAB_HEIGHT / 2.0 + 5.0;
    let disabled = if is_enabled { "" } else { " krs-tab--disabled" };
    let tab = format!(
        r#"<g class="krs-tab krs-tab--{view}{disabled}"><rect x="{x}" y="0" width="{TAB_WIDTH}" height="{TAB_HEIGHT}"/><text x="{middle}" y="{baseline}" text-anchor="middle">{label}</text></g>"#
    );
    match is_enabled {
        true => format!(r##"<a href="#{}">{tab}</a>"##, anchor_id(view, ROOT)),
        false => tab,
    }
}

/// `None` where no view has a page.
pub fn all_views_svg(views: &ViewLevels, palette: &Palette) -> Option<String> {
    let tabs = [
        ("system", "System", &views.system),
        ("deploy", "Deploy", &views.deploy),
        ("org", "Org", &views.org),
    ];
    let levels = || tabs.iter().flat_map(|(_, _, levels)| *levels);
    levels().next()?;
    let width = coordinate(levels().map(|level| level.width).fold(0.0, f64::max));
    let height = levels().map(|level| level.height).fold(0.0, f64::max);
    let height = coordinate(TAB_HEIGHT + height);
    let bar = tabs.iter().enumerate();
    let bar = bar.map(|(at, (view, label, levels))| tab(at, view, label, !levels.is_empty()));
    let bar: String = bar.collect();
    let panes = [
        pane("system", &[&views.system, &views.entities]),
        pane("deploy", &[&views.deploy]),
        pane("org", &[&views.org]),
    ];
    let (css, panes) = (css(palette), panes.concat());
    Some(format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}"><style>{css}</style><g class="krs-tab-bar">{bar}</g>{panes}</svg>"#
    ))
}

/// `buildAllViewsCss()`.
fn css(palette: &Palette) -> String {
    let Palette {
        surface_bg,
        canvas_bg,
        border,
        muted_border,
        text_primary,
        text_subtle,
        ..
    } = palette;
    format!(
        r#".krs-pane {{ display: none; }}
  .krs-view {{ display: none; }}
  svg:not(:has(.krs-view:target)) .krs-root-level {{ display: block; }}
  .krs-view:target {{ display: block; }}
  .krs-pane--system {{ display: block; }}
  :has([id^="krs-deploy-"]:target) .krs-pane--system {{ display: none; }}
  :has([id^="krs-deploy-"]:target) .krs-pane--deploy {{ display: block; }}
  :has([id^="krs-org-"]:target) .krs-pane--system {{ display: none; }}
  :has([id^="krs-org-"]:target) .krs-pane--org {{ display: block; }}
  :has([id^="krs-system-"]:target) .krs-pane--system {{ display: block; }}
  .krs-tab-bar rect {{ fill: {surface_bg}; stroke: {border}; stroke-width: 1; }}
  .krs-tab-bar text {{ fill: {text_subtle}; font-family: sans-serif; font-size: 12px; }}
  .krs-tab--disabled rect {{ fill: {canvas_bg}; }}
  .krs-tab--disabled text {{ fill: {muted_border}; }}
  .krs-tab:not(.krs-tab--disabled) {{ cursor: pointer; }}
  .krs-tab:not(.krs-tab--disabled) rect {{ fill: {surface_bg}; }}
  .krs-tab:not(.krs-tab--disabled) text {{ fill: {text_primary}; }}
  :has([id^="krs-system-"]:target) .krs-tab--system rect,
  .krs-pane--system:not([style*="display: none"]) ~ * .krs-tab--system rect {{ fill: {border}; }}
  :has([id^="krs-deploy-"]:target) .krs-tab--deploy rect {{ fill: {border}; }}
  :has([id^="krs-org-"]:target) .krs-tab--org rect {{ fill: {border}; }}
{}"#,
        back_button_css(palette)
    )
}
