//! A whole `KrsFile` (`types/ast.ts`) as the host hands it over, once for all that is
//! drawn of it. `ast.rs` is what the parser makes.

use serde::Deserialize;

use super::deploy_model::DeployModel;
use super::model::{BoundaryAt, FileLists, Model};
use super::org_model::OrgModel;
use crate::ordered_map::OrderedMap;

#[derive(Default, Deserialize)]
pub struct KrsFile {
    pub model: Model,
    /// The top-level nodes.
    pub lists: FileLists,
    #[serde(default)]
    pub deploy: DeployModel,
    #[serde(default)]
    pub org: OrgModel,
    /// Those of the top level. A node has its own.
    #[serde(default)]
    pub boundaries: Vec<BoundaryAt>,
    #[serde(default)]
    pub facets: Vec<FacetBlock>,
    #[serde(default)]
    pub legends: Vec<LegendBlock>,
    #[serde(default)]
    pub indexes: FileIndexes,
}

impl KrsFile {
    /// Puts the model of `other` behind this one: the places of both name one model then,
    /// which this file has.
    pub fn take_model_of(&mut self, other: &mut KrsFile) {
        let moved = self.model.append(std::mem::take(&mut other.model));
        for list in other.lists.all_mut() {
            moved.nodes(list);
        }
        moved.boundaries(&mut other.boundaries);
    }
}

/// The groups of each node, by its id or its path.
pub type Membership = OrderedMap<String, Vec<String>>;

