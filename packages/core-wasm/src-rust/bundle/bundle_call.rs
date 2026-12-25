//! The bundles as the host calls them (`drill-down-svg.ts`, `all-layers-svg.ts`). The check
//! of the model stays with the host.

use std::collections::HashSet;
use std::rc::Rc;

use serde::{Deserialize, Serialize};

use super::all_layers::{all_layers_svg, plan_bands};
use super::anchor_owner::{AnchorOwner, EveryNode, ROOT};
use super::drill_down::{BundledLevel, bundled_level, drill_down_svg, plan_drill_down};
use super::page_drawing::{LogicalPages, OrgPages};
use super::svg_parts::{PlaceholderSize, placeholder_svg};
use super::system_levels::SystemAnchors;
use super::tabs::{ViewLevels, all_views_svg};
use crate::compile::compile_call::units_of;
use crate::compile::findings::{Finding, Findings};
use crate::compile::settings::Settings;
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::parser::style::parse;
use crate::render::deploy_renderer::draw_deploy;
use crate::render::empty_state_labels::EmptyStateLabels;
use crate::render::icons::Icons;
use crate::render::layout_options::{LayoutOptions, RenderOptions};
use crate::render::palette::Palette;
use crate::render::resolved_styles::StyleWarning;
use crate::resolver::style_resolver::{Cascade, PageStyles, Styled, resolve_styles};
use crate::style::cascade::StyleSheet;
use crate::view::drill_levels::{OrgLevels, SystemLevels};
use crate::view::krs_file::{FileIndexes, KrsFile};
use crate::view::model::Model;
use crate::view::view_extract::ViewExtractor;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleCall {
    bundle: Bundle,
    file: KrsFile,
    /// The author's, as far as they are parsed.
    sheets: Vec<StyleSheet>,
    /// The source of one more, which comes after them.
    style_source: Option<String>,
    /// Those a host registered, beside the built-in ones.
    #[serde(default)]
    icons: Icons,
    #[serde(default)]
    settings: Settings,
    /// Of the domain whose entities are drawn.
    #[serde(default)]
    view_path: Vec<String>,
}

/// By the name of the function in the core.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Bundle {
    BuildDrillDownSvg,
    BuildDrillDownSvgOrg,
    BuildAllViewsSvg,
    BuildAllLayersSvg,
    BuildAllLayersSvgOrg,
    RenderEntityView,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleAnswer {
    svg: String,
    diagnostics: Vec<Finding>,
    /// Whether the domain has entities.
    #[serde(skip_serializing_if = "Option::is_none")]
    has_content: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    style_warnings: Option<Vec<StyleWarning>>,
}

impl BundleAnswer {
    fn new(svg: String, findings: Findings) -> Self {
        Self {
            svg,
            diagnostics: findings.list,
            ..Self::default()
        }
    }

    /// In place of a diagram. What is wrong with the sheets is not told then.
    fn placeholder(svg: String) -> Self {
        Self::new(svg, Findings::default())
    }
}

/// The sheet of the caller's source. Nothing tells the source from the other files, so no
/// place in it is given.
fn sheet_of(source: &str, findings: &mut Findings) -> StyleSheet {
    parse(source, None, |parsed| {
        let found = parsed.diagnostics.iter().filter_map(|diagnostic| {
            let mut found = serde_json::to_value(diagnostic).ok()?;
            found.as_object_mut()?.remove("loc");
            Some(Finding::Style(found))
        });
        findings.list.extend(found);
        StyleSheet::authored(parsed)
    })
}

impl BundleCall {
    pub fn run(self) -> BundleAnswer {
        let mut findings = Findings::default();
        let mut own = self.sheets;
        let source = self.style_source.filter(|source| !source.is_empty());
        own.extend(source.map(|source| sheet_of(&source, &mut findings)));
        let sheets = self.settings.sheets(own);
        let context = Context {
            cascade: Cascade::new(sheets.iter().map(|sheet| &**sheet)),
            sheets: &sheets,
            icons: self.icons,
            settings: self.settings,
        };
        match self.bundle {
            Bundle::BuildDrillDownSvg => context.drill_down(self.file, findings),
            Bundle::BuildDrillDownSvgOrg => context.org_drill_down(&self.file, findings),
            Bundle::BuildAllViewsSvg => context.all_views(self.file, findings),
            Bundle::BuildAllLayersSvg => context.all_layers(self.file, findings),
            Bundle::BuildAllLayersSvgOrg => context.org_all_layers(&self.file, findings),
            Bundle::RenderEntityView => context.entity_view(self.file, &self.view_path, findings),
        }
    }
}

