//! `_compileFromPreparedInput()` as the host calls it (`compile.ts`). What only passes
//! through it stays with the host, and so does the check of the model.

use std::rc::Rc;

use serde::{Deserialize, Serialize};

use super::client_storage_metadata::StorageUsecases;
use super::deploy_node_metadata::{UnitMetadata, deploy_node_metadata};
use super::findings::Finding;
use super::node_metadata::{MetadataSources, PageMetadata};
use super::settings::{Settings, legend_scope};
use crate::group_key::collapsed_team_keys;
use crate::ordered_map::OrderedMap;
use crate::render::deploy_renderer::draw_deploy;
use crate::render::deploy_view::DeployViewSlice;
use crate::render::facet_overlay::known_facet_ids;
use crate::render::facet_overview::{FacetOverviewEntry, facet_overview};
use crate::render::icons::Icons;
use crate::render::layout_options::{LayoutOptions, RenderOptions};
use crate::render::layout_types::GroupAxis;
use crate::render::org_card::DiffStates;
use crate::render::org_renderer::OrgPage;
use crate::render::render_call::draw_view;
use crate::render::resolved_styles::{ResolvedStyles, StyleWarning};
use crate::render::system_anchor_paths::{ModelAnchorIds, model_anchor_ids, system_anchor_paths};
use crate::resolver::canonical_id::{assign_edge_canonical_ids, duplicate_edge_ids};
use crate::resolver::style_resolver::{Cascade, Styled, resolve_styles, view_spelled_edges};
use crate::spec::physical_targets::PhysicalTargets;
use crate::style::cascade::StyleSheet;
use crate::view::deploy_model::{DeployModel, DeployUnit};
use crate::view::drill_levels::SystemLevels;
use crate::view::krs_file::KrsFile;
use crate::view::model::{EdgeAt, NodeAt};
use crate::view::org_view_extract::extract_org_view;
use crate::view::view_extract::ViewExtractor;

#[derive(Deserialize)]
pub struct CompileCall {
    file: KrsFile,
    /// The author's.
    sheets: Vec<StyleSheet>,
    /// Those a host registered, beside the built-in ones.
    #[serde(default)]
    icons: Icons,
    #[serde(default)]
    settings: Settings,
    #[serde(default)]
    page: PageCall,
}

/// Which page is asked for, and what a viewer folded and opened on it.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PageCall {
    diagram_type: DiagramType,
    pub view_path: Vec<String>,
    pub selected_deploy_id: Option<String>,
    pub expanded_containers: Vec<String>,
    collapsed_categories: Option<Vec<String>>,
    collapsed_groups: Option<Vec<String>>,
    interactive: bool,
    pub node_controls: bool,
}

