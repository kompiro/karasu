//! What is in each facet of a model (`facet-overview.ts`).

use std::collections::{HashMap, HashSet};

use serde::Serialize;

use super::facet_overlay::known_facet_ids;
use crate::resolver::canonical_id::edge_base_id;
use crate::view::anchored_edges::canvas_end;
use crate::view::krs_file::KrsFile;

#[derive(Debug, Serialize)]
pub struct FacetOverviewEntry {
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    links: Vec<Link>,
    /// Not so where a node or an edge names it only.
    declared: bool,
    members: Vec<FacetMember>,
}

#[derive(Debug, Serialize)]
struct Link {
    url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
struct FacetMember {
    /// Of an edge the form a style selects it by.
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    label: Option<String>,
    kind: String,
    /// The ids around it.
    path: Vec<String>,
}

/// As TypeScript takes an empty text for none.
fn is_set(text: &Option<String>) -> Option<String> {
    text.clone().filter(|text| !text.is_empty())
}

#[derive(Default)]
struct Members<'m> {
    list: Vec<FacetMember>,
    /// Their paths and ids.
    known: HashSet<(Vec<&'m str>, String)>,
}

impl<'m> Members<'m> {
    fn add(&mut self, id: String, label: Option<String>, kind: &str, path: &[&'m str]) {
        if self.known.insert((path.to_vec(), id.clone())) {
            self.list.push(FacetMember {
                id,
                label,
                kind: kind.into(),
                path: path.iter().map(|&id| id.into()).collect(),
            });
        }
    }
}

pub fn facet_overview(file: &KrsFile) -> Vec<FacetOverviewEntry> {
    let model = &file.model;
    let mut members: HashMap<&str, Members> = HashMap::new();
    model.walk_paths(&file.lists.facet_roots(), |at, path| {
        let node = &model[at];
        for facet in &node.facets {
            let around = &path[..path.len() - 1];
            let label = is_set(&node.label);
            let members = members.entry(facet).or_default();
            members.add(node.id.clone(), label, &node.kind, around);
        }
        for edge in node.edges.iter().map(|&at| &model[at]) {
            for facet in edge.facets.iter().flatten() {
                let id = edge_base_id(edge, canvas_end(edge, path));
                let label = is_set(&edge.label).filter(|_| !edge.synthetic_label);
                let members = members.entry(facet).or_default();
                members.add(id, label, "edge", path);
            }
        }
    });

    // Of a facet declared twice the later one counts.
    let declared: HashMap<&str, _> = file.facets.iter().map(|own| (&*own.id, own)).collect();
    let known = known_facet_ids(file).into_iter();
    // A facet that is declared twice is there twice, with the same members.
    let entries = known.map(|id| {
        let own = declared.get(id);
        let links = own.map_or(&[][..], |own| &own.links);
        FacetOverviewEntry {
            id: id.into(),
            label: own.and_then(|own| is_set(&own.label)),
            description: own.and_then(|own| is_set(&own.description)),
            links: links
                .iter()
                .map(|link| Link {
                    url: link.url.clone(),
                    label: is_set(&link.label),
                })
                .collect(),
            declared: own.is_some(),
            members: members
                .get(id)
                .map(|own| own.list.clone())
                .unwrap_or_default(),
        }
    });
    entries.collect()
}