/// The maps of a `KrsFile`, in their order. A path as a key is a `node_path_ref_id`.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FileIndexes {
    /// The `team_key` of the owner, by the path of the node.
    pub owner_team_keys: OrderedMap<String, String>,
    /// By the path of the node.
    pub boundary_membership: Membership,
    /// By the `boundary_scope_key` of the node with the boundaries, then by the id.
    pub scoped_boundary_membership: OrderedMap<String, Membership>,
    /// By the bare id: what all nodes of the id have.
    pub facet_index: Membership,
    pub facet_index_by_path: Membership,
    /// The path of each id, which is the first of its ranking.
    pub node_path_index: OrderedMap<String, Vec<String>>,
    /// All paths of each id.
    pub node_path_ranking: OrderedMap<String, Vec<Vec<String>>>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct FacetBlock {
    pub id: String,
    pub label: Option<String>,
    pub description: Option<String>,
    #[serde(default)]
    pub links: Vec<FacetLink>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct FacetLink {
    pub url: String,
    pub label: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct LegendBlock {
    /// `None` is the top level of every view.
    pub scope: Option<String>,
    pub title: Option<String>,
    pub entries: Vec<LegendEntry>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LegendEntry {
    Swatch { color: String, label: String },
    Ref { target: LegendTarget, label: String },
}

/// What a legend names the colour of.
#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LegendTarget {
    Annotation { name: String },
    Tag { name: String },
    Selector { selector: String },
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn empty_lists() -> serde_json::Value {
        json!({"systems": [], "services": [], "clients": [], "domains": [],
               "databases": [], "queues": [], "storages": []})
    }

    #[test]
    fn reads_a_file_with_all_there_can_be() {
        let mut lists = empty_lists();
        lists["services"] = json!([0]);
        let file: KrsFile = serde_json::from_value(json!({
            "model": {
                "nodes": [{
                    "kind": "service", "id": "Api", "facets": ["pii"],
                    "annotations": ["deprecated"],
                    "annotationParams": {"deprecated": {"until": "2027-Q1"}},
                    "boundaries": [1, 2],
                    "children": [], "edges": [0], "properties": {"links": []}, "loc": 0
                }],
                "edges": [{"from": "Api", "to": "Db", "facets": ["pii"], "syntheticLabel": true}],
                "storages": [],
                "boundaries": [{"id": "core", "label": "Core"}, {"id": "in", "label": "Inner"},
                               {"id": "out"}]
            },
            "lists": lists,
            "deploy": {"blocks": [], "units": []},
            "org": {"organizations": [], "nodes": []},
            "boundaries": [0],
            "facets": [
                {"id": "pii", "label": "PII", "description": "d",
                 "links": [{"url": "u", "label": "Policy"}, {"url": "v"}]},
                {"id": "bare", "links": []}
            ],
            "legends": [
                {"scope": "deploy", "title": "T", "entries": [
                    {"kind": "swatch", "color": "#fff", "label": "a", "loc": {}},
                    {"kind": "ref", "target": {"kind": "selector", "selector": "#x"}, "label": "b"},
                    {"kind": "ref", "target": {"kind": "tag", "name": "t"}, "label": "c"}
                ]},
                {"entries": []}
            ],
            "indexes": {
                "ownerTeamKeys": [["Api", "[\"Acme\",\"Web\"]"]],
                "boundaryMembership": [["Api", ["core", "in"]]],
                "scopedBoundaryMembership": [["[\"Api\"]", [["d", ["in"]]]]],
                "facetIndex": [["b", ["pii"]], ["a", ["pii", "bare"]]],
                "facetIndexByPath": [["S.a", ["pii"]]],
                "nodePathIndex": [["Api", ["Api"]]],
                "nodePathRanking": [["Api", [["Api"], ["S", "Api"]]]]
            }
        }))
        .unwrap();
        let api = &file.model[file.lists.services[0]];
        assert_eq!(api.facets, ["pii"]);
        let own = api.boundaries.iter().map(|&at| &file.model[at]);
        let labels: Vec<_> = own.map(|own| own.label.as_deref()).collect();
        assert_eq!(labels, [Some("Inner"), None]);
        assert_eq!(api.annotation_param("deprecated", "until"), Some("2027-Q1"));
        assert_eq!(api.annotation_param("deprecated", "from"), None);
        assert!(file.model[api.edges[0]].synthetic_label);
        assert_eq!(file.model[file.boundaries[0]].id, "core");
        assert_eq!(file.facets[0].links[0].label.as_deref(), Some("Policy"));
        assert!(file.facets[1].label.is_none() && file.facets[1].description.is_none());
        assert_eq!(file.legends[0].entries.len(), 3);
        assert!(file.legends[1].scope.is_none() && file.legends[1].title.is_none());
        let FileIndexes {
            owner_team_keys,
            boundary_membership,
            scoped_boundary_membership,
            facet_index,
            facet_index_by_path,
            node_path_index,
            node_path_ranking,
        } = &file.indexes;
        assert_eq!(owner_team_keys.get("Api").unwrap(), r#"["Acme","Web"]"#);
        assert_eq!(boundary_membership.get("Api").unwrap().len(), 2);
        let scoped = scoped_boundary_membership.get(r#"["Api"]"#).unwrap();
        assert_eq!(scoped.get("d").unwrap(), &["in"]);
        let ids: Vec<_> = facet_index.entries().iter().map(|(id, _)| id).collect();
        assert_eq!(ids, ["b", "a"]);
        assert!(facet_index_by_path.contains_key("S.a"));
        assert_eq!(node_path_index.get("Api").unwrap(), &["Api"]);
        assert_eq!(node_path_ranking.get("Api").unwrap()[1], ["S", "Api"]);
    }

    #[test]
    fn what_a_file_need_not_have_may_be_absent() {
        let nodes = json!([{"kind": "service", "id": "Api"}]);
        let model = json!({"nodes": nodes, "edges": []});
        let file = json!({"model": model, "lists": empty_lists()});
        let file: KrsFile = serde_json::from_value(file).unwrap();
        let api = &file.model.nodes[0];
        assert!(api.facets.is_empty() && api.boundaries.is_empty());
        assert_eq!(api.annotation_param("deprecated", "until"), None);
        assert!(file.deploy.blocks.is_empty() && file.org.organizations.is_empty());
        assert!(file.legends.is_empty() && file.indexes.node_path_ranking.is_empty());
    }
}