struct Context<'s> {
    settings: Settings,
    sheets: &'s [Rc<StyleSheet>],
    cascade: Cascade<'s>,
    icons: Icons,
}

/// The core does not hand the texts of the host on to the pages of a bundle.
fn without_texts(options: RenderOptions) -> RenderOptions {
    RenderOptions {
        empty_labels: EmptyStateLabels::default(),
        ..options
    }
}

fn has_system_page(extractor: &mut ViewExtractor) -> bool {
    !extractor.page(&[], &[]).child_nodes.is_empty()
}

fn has_teams(file: &KrsFile) -> bool {
    let organizations = &file.org.organizations;
    organizations.iter().any(|own| !own.teams.is_empty())
}

impl Context<'_> {
    fn palette(&self) -> &'static Palette {
        self.settings.theme.palette()
    }

    fn no_diagram(&self, size: PlaceholderSize) -> String {
        let text = self.settings.empty_state_labels.system_no_diagram();
        placeholder_svg(text, size, self.palette())
    }

    fn no_organization(&self, size: PlaceholderSize) -> String {
        let text = self.settings.empty_state_labels.org_placeholder();
        placeholder_svg(text, size, self.palette())
    }

    /// Takes the model out of the file, with the options that are made of the whole of it.
    fn open(&self, file: &mut KrsFile) -> (ViewExtractor, RenderOptions) {
        let options = self.settings.logical_options(file, self.sheets);
        let model = std::mem::take(&mut file.model);
        let extractor = ViewExtractor::new(model, &file.lists);
        (extractor, without_texts(options))
    }

    fn logical_pages<'a>(
        &'a self,
        (extractor, options): (ViewExtractor, RenderOptions),
        indexes: &'a FileIndexes,
    ) -> LogicalPages<'a> {
        let ranking = &indexes.node_path_ranking;
        let (model, systems) = (&extractor.model, &extractor.systems);
        LogicalPages {
            styles: PageStyles::new(&self.cascade, model, systems, ranking),
            levels: SystemLevels::new(extractor),
            options,
            icons: &self.icons,
            display_mode: self.settings.display_mode,
            owner_team_keys: &indexes.owner_team_keys,
            reported: HashSet::new(),
        }
    }

    fn org_pages<'a>(
        &'a self,
        model: &Model,
        file: &'a KrsFile,
        options: RenderOptions,
    ) -> OrgPages<'a> {
        let styled = Styled {
            systems: &file.lists.systems,
            org: Some(&file.org),
            ..Styled::default()
        };
        let mut options = without_texts(options);
        options.legend.view_scope = Some("org".into());
        OrgPages {
            org: &file.org,
            styles: resolve_styles(&self.cascade, model, &styled),
            options,
            icons: &self.icons,
            display_mode: self.settings.display_mode,
        }
    }

    fn drill_down(&self, mut file: KrsFile, mut findings: Findings) -> BundleAnswer {
        let mut opened = self.open(&mut file);
        if !has_system_page(&mut opened.0) {
            return BundleAnswer::placeholder(self.no_diagram(PlaceholderSize::Fluid));
        }
        let mut pages = self.logical_pages(opened, &file.indexes);
        let mut anchors = SystemAnchors::new(&mut pages, &file.indexes.node_path_index);
        let mut levels = pages.system_levels(&mut anchors, &mut findings);
        levels.extend(pages.entity_levels(&mut anchors, &mut findings));
        BundleAnswer::new(drill_down_svg(&levels, self.palette()), findings)
    }

    fn all_layers(&self, mut file: KrsFile, mut findings: Findings) -> BundleAnswer {
        let mut opened = self.open(&mut file);
        if !has_system_page(&mut opened.0) {
            return BundleAnswer::placeholder(self.no_diagram(PlaceholderSize::Fixed));
        }
        let mut pages = self.logical_pages(opened, &file.indexes);
        let extractor = &pages.levels.extractor;
        let first = extractor.systems.first();
        let label = first.map_or(String::new(), |&at| extractor.model[at].name().into());
        let bands = plan_bands(&mut pages.levels, &label)
            .into_iter()
            .map(|band| {
                let svg = pages.system_page(&band.path, None, &mut findings);
                (band, svg)
            });
        let bands: Vec<_> = bands.collect();
        BundleAnswer::new(all_layers_svg(&bands, self.palette()), findings)
    }

    fn entity_view(
        &self,
        mut file: KrsFile,
        path: &[String],
        mut findings: Findings,
    ) -> BundleAnswer {
        let opened = self.open(&mut file);
        let mut pages = self.logical_pages(opened, &file.indexes);
        let slice = pages.levels.extractor.entity_page(path);
        let has_content = !slice.child_nodes.is_empty();
        let svg = match has_content {
            true => pages.draw(&slice, Some(OrderedMap::default()), &mut findings),
            false => self.no_diagram(PlaceholderSize::Fluid),
        };
        BundleAnswer {
            has_content: Some(has_content),
            ..BundleAnswer::new(svg, findings)
        }
    }

    fn org_drill_down(&self, file: &KrsFile, mut findings: Findings) -> BundleAnswer {
        if !has_teams(file) {
            return BundleAnswer::placeholder(self.no_organization(PlaceholderSize::Fluid));
        }
        let options = self.settings.options(file, self.sheets);
        let levels = self
            .org_pages(&file.model, file, options)
            .levels(&mut findings);
        BundleAnswer::new(drill_down_svg(&levels, self.palette()), findings)
    }

    fn org_all_layers(&self, file: &KrsFile, findings: Findings) -> BundleAnswer {
        if !has_teams(file) {
            return BundleAnswer::placeholder(self.no_organization(PlaceholderSize::Fixed));
        }
        let options = self.settings.options(file, self.sheets);
        let mut pages = self.org_pages(&file.model, file, options);
        let first = file.org.organizations.first();
        let label = first.map_or("", |own| own.label.as_ref().unwrap_or(&own.id));
        let bands = plan_bands(&mut OrgLevels(&file.org), label)
            .into_iter()
            .map(|band| {
                let svg = pages.draw(&band.path, None);
                (band, svg)
            });
        let bands: Vec<_> = bands.collect();
        BundleAnswer::new(all_layers_svg(&bands, self.palette()), findings)
    }

    fn all_views(&self, mut file: KrsFile, mut findings: Findings) -> BundleAnswer {
        let mut options = without_texts(self.settings.options(&file, self.sheets));
        let mut opened = self.open(&mut file);
        let has_system = has_system_page(&mut opened.0);
        let mut pages = self.logical_pages(opened, &file.indexes);
        let mut anchors = SystemAnchors::new(&mut pages, &file.indexes.node_path_index);
        let mut views = ViewLevels::default();
        if has_system {
            views.system = pages.system_levels(&mut anchors, &mut findings);
        }
        views.entities = pages.entity_levels(&mut anchors, &mut findings);
        // The styles of the system view warn of nothing.
        let mut warnings = Vec::new();
        let extractor = &pages.levels.extractor;
        if let Some((level, own)) = self.deploy_level(&file, extractor, &mut options) {
            views.deploy.push(level);
            warnings.push(own);
        }
        if has_teams(&file) {
            let mut pages = self.org_pages(&extractor.model, &file, options);
            views.org = pages.levels(&mut findings);
            warnings.push(pages.styles.warnings);
        }
        let svg = all_views_svg(&views, self.palette());
        let svg = svg.unwrap_or_else(|| self.no_diagram(PlaceholderSize::Fluid));
        BundleAnswer {
            style_warnings: Some(merge_passes(warnings)),
            ..BundleAnswer::new(svg, findings)
        }
    }

    /// `collectDeployLevel()`: the first deploy block, if it has any unit.
    fn deploy_level(
        &self,
        file: &KrsFile,
        extractor: &ViewExtractor,
        options: &mut RenderOptions,
    ) -> Option<(BundledLevel, Vec<StyleWarning>)> {
        let KrsFile { deploy, lists, .. } = file;
        let slice = extractor.deploy_page(deploy, None);
        if slice.containers.is_empty() && slice.unclassified_units.is_empty() {
            return None;
        }
        let styled = Styled {
            systems: &lists.systems,
            units: &units_of(deploy, &slice),
            ranking: Some(&file.indexes.node_path_ranking),
            ..Styled::default()
        };
        let styles = resolve_styles(&self.cascade, &extractor.model, &styled);
        options.legend.view_scope = Some("deploy".into());
        let options = LayoutOptions::new(
            &extractor.model,
            &styles,
            &self.icons,
            self.settings.display_mode,
            None,
            &[],
            options,
        );
        let svg = draw_deploy(deploy, &slice, &options);
        Some((
            bundled_level("deploy", ROOT, true, &svg, ""),
            styles.warnings,
        ))
    }
}

