//! The styles of the three views of a model, for the comparison with TypeScript: the
//! program draws with them where they are resolved.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::canonical_id::AmbiguousEdgeBase;
use super::style_resolver::{Cascade, PageStyles, Styled, resolve_styles};
use crate::builtins::default_style::{BadgeLabels, builtin_style_sheet};
use crate::builtins::icon_theme::display_mode_sheet;
use crate::ordered_map::OrderedMap;
use crate::render::layout_constants::DisplayMode;
use crate::render::palette::Theme;
use crate::render::resolved_styles::{EdgeStyle, ResolvedStyles};
use crate::style::cascade::StyleSheet;
use crate::view::deploy_model::UnitAt;
use crate::view::krs_file::KrsFile;
use crate::view::view_extract::ViewExtractor;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StylesCall {
    file: KrsFile,
    /// The author's.
    sheets: Vec<StyleSheet>,
    #[serde(default)]
    theme: Theme,
    #[serde(default)]
    annotation_badge_labels: BadgeLabels,
    #[serde(default)]
    display_mode: DisplayMode,
    /// The units as the deploy view has them.
    units: Vec<UnitAt>,
    pages: Vec<Vec<String>>,
}

#[derive(Serialize)]
pub struct StylesAnswer {
    system: ResolvedStyles,
    deploy: ResolvedStyles,
    org: ResolvedStyles,
    /// Of the model.
    edges: OrderedMap<String, EdgeStyle>,
    pages: Vec<OrderedMap<String, EdgeStyle>>,
    diagnostics: Vec<AmbiguousEdgeBase>,
}

impl StylesCall {
    pub fn run(self) -> StylesAnswer {
        let KrsFile {
            model,
            lists,
            deploy,
            org,
            indexes,
            ..
        } = self.file;
        let builtin = builtin_style_sheet(self.theme, &self.annotation_badge_labels);
        let mode = display_mode_sheet(self.display_mode);
        let sheets = [&*builtin].into_iter().chain(&self.sheets);
        let cascade = Cascade::new(sheets.chain(mode.as_deref()));

        let ranking = &indexes.node_path_ranking;
        let units: Vec<_> = self.units.iter().map(|&at| &deploy[at]).collect();
        let mut extractor = ViewExtractor::new(model, &lists);
        let (model, systems) = (&extractor.model, &extractor.systems);
        let of_file = Styled {
            systems: &lists.systems,
            ..Styled::default()
        };
        let deploy = Styled {
            units: &units,
            extra_nodes: &[&lists.services[..], &lists.domains].concat(),
            ranking: Some(ranking),
            ..of_file
        };
        let org = Styled {
            org: Some(&org),
            ..of_file
        };
        let system = Styled {
            systems,
            units: &units,
            ranking: Some(ranking),
            ..Styled::default()
        };
        let [deploy, org, system] =
            [deploy, org, system].map(|styled| resolve_styles(&cascade, model, &styled));

        let mut styles = PageStyles::new(&cascade, model, systems, ranking);
        let edges = styles.of_model().edges.clone();
        let mut reported = HashSet::new();
        let mut diagnostics = Vec::new();
        let pages = self.pages.iter().map(|path| {
            let slice = extractor.page(path, &[]);
            let (page, mut new) = styles.of(&mut extractor.model, &slice, &mut reported);
            diagnostics.append(&mut new);
            page.edges.clone()
        });
        StylesAnswer {
            system,
            deploy,
            org,
            edges,
            pages: pages.collect(),
            diagnostics,
        }
    }
}
