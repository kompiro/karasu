//! What a viewer set, and what is made of it and the model once for all pages.

use std::rc::Rc;

use serde::Deserialize;

use crate::builtins::default_style::{BadgeLabels, builtin_style_sheet};
use crate::builtins::icon_theme::display_mode_sheet;
use crate::render::empty_state_labels::EmptyStateLabels;
use crate::render::facet_overlay::facet_overlay;
use crate::render::group_labels::{declared_group_order, group_labels, team_labels};
use crate::render::layout_constants::DisplayMode;
use crate::render::layout_options::RenderOptions;
use crate::render::layout_types::GroupAxis;
use crate::render::legend_footer::{LegendOptions, LegendUsage};
use crate::render::palette::Theme;
use crate::style::cascade::StyleSheet;
use crate::view::krs_file::KrsFile;
use crate::view::model::Model;
use crate::view::view_slice::ViewSlice;

/// The settings `compile()` and the bundles have in common.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: Theme,
    pub display_mode: DisplayMode,
    annotation_badge_labels: BadgeLabels,
    pub empty_state_labels: EmptyStateLabels,
    pub group_by: Option<GroupAxis>,
    pub selected_facets: Vec<String>,
}

impl Settings {
    /// All sheets in the order of the cascade: the built-in one, those of the author and
    /// that of the display mode.
    pub fn sheets(&self, own: Vec<StyleSheet>) -> Vec<Rc<StyleSheet>> {
        let builtin = builtin_style_sheet(self.theme, &self.annotation_badge_labels);
        let own = own.into_iter().map(Rc::new);
        let sheets = std::iter::once(builtin).chain(own);
        sheets
            .chain(display_mode_sheet(self.display_mode))
            .collect()
    }

    /// For the pages of any view. A page sets `legend.view_scope`, and `child_level_links`
    /// where it has some.
    pub fn options(&self, file: &KrsFile, sheets: &[Rc<StyleSheet>]) -> RenderOptions {
        // Only a legend asks for the usage.
        let has_legend = !file.legends.is_empty();
        RenderOptions {
            theme: self.theme,
            empty_labels: self.empty_state_labels.clone(),
            legend: LegendOptions {
                legends: file.legends.clone(),
                view_scope: None,
                style_sheets: sheets.to_vec(),
                usage: has_legend.then(|| LegendUsage::of(&file.model, &file.lists)),
                ..LegendOptions::default()
            },
            ..RenderOptions::default()
        }
    }

    /// For the pages of the system and the entity view.
    pub fn logical_options(&self, file: &KrsFile, sheets: &[Rc<StyleSheet>]) -> RenderOptions {
        let indexes = &file.indexes;
        let by_boundary = self.group_by == Some(GroupAxis::Boundary);
        let order = self.group_by.map(|axis| declared_group_order(file, axis));
        RenderOptions {
            group_by: self.group_by,
            boundary_membership: by_boundary.then(|| indexes.boundary_membership.clone()),
            scoped_boundary_membership: by_boundary
                .then(|| indexes.scoped_boundary_membership.clone()),
            declared_group_order: Some(order.unwrap_or_default()),
            group_labels: self.group_by.map(|axis| group_labels(file, axis)),
            team_labels: Some(team_labels(&file.org)),
            facet_overlay: facet_overlay(file, &self.selected_facets),
            ..self.options(file, sheets)
        }
    }
}

/// `legendScopeForLogicalSlice()`.
pub fn legend_scope(model: &Model, slice: &ViewSlice) -> Option<String> {
    if !slice.systems.is_empty() {
        return Some("system".into());
    }
    let kind = &model[slice.container_node?].kind;
    matches!(&**kind, "service" | "domain").then(|| kind.clone())
}
