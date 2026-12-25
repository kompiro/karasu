//! The comparisons as the host calls them (`compile/compile-diff.ts`). Reading the files and
//! the check of the model stay with the host.

use std::rc::Rc;

use serde::{Deserialize, Serialize};

use super::deploy_view_diff::diff_deploy_slices;
use super::diff_style::inject_diff_style;
use super::org_view_diff::{DiffedOrgView, diff_org_views};
use super::states::{EdgeDiff, NodeDiff, edge_states, node_states};
use super::team_sides::{Groups, MergedGroups};
use super::view_diff::diff_system_slices;
use crate::bundle::anchor_owner::ROOT;
use crate::bundle::drill_down::{BundledLevel, bundled_level};
use crate::bundle::svg_parts::{PlaceholderSize, placeholder_with};
use crate::bundle::tabs::{ViewLevels, all_views_svg};
use crate::compile::compile_call::{PageCall, units_of};
use crate::compile::findings::Finding;
use crate::compile::settings::Settings;
use crate::parser::node_path::node_path_ref_id;
use crate::render::deploy_renderer::draw_deploy;
use crate::render::facet_overlay::facet_overlay;
use crate::render::icons::Icons;
use crate::render::layout_options::{LayoutOptions, RenderOptions};
use crate::render::layout_types::GroupAxis;
use crate::render::org_renderer::OrgPage;
use crate::render::render_call::draw_view;
use crate::render::resolved_styles::ResolvedStyles;
use crate::resolver::canonical_id::{assign_edge_canonical_ids, duplicate_edge_ids};
use crate::resolver::resource_entity::EntityResolver;
use crate::resolver::style_resolver::{Cascade, Styled, resolve_styles, view_spelled_edges};
use crate::style::cascade::StyleSheet;
use crate::view::deploy_view_extract::extract_deploy_view;
use crate::view::krs_file::KrsFile;
use crate::view::model::{Model, NodeAt};
use crate::view::org_model::{OrgModel, OrgNodeKind};
use crate::view::unassigned_system::with_unassigned_system;
use crate::view::view_extract::ViewExtractor;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffCall {
    before: KrsFile,
    after: KrsFile,
    /// The author's: those of the earlier side, then those of the later one.
    sheets: Vec<StyleSheet>,
    /// Those a host registered, beside the built-in ones.
    #[serde(default)]
    icons: Icons,
    #[serde(default)]
    settings: Settings,
    #[serde(default)]
    diagram_type: DiffedDiagram,
    #[serde(default)]
    page: PageCall,
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum DiffedDiagram {
    #[default]
    System,
    Deploy,
    Org,
    /// Each that either side has something for, in one SVG.
    All,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum DiffAnswer {
    View(Box<ViewAnswer>),
    All { svg: String, views: Box<Views> },
}

#[derive(Default, Serialize)]
pub struct Views {
    #[serde(skip_serializing_if = "Option::is_none")]
    system: Option<ViewAnswer>,
    #[serde(skip_serializing_if = "Option::is_none")]
    deploy: Option<ViewAnswer>,
    #[serde(skip_serializing_if = "Option::is_none")]
    org: Option<ViewAnswer>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewAnswer {
    svg: String,
    diagnostics: Vec<SidedFinding>,
    node_diff: NodeDiff,
    #[serde(skip_serializing_if = "Option::is_none")]
    node_diff_by_path: Option<NodeDiff>,
    edge_diff: EdgeDiff,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
enum Side {
    Before,
    After,
}

#[derive(Serialize)]
struct SidedFinding {
    /// Whose source range it has, if it has one.
    side: Side,
    #[serde(flatten)]
    finding: Finding,
}

impl Side {
    fn of(self, findings: impl IntoIterator<Item = Finding>) -> impl Iterator<Item = SidedFinding> {
        let findings = findings.into_iter();
        findings.map(move |finding| SidedFinding {
            side: self,
            finding,
        })
    }
}

/// The two files. The model of both is in `after`, and the lists of `before` name their
/// nodes there.
struct Sides {
    before: KrsFile,
    after: KrsFile,
    /// The systems of each, with the frame of the blocks that have none.
    systems_before: Vec<NodeAt>,
    systems_after: Vec<NodeAt>,
}

impl Sides {
    fn new(mut before: KrsFile, mut after: KrsFile) -> Self {
        after.take_model_of(&mut before);
        let systems_before = with_unassigned_system(&mut after.model, &before.lists);
        let systems_after = with_unassigned_system(&mut after.model, &after.lists);
        Self {
            before,
            after,
            systems_before,
            systems_after,
        }
    }

    fn any(&self, has: impl Fn(&KrsFile) -> bool) -> bool {
        has(&self.before) || has(&self.after)
    }
}

impl DiffCall {
    pub fn run(self) -> DiffAnswer {
        let mut settings = self.settings;
        let mut page = self.page;
        if matches!(self.diagram_type, DiffedDiagram::All) {
            // It is not asked for them.
            settings.group_by = None;
            settings.selected_facets.clear();
            page = PageCall::default();
        }
        let sheets: Vec<Rc<StyleSheet>> = settings.sheets(self.sheets);
        let context = Context {
            cascade: Cascade::new(sheets.iter().map(|sheet| &**sheet)).without_cycles(),
            icons: self.icons,
            settings,
        };
        let axis = context.settings.group_by;
        let groups = [&self.before, &self.after].map(|file| Groups::of(file, axis));
        let mut sides = Sides::new(self.before, self.after);
        let view = match self.diagram_type {
            DiffedDiagram::System => context.system(sides, groups, page),
            DiffedDiagram::Deploy => context.deploy(&mut sides, &page),
            DiffedDiagram::Org => context.org(&mut sides, &page),
            DiffedDiagram::All => return context.all(sides, groups),
        };
        DiffAnswer::View(Box::new(view))
    }
}

struct Context<'s> {
    settings: Settings,
    cascade: Cascade<'s>,
    icons: Icons,
}

impl Context<'_> {
    /// A comparison draws no legend.
    fn options(&self) -> RenderOptions {
        RenderOptions {
            theme: self.settings.theme,
            empty_labels: self.settings.empty_state_labels.clone(),
            ..RenderOptions::default()
        }
    }

    /// `compileSystemDiff()`.
    fn system(&self, sides: Sides, groups: [Groups; 2], mut page: PageCall) -> ViewAnswer {
        let Sides {
            before,
            mut after,
            systems_before,
            systems_after,
        } = sides;
        let model = std::mem::take(&mut after.model);
        let [duplicates_before, duplicates_after] = [&before, &after].map(|file| {
            let found = duplicate_edge_ids(&model, &file.lists.systems);
            found.into_iter().map(Finding::Duplicate)
        });

        // The first system is the one a service is opened in, so it is the same on both sides.
        let first = systems_after.first().map(|&at| &*model[at].id);
        let ordered = with_first(&model, &systems_before, first);
        let mut extractor = ViewExtractor::of_systems(model, &before.lists, ordered);
        let slice_before = extractor.page(&page.view_path, &page.expanded_containers);
        let mut extractor =
            ViewExtractor::of_systems(extractor.model, &after.lists, systems_after.clone());
        let slice_after = extractor.page(&page.view_path, &page.expanded_containers);
        let mut model = extractor.model;
        let [ambiguous_before, ambiguous_after] = [&slice_before, &slice_after].map(|slice| {
            let found = assign_edge_canonical_ids(&mut model, &slice.child_edges);
            found.into_iter().map(Finding::Ambiguous)
        });
        let rankings = [&before, &after].map(|file| &file.indexes.node_path_ranking);
        let diffed = diff_system_slices(&mut model, slice_before, slice_after, rankings);

        let styled = Styled {
            systems: &systems_after,
            extra_edges: &view_spelled_edges(&diffed.slice),
            ranking: Some(&after.indexes.node_path_ranking),
            ..Styled::default()
        };
        let mut styles = resolve_styles(&self.cascade, &model, &styled);
        if diffed.removed_cards().next().is_some() {
            let styled = Styled {
                systems: &systems_before,
                ..Styled::default()
            };
            let before = resolve_styles(&self.cascade, &model, &styled);
            diffed.restore_styles(&mut styles, &before);
        }
        after.model = model;

        let axis = self.settings.group_by;
        let removed = diffed.removed_paths(&after.model, &before.indexes);
        let [groups_before, groups_after] = groups;
        let groups = MergedGroups::new(groups_before, groups_after, axis);
        let mut owners = std::mem::take(&mut after.indexes.owner_team_keys);
        groups.restore_owners(&mut owners, &before.indexes.owner_team_keys, &removed);
        let mut options = RenderOptions {
            node_diff_state: Some(node_states(&diffed.nodes)),
            edge_diff_state: Some(edge_states(&diffed.edges)),
            node_diff_meta: Some(diffed.nodes.clone()),
            group_by: axis,
            declared_group_order: Some(groups.order),
            group_labels: groups.labels,
            team_labels: Some(groups.team_labels),
            ..self.options()
        };
        if !self.settings.selected_facets.is_empty() {
            diffed.restore_facets(&mut after.indexes, &before.indexes);
            options.facet_overlay = facet_overlay(&after, &self.settings.selected_facets);
        }
        if axis == Some(GroupAxis::Boundary) {
            diffed.restore_boundaries(&mut after.indexes, &before.indexes, &removed);
            let indexes = &mut after.indexes;
            options.boundary_membership = Some(std::mem::take(&mut indexes.boundary_membership));
            options.scoped_boundary_membership =
                Some(std::mem::take(&mut indexes.scoped_boundary_membership));
        }
        page.choose(&mut options);
        options.node_diff_meta_by_path = Some(diffed.nodes_by_path);

        let layout_options = LayoutOptions::new(
            &after.model,
            &styles,
            &self.icons,
            self.settings.display_mode,
            Some(&owners),
            &[],
            &options,
        );
        let drawn = draw_view(&diffed.slice, &layout_options);
        let undrawn = drawn.diagnostics.into_iter().map(Finding::Drawing);
        let diagnostics = Side::Before
            .of(duplicates_before)
            .chain(Side::After.of(duplicates_after))
            .chain(Side::Before.of(ambiguous_before))
            .chain(Side::After.of(ambiguous_after))
            .chain(Side::After.of(undrawn));
        ViewAnswer {
            svg: inject_diff_style(drawn.svg),
            diagnostics: diagnostics.collect(),
            node_diff: diffed.nodes,
            node_diff_by_path: options.node_diff_meta_by_path,
            edge_diff: diffed.edges,
        }
    }

    /// `compileDeployDiff()`. The units of the files are behind one another then.
    fn deploy(&self, sides: &mut Sides, page: &PageCall) -> ViewAnswer {
        let selected = page.selected_deploy_id.as_deref();
        let Sides { before, after, .. } = sides;
        let slice_of = |model: &Model, systems: &[NodeAt], deploy| {
            let entities = EntityResolver::new(model, systems);
            extract_deploy_view(model, systems, &entities, deploy, selected)
        };
        let earlier = slice_of(&after.model, &sides.systems_before, &before.deploy);
        let later = slice_of(&after.model, &sides.systems_after, &after.deploy);
        let count = after.deploy.units.len();
        after.deploy.units.append(&mut before.deploy.units);
        let after = &*after;
        let diffed = diff_deploy_slices(&after.deploy, earlier.behind(count), later);

        let lists = &after.lists;
        let styled = Styled {
            systems: &lists.systems,
            extra_nodes: &[&lists.services[..], &lists.domains].concat(),
            units: &units_of(&after.deploy, &diffed.slice),
            ranking: Some(&after.indexes.node_path_ranking),
            ..Styled::default()
        };
        let styles = resolve_styles(&self.cascade, &after.model, &styled);
        let options = RenderOptions {
            node_diff_state: Some(node_states(&diffed.nodes)),
            edge_diff_state: Some(edge_states(&diffed.edges)),
            container_diff_state: Some(diffed.containers),
            node_controls: page.node_controls,
            ..self.options()
        };
        let layout_options = LayoutOptions::new(
            &after.model,
            &styles,
            &self.icons,
            self.settings.display_mode,
            None,
            &[],
            &options,
        );
        ViewAnswer {
            svg: inject_diff_style(draw_deploy(&after.deploy, &diffed.slice, &layout_options)),
            diagnostics: Vec::new(),
            node_diff: diffed.nodes,
            node_diff_by_path: None,
            edge_diff: diffed.edges,
        }
    }

    /// `compileOrgDiff()`. Takes the organizations out of `before`.
    fn org(&self, sides: &mut Sides, page: &PageCall) -> ViewAnswer {
        let Sides { before, after, .. } = sides;
        let before = std::mem::take(&mut before.org);
        // Only the paths of its teams and members are asked for.
        let styled = Styled {
            org: Some(&before),
            ..Styled::default()
        };
        let styles_before = resolve_styles(&self.cascade, &after.model, &styled);
        let styled = Styled {
            systems: &after.lists.systems,
            org: Some(&after.org),
            ..Styled::default()
        };
        let mut styles = resolve_styles(&self.cascade, &after.model, &styled);
        let diffed = diff_org_views(before, &mut after.org, &page.view_path);
        diffed.restore_styles(&after.org, &mut styles, &styles_before);
        let page = OrgPage {
            org: &after.org,
            slice: &diffed.slice,
            styles: (&styles).into(),
            icons: &self.icons,
            display_mode: self.settings.display_mode,
            options: &self.options(),
            diff: &diffed.diff.states(),
            team_diffs: &diffed.by_team,
        };
        ViewAnswer {
            svg: inject_diff_style(page.render()),
            diagnostics: Vec::new(),
            node_diff: diffed.diff.nodes,
            node_diff_by_path: None,
            edge_diff: diffed.diff.edges,
        }
    }

    /// `buildAllViewsSvgDiffProject()`.
    fn all(&self, mut sides: Sides, groups: [Groups; 2]) -> DiffAnswer {
        let has_system = sides.any(|KrsFile { lists, .. }| {
            !lists.systems.is_empty() || !lists.services.is_empty() || !lists.domains.is_empty()
        });
        let has_deploy = sides.any(|file| !file.deploy.blocks.is_empty());
        let has_org = sides.any(|file| {
            let mut organizations = file.org.organizations.iter();
            organizations.any(|own| !own.teams.is_empty())
        });
        let page = PageCall::default();
        // The system view comes last: it writes the ids of its edges into the model, and the
        // others are drawn of files that are read anew.
        let mut views = Views {
            deploy: has_deploy.then(|| self.deploy(&mut sides, &page)),
            org: has_org.then(|| self.org(&mut sides, &page)),
            system: None,
        };
        views.system = has_system.then(|| self.system(sides, groups, page));

        let level = |view: &str, drawn: &Option<ViewAnswer>| -> Vec<BundledLevel> {
            let drawn = drawn.iter();
            let levels = drawn.map(|own| bundled_level(view, ROOT, true, &own.svg, ""));
            levels.collect()
        };
        let levels = ViewLevels {
            system: level("system", &views.system),
            deploy: level("deploy", &views.deploy),
            org: level("org", &views.org),
            ..ViewLevels::default()
        };
        let palette = self.settings.theme.palette();
        // Each view has the style of the states in it.
        let svg = all_views_svg(&levels, palette).unwrap_or_else(|| {
            // As in TypeScript the text of the host is not escaped.
            let text = self.settings.empty_state_labels.system_no_diagram();
            placeholder_with(text, PlaceholderSize::Fixed, palette)
        });
        DiffAnswer::All {
            svg,
            views: Box::new(views),
        }
    }
}

/// `withPrimaryFirst()`.
fn with_first(model: &Model, systems: &[NodeAt], id: Option<&str>) -> Vec<NodeAt> {
    let mut systems = systems.to_vec();
    if let Some(at) = systems.iter().position(|&at| Some(&*model[at].id) == id) {
        systems[..=at].rotate_right(1);
    }
    systems
}

impl DiffedOrgView {
    /// `fillRemovedOrgStyles()`: gives each card that is gone the style it had, by its own
    /// path. A member of a team whose organization has another name now had another path.
    fn restore_styles(&self, org: &OrgModel, styles: &mut ResolvedStyles, before: &ResolvedStyles) {
        for &card in self.slice.cards(org) {
            let Some(path) = self.slice.path_of(org, card) else {
                continue;
            };
            let path = node_path_ref_id(&path);
            if styles.org_nodes_by_path.contains_key(&path) {
                continue;
            }
            let around = self.before_focused_path.as_deref();
            let around = around.filter(|_| org[card].kind == OrgNodeKind::Member);
            let former = around.map(|around| {
                let mut path = around.to_vec();
                path.push(org[card].id.clone());
                node_path_ref_id(&path)
            });
            let former = former.as_ref().unwrap_or(&path);
            if let Some(style) = before.org_nodes_by_path.get(former) {
                let style = style.clone();
                styles.org_nodes_by_path.set(path, style);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn answer(before: Value, after: Value, kind: &str, page: Value) -> Value {
        let [before, after] = [before, after].map(|own| {
            let mut file = json!({
                "model": {"nodes": [], "edges": [], "storages": [], "boundaries": []},
                "lists": {"systems": [], "services": [], "clients": [], "domains": [],
                          "databases": [], "queues": [], "storages": []}
            });
            for (name, value) in own.as_object().unwrap() {
                match value
                    .as_object()
                    .filter(|_| name == "model" || name == "lists")
                {
                    Some(fields) => fields.iter().for_each(|(field, value)| {
                        file[name][field] = value.clone();
                    }),
                    None => file[name] = value.clone(),
                }
            }
            file
        });
        let settings = json!({"emptyStateLabels": {"systemNoDiagram": "<b>none</b>"}});
        let call = json!({"before": before, "after": after, "sheets": [],
                          "diagramType": kind, "settings": settings, "page": page});
        let call: DiffCall = serde_json::from_value(call).unwrap();
        serde_json::to_value(call.run()).unwrap()
    }

    /// The keys of a map with the states they have.
    fn states(diff: &Value) -> Vec<(&str, &str)> {
        let entries = diff.as_array().unwrap().iter();
        entries
            .map(|own| (own[0].as_str().unwrap(), own[1]["state"].as_str().unwrap()))
            .collect()
    }

    fn org(teams: Value, nodes: Value, id: &str) -> Value {
        let organizations = json!([{"id": id, "teams": teams}]);
        json!({"org": {"organizations": organizations, "nodes": nodes}})
    }

    #[test]
    fn a_card_of_the_earlier_side_is_the_node_of_its_own_model() {
        let before = json!({
            "model": {"nodes": [{"kind": "service", "id": "Gone", "label": "Gone one"},
                                {"kind": "service", "id": "Api", "label": "Old"},
                                {"kind": "system", "id": "S", "children": [0, 1]}]},
            "lists": {"systems": [2]}
        });
        let after = json!({
            "model": {"nodes": [{"kind": "system", "id": "S", "children": [1, 2]},
                                {"kind": "service", "id": "Api", "label": "New"},
                                {"kind": "service", "id": "Fresh"}]},
            "lists": {"systems": [0]}
        });
        let own = answer(before, after, "system", json!({}));
        let by_path = &own["nodeDiffByPath"];
        let expected = [
            ("S.Api", "changed"),
            ("S.Fresh", "added"),
            ("S.Gone", "removed"),
        ];
        assert_eq!(states(by_path), expected);
        let label = json!({"before": "Old", "after": "New"});
        assert_eq!(by_path[0][1]["changes"]["label"], label);
        assert!(own["svg"].as_str().unwrap().contains("Gone one"));
    }

    #[test]
    fn a_new_annotation_does_not_change_the_card() {
        let side = |annotations: Value| {
            let service = json!({"kind": "service", "id": "Api", "annotations": annotations});
            let system = json!({"kind": "system", "id": "S", "children": [0]});
            json!({"model": {"nodes": [service, system]}, "lists": {"systems": [1]}})
        };
        let own = answer(side(json!([])), side(json!(["new"])), "system", json!({}));
        let meta = &own["nodeDiffByPath"][0][1];
        assert_eq!(meta["state"], "unchanged");
        assert_eq!(meta["changes"]["annotations"]["added"], json!(["new"]));
    }

    /// Two systems: a service of one id in each, of which that of the second is gone.
    #[test]
    fn a_card_that_is_gone_is_told_from_its_namesake_in_another_system() {
        let side = |second: Value| {
            let nodes = json!([
                {"kind": "system", "id": "S", "children": [1]},
                {"kind": "service", "id": "Api"},
                {"kind": "system", "id": "T", "children": second},
                {"kind": "service", "id": "Api"},
                {"kind": "service", "id": "Pay"}
            ]);
            json!({"model": {"nodes": nodes}, "lists": {"systems": [0, 2]}})
        };
        let own = answer(side(json!([3, 4])), side(json!([4])), "system", json!({}));
        let expected = [
            ("S.Api", "unchanged"),
            ("T.Pay", "unchanged"),
            ("T.Api", "removed"),
        ];
        assert_eq!(states(&own["nodeDiffByPath"]), expected);
    }

    #[test]
    fn a_diagnostic_says_which_file_its_range_is_in() {
        let side = |loc: usize| {
            let edge = |label: &str| {
                json!({"from": "A", "to": "B", "target": ["S", "B"], "label": label,
                       "kind": "sync", "authorId": "x", "loc": loc})
            };
            let nodes = json!([
                {"kind": "system", "id": "S", "children": [1, 2], "edges": [0, 1]},
                {"kind": "service", "id": "A"},
                {"kind": "service", "id": "B"}
            ]);
            json!({"model": {"nodes": nodes, "edges": [edge("a"), edge("b")]},
                   "lists": {"systems": [0]}})
        };
        let own = answer(side(3), side(4), "system", json!({}));
        let found = own["diagnostics"].as_array().unwrap().iter();
        let places: Vec<_> = found
            .map(|own| (own["side"].as_str().unwrap(), own["loc"].as_u64().unwrap()))
            .collect();
        assert_eq!(places[0], ("before", 3));
        assert!(places.contains(&("after", 4)));
        assert!(!places.contains(&("before", 4)) && !places.contains(&("after", 3)));
    }

    #[test]
    fn a_unit_is_paired_by_its_id_and_its_container_changes_with_it() {
        let side = |units: Value| {
            let count = units.as_array().unwrap().len();
            let places: Vec<usize> = (0..count).collect();
            json!({"deploy": {"blocks": [{"id": "P", "units": places}], "units": units},
                   "model": {"nodes": [{"kind": "system", "id": "S", "children": [1]},
                                       {"kind": "service", "id": "Api"}]},
                   "lists": {"systems": [0]}})
        };
        let unit = |id: &str, label: Value, target: Option<&str>| {
            let realizes = target.map(|id| json!([{"path": ["S", id]}]));
            json!({"kind": "oci", "id": id, "label": label, "properties": {"realizes": realizes}})
        };
        let before = side(json!([
            unit("loose", json!(null), None),
            unit("web", json!("Old"), Some("Api"))
        ]));
        let after = side(json!([
            unit("web", json!("New"), Some("Api")),
            unit("job", json!(null), Some("Api"))
        ]));
        let own = answer(before, after, "deploy", json!({}));
        let expected = [("web", "changed"), ("job", "added"), ("loose", "removed")];
        assert_eq!(states(&own["nodeDiff"]), expected);
        assert!(own["svg"].as_str().unwrap().contains("loose"));
    }

    #[test]
    fn a_member_owns_nothing_and_a_team_that_became_one_loses_what_it_owned() {
        let before = json!([
            {"kind": "team", "id": "T", "children": [1]},
            {"kind": "team", "id": "x", "owns": [["Api"]], "children": [2]},
            {"kind": "member", "id": "inner"}
        ]);
        let after = json!([
            {"kind": "team", "id": "T", "children": [1]},
            {"kind": "member", "id": "x", "owns": [["Pay"]]}
        ]);
        let [before, after] = [before, after].map(|nodes| org(json!([0]), nodes, "O"));
        let own = answer(before, after, "org", json!({"viewPath": ["O", "T"]}));
        // The member of the former team has no state, as in TypeScript.
        let expected = [("x", "changed"), ("T", "unchanged")];
        assert_eq!(states(&own["nodeDiff"]), expected);
        let edges = states(&own["edgeDiff"]);
        assert_eq!(edges.len(), 1);
        assert_eq!(edges[0].1, "removed");
    }

    #[test]
    fn a_team_is_found_on_the_side_where_its_organization_has_another_name() {
        let team = |label: &str| {
            json!([{"kind": "team", "id": "T", "children": [1]},
                   {"kind": "member", "id": "m", "label": label}])
        };
        let before = org(json!([0]), team("Old"), "Old");
        let after = org(json!([0]), team("New"), "New");
        for path in [["New", "T"], ["Old", "T"]] {
            let page = json!({"viewPath": path});
            let own = answer(before.clone(), after.clone(), "org", page);
            let expected = [("m", "changed"), ("T", "unchanged")];
            assert_eq!(states(&own["nodeDiff"]), expected);
        }
    }

    #[test]
    fn all_has_the_views_that_either_side_has_something_for() {
        let teams = org(json!([0]), json!([{"kind": "team", "id": "T"}]), "O");
        let own = answer(teams, json!({}), "all", json!({}));
        let views: Vec<_> = own["views"].as_object().unwrap().keys().collect();
        assert_eq!(views, ["org"]);

        let none = answer(json!({}), json!({}), "all", json!({}));
        assert_eq!(none["views"], json!({}));
        // The text of the host is markup, as in TypeScript.
        assert!(none["svg"].as_str().unwrap().contains("<b>none</b>"));
    }
}