impl OrgPages<'_> {
    fn levels(&mut self, findings: &mut Findings) -> Vec<BundledLevel> {
        const ORG: &str = "org";
        let mut anchors = AnchorOwner::new(ORG);
        let mut levels = OrgLevels(self.org);
        let names = &mut EveryNode;
        let planned = plan_drill_down(&mut levels, &mut anchors, names, node_path_ref_id, findings);
        let levels = planned.into_iter().map(|mut level| {
            let links = Some(std::mem::take(&mut level.links));
            let svg = self.draw(&level.path, links);
            level.bundled(ORG, &svg)
        });
        levels.collect()
    }
}

/// `mergeStyleWarningPasses()`: each pass goes over the systems again, and two nodes with
/// one id warn twice in one. So a warning is there as often as in the pass that has it most
/// often.
fn merge_passes(passes: Vec<Vec<StyleWarning>>) -> Vec<StyleWarning> {
    let mut merged: OrderedMap<StyleWarning, usize> = OrderedMap::default();
    for pass in passes {
        let mut counts: OrderedMap<StyleWarning, usize> = OrderedMap::default();
        for warning in pass {
            let count = counts.get(&warning).map_or(0, |&count| count);
            counts.set(warning, count + 1);
        }
        for (warning, count) in counts.into_entries() {
            if merged.get(&warning).is_none_or(|&known| known < count) {
                merged.set(warning, count);
            }
        }
    }
    let merged = merged.into_entries().into_iter();
    merged
        .flat_map(|(warning, count)| std::iter::repeat_n(warning, count))
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn bundle(name: &str, model: Value, file: Value, style: &str) -> Value {
        let mut whole = json!({
            "model": {"edges": [], "storages": [], "boundaries": []},
            "lists": {"systems": [0], "services": [], "clients": [], "domains": [],
                      "databases": [], "queues": [], "storages": []}
        });
        for (into, from) in [("model", &model), ("", &file)] {
            let into = match into {
                "" => &mut whole,
                own => &mut whole[own],
            };
            for (name, value) in from.as_object().unwrap() {
                into[name] = value.clone();
            }
        }
        let call = json!({"bundle": name, "file": whole, "sheets": [], "styleSource": style});
        let call: BundleCall = serde_json::from_value(call).unwrap();
        serde_json::to_value(call.run()).unwrap()
    }

    fn svg(answer: &Value) -> &str {
        answer["svg"].as_str().unwrap()
    }

    /// The rest of each place after `mark`, up to the next `end`.
    fn all<'a>(svg: &'a str, mark: &str, end: char) -> Vec<&'a str> {
        let rests = svg.split(mark).skip(1);
        rests.map(|rest| rest.split(end).next().unwrap()).collect()
    }

    /// A shop with a domain of entities alone and one with a usecase, too.
    fn shop() -> Value {
        json!({"nodes": [
            {"kind": "system", "id": "Shop", "label": "The <shop>", "children": [1]},
            {"kind": "service", "id": "Api", "hasChildren": true, "children": [2, 4]},
            {"kind": "domain", "id": "Order", "hasChildren": true, "children": [3]},
            {"kind": "entity", "id": "Line"},
            {"kind": "domain", "id": "Cart", "hasChildren": true, "children": [5, 6]},
            {"kind": "entity", "id": "Item"},
            {"kind": "usecase", "id": "Buy"}
        ]})
    }

    #[test]
    fn the_entities_go_back_to_the_nearest_page_of_the_system_view() {
        let own = bundle("buildDrillDownSvg", shop(), json!({}), "");
        let pages = all(svg(&own), r#"<g id="krs-"#, '"');
        assert_eq!(
            pages,
            [
                "system-root",
                "system-Api",
                "system-Cart",
                "entity-Order",
                "entity-Cart"
            ]
        );
        let entities = svg(&own).split(r#"<g id="krs-entity-"#).skip(1);
        let back = entities.map(|page| all(page, r##"<a href="#"##, '"').pop().unwrap());
        let back: Vec<_> = back.collect();
        assert_eq!(back, ["krs-system-Api", "krs-system-Cart"]);
    }

    #[test]
    fn the_title_of_a_band_is_the_way_to_it() {
        let own = bundle("buildAllLayersSvg", shop(), json!({}), "");
        let titles = all(svg(&own), r#"letter-spacing="0.05em">"#, '<');
        assert_eq!(titles[..2], ["The &lt;shop&gt;", "The &lt;shop&gt; › Api"]);
        assert_eq!(titles.last(), Some(&"The &lt;shop&gt; › Api › Cart"));
    }

    #[test]
    fn the_styles_are_not_told_about_where_there_is_no_diagram() {
        let bad = "service { color: ; }";
        let own = bundle("buildDrillDownSvg", shop(), json!({}), bad);
        let found = own["diagnostics"].as_array().unwrap();
        assert!(!found.is_empty());
        assert!(found.iter().all(|own| own.get("loc").is_none()));
        let empty = json!({"nodes": [{"kind": "system", "id": "Shop"}]});
        let own = bundle("buildDrillDownSvg", empty.clone(), json!({}), bad);
        assert_eq!(own["diagnostics"], json!([]));
        // The page of all views is not one of those.
        let own = bundle("buildAllViewsSvg", empty, json!({}), bad);
        assert_eq!(own["diagnostics"].as_array(), Some(&found[..].to_vec()));
    }

    #[test]
    fn a_legend_has_the_colours_of_the_sheets_on_each_page_of_its_scope() {
        let of_service = json!({"kind": "selector", "selector": "service"});
        let entry = json!({"kind": "ref", "target": of_service, "label": "A service"});
        let unused = json!({"kind": "tag", "name": "none"});
        let unused = json!({"kind": "ref", "target": unused, "label": "Unused"});
        let legend = |scope, entries: [&Value; 2]| json!({"scope": scope, "entries": entries});
        let of_domain = legend("domain", [&unused, &entry]);
        let file = json!({"legends": [of_domain, legend("service", [&entry, &unused])]});
        let red = "service { background-color: #ff0001; }";
        let own = bundle("buildDrillDownSvg", shop(), file, red);
        let swatches = all(svg(&own), r#"<rect class="legend-swatch""#, '/');
        // One service, one domain with usecases and two with entities.
        assert_eq!(swatches.len(), 4);
        assert!(swatches.iter().all(|own| own.contains("#ff0001")));
        assert!(!svg(&own).contains("Unused"));
    }

    #[test]
    fn the_top_has_the_edges_to_a_top_level_path_whatever_its_block_is() {
        for kind in ["system", "service"] {
            let edge = json!({"from": "A", "to": "B", "target": ["B"], "label": "calls"});
            let model = json!({
                "nodes": [
                    {"kind": kind, "id": "S", "children": [1, 2], "edges": [0]},
                    {"kind": "service", "id": "A"},
                    {"kind": "service", "id": "B"}
                ],
                "edges": [edge]
            });
            let own = bundle("buildAllLayersSvg", model, json!({}), "");
            assert!(svg(&own).contains(">calls<"), "{kind}");
        }
    }

    #[test]
    fn a_frame_of_ghosts_has_the_title_of_the_first_found() {
        // `X` is found first and stands right of `Y`.
        let edge = |from: &str, to: &str| json!({"from": from, "to": to, "target": ["S", "P", to], "kind": "sync"});
        let model = json!({
            "nodes": [
                {"kind": "system", "id": "S", "children": [1, 5, 7]},
                {"kind": "service", "id": "A", "hasChildren": true, "children": [2, 3, 4]},
                {"kind": "domain", "id": "D1", "edges": [0, 1]},
                {"kind": "domain", "id": "D2"},
                {"kind": "domain", "id": "D3", "edges": [2]},
                {"kind": "service", "id": "P", "label": "First", "children": [6]},
                {"kind": "domain", "id": "X"},
                {"kind": "service", "id": "P", "label": "Second", "children": [8]},
                {"kind": "domain", "id": "Y"}
            ],
            "edges": [edge("D1", "X"), edge("D1", "Y"), edge("D3", "X")]
        });
        let own = bundle("buildDrillDownSvg", model, json!({}), "");
        let frame = svg(&own).split("ghost-band:below:P").nth(1).unwrap();
        assert!(all(frame, "<text", '/')[0].ends_with(">First<"));
    }

    #[test]
    fn a_warning_is_there_as_often_as_in_the_pass_with_most() {
        let pass = |ids: &str| -> Vec<StyleWarning> {
            let warnings = ids.chars().map(|id| StyleWarning {
                kind: "k",
                node_id: id.into(),
                view_type: "org",
            });
            warnings.collect()
        };
        let merged = merge_passes(vec![pass("aba"), pass("cbbab"), pass("")]);
        let ids: String = merged.into_iter().map(|own| own.node_id).collect();
        assert_eq!(ids, "aabbbc");
    }
}