impl PageCall {
    /// Folds what the viewer folded on a page of the system view, whose groups `options`
    /// have already, and gives it its controls.
    pub fn choose(&mut self, options: &mut RenderOptions) {
        let declared = options.declared_group_order.as_deref().unwrap_or_default();
        let collapsed = self.collapsed_groups.take();
        options.collapsed_groups = match options.group_by {
            Some(GroupAxis::Team) => {
                collapsed.map(|collapsed| collapsed_team_keys(collapsed, declared))
            }
            _ => collapsed,
        };
        options.collapsed_categories = self.collapsed_categories.take();
        options.interactive = self.interactive;
        options.node_controls = self.node_controls;
    }
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum DiagramType {
    #[default]
    System,
    Deploy,
    Org,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileAnswer {
    svg: String,
    diagnostics: Vec<Finding>,
    style_warnings: Vec<StyleWarning>,
    #[serde(flatten)]
    view: ViewAnswer,
}

#[derive(Serialize)]
#[serde(untagged)]
enum ViewAnswer {
    System(Box<SystemAnswer>),
    Deploy(DeployAnswer),
    Org(Box<OrgAnswer>),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemAnswer {
    metadata: PageMetadata,
    #[serde(flatten)]
    facts: SystemFacts,
    physical_targets: PhysicalTargets,
    /// The frame of the blocks without a system.
    #[serde(skip_serializing_if = "Option::is_none")]
    unassigned: Option<UnassignedSystem>,
    /// What the edges of the host on this page are to be called.
    canonical_ids: Vec<(EdgeAt, Option<String>)>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SystemFacts {
    has_deploy_diagram: bool,
    has_org_diagram: bool,
    has_boundaries: bool,
    deploy_blocks: Vec<Named>,
    facets: Vec<Named>,
    facet_overview: Vec<FacetOverviewEntry>,
}

#[derive(Serialize)]
struct Named {
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<String>,
}

#[derive(Serialize)]
struct UnassignedSystem {
    id: String,
    label: Option<String>,
    children: Vec<NodeAt>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeployAnswer {
    node_metadata: OrderedMap<String, UnitMetadata>,
    deploy_blocks: Vec<Named>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OrgAnswer {
    styles: ResolvedStyles,
    anchor_ids: ModelAnchorIds,
    system_anchor_paths: OrderedMap<String, Vec<String>>,
}

fn deploy_blocks(deploy: &DeployModel) -> Vec<Named> {
    let blocks = deploy.blocks.iter().map(|block| Named {
        id: block.id.clone(),
        label: Some(block.label.as_ref().unwrap_or(&block.id).clone()),
    });
    blocks.collect()
}

impl SystemFacts {
    fn new(file: &KrsFile) -> Self {
        let facets = known_facet_ids(file).into_iter().map(|id| {
            let declared = file.facets.iter().find(|facet| facet.id == id);
            let label = declared.and_then(|facet| facet.label.clone());
            Named {
                id: id.into(),
                label: label.filter(|label| !label.is_empty()),
            }
        });
        Self {
            has_deploy_diagram: !file.deploy.blocks.is_empty(),
            has_org_diagram: !file.org.organizations.is_empty(),
            has_boundaries: !file.boundaries.is_empty()
                || !file.indexes.scoped_boundary_membership.is_empty(),
            deploy_blocks: deploy_blocks(&file.deploy),
            facets: facets.collect(),
            facet_overview: facet_overview(file),
        }
    }
}

/// The units of a page in the order their styles are resolved in.
pub fn units_of<'d>(deploy: &'d DeployModel, slice: &DeployViewSlice) -> Vec<&'d DeployUnit> {
    let contained = slice.containers.iter().flat_map(|own| &own.units);
    let units = contained.chain(&slice.unclassified_units);
    units.map(|&at| &deploy[at]).collect()
}

impl CompileCall {
    pub fn run(self) -> CompileAnswer {
        let duplicates = duplicate_edge_ids(&self.file.model, &self.file.lists.systems);
        let sheets = self.settings.sheets(self.sheets);
        let context = Context {
            cascade: Cascade::new(sheets.iter().map(|sheet| &**sheet)),
            sheets: &sheets,
            icons: self.icons,
            settings: self.settings,
        };
        let mut answer = match self.page.diagram_type {
            DiagramType::System => context.system(self.file, self.page),
            DiagramType::Deploy => context.deploy(self.file, &self.page),
            DiagramType::Org => context.org(self.file, &self.page),
        };
        let duplicates = duplicates.into_iter().map(Finding::Duplicate);
        answer.diagnostics.splice(..0, duplicates);
        answer
    }
}

struct Context<'s> {
    settings: Settings,
    sheets: &'s [Rc<StyleSheet>],
    cascade: Cascade<'s>,
    icons: Icons,
}

impl Context<'_> {
    fn system(&self, file: KrsFile, mut page: PageCall) -> CompileAnswer {
        let facts = SystemFacts::new(&file);
        let mut options = self.settings.logical_options(&file, self.sheets);
        page.choose(&mut options);

        let KrsFile {
            model,
            lists,
            deploy,
            indexes,
            ..
        } = file;
        let mut extractor = ViewExtractor::new(model, &lists);
        let deploy_slice = extractor.deploy_page(&deploy, page.selected_deploy_id.as_deref());
        let slice = extractor.page(&page.view_path, &page.expanded_containers);
        let ambiguous = assign_edge_canonical_ids(&mut extractor.model, &slice.child_edges);
        let own_edges = slice.child_edges.iter().copied();
        let own_edges = own_edges.filter(|&at| extractor.is_own_edge(at));
        let ids = own_edges.map(|at| (at, extractor.model[at].canonical_id.clone()));

        let model = &extractor.model;
        let styled = Styled {
            systems: &extractor.systems,
            units: &units_of(&deploy, &deploy_slice),
            extra_edges: &view_spelled_edges(&slice),
            ranking: Some(&indexes.node_path_ranking),
            ..Styled::default()
        };
        let styles = resolve_styles(&self.cascade, model, &styled);
        options.legend.view_scope = legend_scope(model, &slice);
        let deployed = deploy_slice.containers.iter();
        let deployed: Vec<String> = deployed.filter_map(|own| own.node_id.clone()).collect();
        let layout_options = LayoutOptions::new(
            model,
            &styles,
            &self.icons,
            self.settings.display_mode,
            Some(&indexes.owner_team_keys),
            &deployed,
            &options,
        );
        let drawn = draw_view(&slice, &layout_options);
        let sources = MetadataSources {
            model,
            indexes: &indexes,
            team_labels: options.team_labels.as_ref(),
            targets: &extractor.targets,
            usecases: StorageUsecases::new(model, &lists, &extractor.targets),
            deployed: deployed.iter().map(String::as_str).collect(),
        };
        let metadata = sources.of_page(&slice);
        // The one more than the file has.
        let made = extractor
            .systems
            .get(lists.systems.len())
            .map(|&at| &model[at]);
        let unassigned = made.map(|system| UnassignedSystem {
            id: system.id.clone(),
            label: system.label.clone(),
            children: system.children.clone(),
        });
        let ambiguous = ambiguous.into_iter().map(Finding::Ambiguous);
        let undrawn = drawn.diagnostics.into_iter().map(Finding::Drawing);
        CompileAnswer {
            svg: drawn.svg,
            diagnostics: ambiguous.chain(undrawn).collect(),
            style_warnings: styles.warnings,
            view: ViewAnswer::System(Box::new(SystemAnswer {
                metadata,
                facts,
                canonical_ids: ids.collect(),
                unassigned,
                physical_targets: extractor.targets,
            })),
        }
    }

    fn deploy(&self, file: KrsFile, page: &PageCall) -> CompileAnswer {
        let mut options = self.settings.options(&file, self.sheets);
        options.legend.view_scope = Some("deploy".into());
        options.node_controls = page.node_controls;
        let KrsFile {
            model,
            lists,
            deploy,
            indexes,
            ..
        } = file;
        let extractor = ViewExtractor::new(model, &lists);
        let slice = extractor.deploy_page(&deploy, page.selected_deploy_id.as_deref());
        let styled = Styled {
            systems: &lists.systems,
            extra_nodes: &[&lists.services[..], &lists.domains].concat(),
            units: &units_of(&deploy, &slice),
            ranking: Some(&indexes.node_path_ranking),
            ..Styled::default()
        };
        let styles = resolve_styles(&self.cascade, &extractor.model, &styled);
        let layout_options = LayoutOptions::new(
            &extractor.model,
            &styles,
            &self.icons,
            self.settings.display_mode,
            None,
            &[],
            &options,
        );
        CompileAnswer {
            svg: draw_deploy(&deploy, &slice, &layout_options),
            diagnostics: Vec::new(),
            view: ViewAnswer::Deploy(DeployAnswer {
                node_metadata: deploy_node_metadata(&deploy, &slice),
                deploy_blocks: deploy_blocks(&deploy),
            }),
            style_warnings: styles.warnings,
        }
    }

    fn org(&self, file: KrsFile, page: &PageCall) -> CompileAnswer {
        let mut options = self.settings.options(&file, self.sheets);
        options.legend.view_scope = Some("org".into());
        let anchor_ids = model_anchor_ids(&file);
        let KrsFile {
            model,
            lists,
            org,
            indexes,
            ..
        } = file;
        let slice = extract_org_view(&org, &page.view_path);
        let styled = Styled {
            systems: &lists.systems,
            org: Some(&org),
            ..Styled::default()
        };
        let styles = resolve_styles(&self.cascade, &model, &styled);
        let page = OrgPage {
            org: &org,
            slice: &slice,
            styles: (&styles).into(),
            icons: &self.icons,
            display_mode: self.settings.display_mode,
            options: &options,
            diff: &DiffStates::default(),
            team_diffs: &OrderedMap::default(),
        };
        let svg = page.render();
        let mut levels = SystemLevels::new(ViewExtractor::new(model, &lists));
        CompileAnswer {
            svg,
            diagnostics: Vec::new(),
            style_warnings: styles.warnings.clone(),
            view: ViewAnswer::Org(Box::new(OrgAnswer {
                styles,
                anchor_ids,
                system_anchor_paths: system_anchor_paths(&mut levels, &indexes.node_path_index),
            })),
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    /// The answer for a file with these nodes; each edge and each storage is told apart by
    /// its place.
    fn answer(model: Value, lists: Value, file: Value, page: Value) -> Value {
        let mut all = json!({"systems": [], "services": [], "clients": [], "domains": [],
                             "databases": [], "queues": [], "storages": []});
        let merge = |into: &mut Value, from: &Value| {
            for (name, value) in from.as_object().unwrap() {
                into[name] = value.clone();
            }
        };
        merge(&mut all, &lists);
        let mut whole = json!({"model": {"edges": [], "storages": [], "boundaries": []},
                               "lists": all});
        merge(&mut whole["model"], &model);
        merge(&mut whole, &file);
        let settings = json!({"groupBy": page["groupBy"]});
        let call = json!({"file": whole, "sheets": [], "settings": settings, "page": page});
        let call: CompileCall = serde_json::from_value(call).unwrap();
        serde_json::to_value(call.run()).unwrap()
    }

    fn paths(answer: &Value) -> Vec<&str> {
        let entries = answer["metadata"]["byPath"].as_array().unwrap();
        entries.iter().map(|own| own[0].as_str().unwrap()).collect()
    }

    #[test]
    fn a_domain_in_place_of_its_service_has_the_path_through_it() {
        let nodes = json!([
            {"kind": "system", "id": "Shop", "children": [1]},
            {"kind": "service", "id": "Api", "children": [2]},
            {"kind": "domain", "id": "Order"},
            {"kind": "system", "id": "Bank", "children": [4]},
            {"kind": "service", "id": "Pay", "children": [5]},
            {"kind": "domain", "id": "Order"}
        ]);
        let expanded = json!({"expandedContainers": ["Api", "Pay"]});
        let lists = json!({"systems": [0, 3]});
        let own = answer(json!({"nodes": nodes}), lists, json!({}), expanded);
        // Those of another system stay in their service.
        assert_eq!(paths(&own), ["Shop.Api.Order", "Shop.Api", "Bank.Pay"]);
    }

    #[test]
    fn a_block_without_a_system_is_there_with_and_without_the_frame() {
        let nodes = json!([{"kind": "service", "id": "Api"}]);
        let lists = json!({"services": [0]});
        let own = answer(json!({"nodes": nodes}), lists, json!({}), json!({}));
        assert_eq!(paths(&own), ["__unassigned__.Api", "Api"]);
        let frame = json!({"id": "__unassigned__", "label": "Unassigned", "children": [0]});
        assert_eq!(own["unassigned"], frame);
    }

    #[test]
    fn the_diagnostics_of_the_file_come_before_those_of_the_page() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2], "edges": [0, 1, 2, 3]},
            {"kind": "service", "id": "A"},
            {"kind": "service", "id": "B"}
        ]);
        let edges = json!([
            {"from": "A", "to": "B", "target": ["S", "B"], "label": "x", "kind": "sync",
             "loc": 7, "canonicalId": "old"},
            {"from": "A", "to": "B", "target": ["S", "B"], "label": "y", "kind": "sync"},
            {"from": "B", "to": "A", "target": ["S", "A"], "kind": "sync", "authorId": "x"},
            {"from": "A", "to": "B", "target": ["S", "B"], "kind": "async", "authorId": "x"}
        ]);
        let model = json!({"nodes": nodes, "edges": edges});
        let own = answer(model, json!({"systems": [0]}), json!({}), json!({}));
        let found = own["diagnostics"].as_array().unwrap();
        let codes: Vec<_> = found
            .iter()
            .map(|own| own["code"].as_str().unwrap())
            .collect();
        let (file, page) = ("duplicate-edge-id", "ambiguous-edge-base");
        assert_eq!(codes, [file, file, page, page]);
        assert_eq!((&found[2]["loc"], found[3].get("loc")), (&json!(7), None));
        // The host clears what an earlier call left there.
        assert_eq!(own["canonicalIds"][0], json!([0, null]));
    }

    #[test]
    fn a_facet_declared_twice_has_the_first_label_and_the_later_description() {
        let nodes = json!([{"kind": "service", "id": "Api", "facets": ["pii", "open"]}]);
        let facets = json!([
            {"id": "pii", "label": "First", "links": []},
            {"id": "pii", "label": "Second", "links": []}
        ]);
        let index = json!({"facetIndex": [["Api", ["pii", "open"]]],
                           "facetIndexByPath": [["Api", ["pii", "open"]]]});
        let file = json!({"facets": facets, "indexes": index});
        let own = answer(
            json!({"nodes": nodes}),
            json!({"services": [0]}),
            file,
            json!({}),
        );
        let first = json!({"id": "pii", "label": "First"});
        assert_eq!(own["facets"], json!([first, first, {"id": "open"}]));
        let overview = &own["facetOverview"];
        assert_eq!(overview[0]["label"], "Second");
        assert_eq!(overview[2]["declared"], false);
        assert_eq!(overview[2]["members"][0]["id"], "Api");
    }

    #[test]
    fn a_reference_means_the_first_storage_of_an_id() {
        let named = json!({"parent": "App", "child": "cart"});
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2]},
            {"kind": "client", "id": "App", "properties": {"resources": [0, 1, 2]}},
            {"kind": "service", "id": "Api", "children": [3]},
            {"kind": "domain", "id": "D", "children": [4]},
            {"kind": "usecase", "id": "Buy", "label": "Buys", "children": [5, 6]},
            {"kind": "resource", "id": "App.cart", "ref": named},
            {"kind": "resource", "id": "again", "ref": named}
        ]);
        let storages = json!([
            {"storageKind": "localStorage", "name": "a", "id": "cart"},
            {"storageKind": "localStorage", "name": "b", "id": "cart"},
            {"storageKind": "localStorage", "name": "c"}
        ]);
        let model = json!({"nodes": nodes, "storages": storages});
        let own = answer(model, json!({"systems": [0]}), json!({}), json!({}));
        let client = &own["metadata"]["byPath"][0][1];
        assert_eq!(client["usecases"], json!([["Buys"], null, null]));
    }

    #[test]
    fn a_unit_is_named_by_its_id_and_its_container() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1]},
            {"kind": "service", "id": "Api"}
        ]);
        let deploy = json!({
            "blocks": [{"id": "Prod", "units": [0, 1]}],
            "units": [
                {"kind": "oci", "id": "api", "label": "The API",
                 "properties": {"realizes": [{"path": ["S", "Api"]}]}},
                {"kind": "job", "id": "sweep", "properties": {"schedule": "@daily"}}
            ]
        });
        let page = json!({"diagramType": "deploy"});
        let lists = json!({"systems": [0]});
        let own = answer(
            json!({"nodes": nodes}),
            lists,
            json!({"deploy": deploy}),
            page,
        );
        let units = own["nodeMetadata"].as_array().unwrap();
        assert!(units[0][0].as_str().unwrap().ends_with("::api"));
        assert_eq!(units[0][1]["label"], "api");
        assert_eq!(units[0][1]["realizes"], json!(["S.Api"]));
        assert_eq!(
            (&units[1][0], &units[1][1]["schedule"]),
            (&json!("sweep"), &json!("@daily"))
        );
    }
}
