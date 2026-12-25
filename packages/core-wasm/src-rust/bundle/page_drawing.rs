//! The drawing of one page after the other, with what they have in common made once.

use std::collections::HashSet;

use crate::compile::findings::{Finding, Findings};
use crate::compile::settings::legend_scope;
use crate::ordered_map::OrderedMap;
use crate::render::icons::Icons;
use crate::render::layout_constants::DisplayMode;
use crate::render::layout_options::{LayoutOptions, RenderOptions};
use crate::render::org_card::DiffStates;
use crate::render::org_renderer::OrgPage;
use crate::render::render_call::draw_view;
use crate::render::resolved_styles::ResolvedStyles;
use crate::resolver::style_resolver::PageStyles;
use crate::view::drill_levels::SystemLevels;
use crate::view::model::LocAt;
use crate::view::org_model::OrgModel;
use crate::view::org_view_extract::extract_org_view;
use crate::view::view_slice::ViewSlice;

/// The anchors the cards of a page lead to. Without any the page is not one of those a
/// fragment opens.
pub type Links = Option<OrderedMap<String, String>>;

/// The pages of the system view and the entities of the domains.
pub struct LogicalPages<'a> {
    pub levels: SystemLevels,
    pub styles: PageStyles<'a, 'a>,
    pub options: RenderOptions,
    pub icons: &'a Icons,
    pub display_mode: DisplayMode,
    pub owner_team_keys: &'a OrderedMap<String, String>,
    /// The edges that were reported for sharing an id.
    pub reported: HashSet<Option<LocAt>>,
}

impl LogicalPages<'_> {
    pub fn system_page(
        &mut self,
        path: &[String],
        links: Links,
        findings: &mut Findings,
    ) -> String {
        let slice = self.levels.extractor.page(path, &[]);
        self.draw(&slice, links, findings)
    }

    pub fn draw(&mut self, slice: &ViewSlice, links: Links, findings: &mut Findings) -> String {
        let model = &mut self.levels.extractor.model;
        let (styles, ambiguous) = self.styles.of(model, slice, &mut self.reported);
        let ambiguous = ambiguous.into_iter().map(Finding::Ambiguous);
        findings.list.extend(ambiguous);
        self.options.legend.view_scope = legend_scope(model, slice);
        self.options.child_level_links = links;
        let options = LayoutOptions::new(
            model,
            styles,
            self.icons,
            self.display_mode,
            Some(self.owner_team_keys),
            &[],
            &self.options,
        );
        let drawn = draw_view(slice, &options);
        findings.add_undrawn(drawn.diagnostics);
        drawn.svg
    }
}

/// The pages of the organization view.
pub struct OrgPages<'a> {
    pub org: &'a OrgModel,
    pub styles: ResolvedStyles,
    pub options: RenderOptions,
    pub icons: &'a Icons,
    pub display_mode: DisplayMode,
}

impl OrgPages<'_> {
    pub fn draw(&mut self, path: &[String], links: Links) -> String {
        self.options.child_level_links = links;
        let page = OrgPage {
            org: self.org,
            slice: &extract_org_view(self.org, path),
            styles: (&self.styles).into(),
            icons: self.icons,
            display_mode: self.display_mode,
            options: &self.options,
            diff: &DiffStates::default(),
            team_diffs: &OrderedMap::default(),
        };
        page.render()
    }
}
