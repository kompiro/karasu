//! All pages asked for of one model, for the comparison with TypeScript: the program
//! draws a page where it is extracted.

use serde::{Deserialize, Serialize};

use super::model::{FileLists, KrsEdge, Model, NodeAt};
use super::resource_promotion::InferredTags;
use super::view_extract::ViewExtractor;
use super::view_slice::ViewSlice;
use crate::ordered_map::OrderedMap;
use crate::resolver::canonical_id::{AmbiguousEdgeBase, assign_edge_canonical_ids};

#[derive(Deserialize)]
pub struct SystemPagesCall {
    model: Model,
    file: FileLists,
    pages: Vec<PageCall>,
}

#[derive(Deserialize)]
struct PageCall {
    path: Vec<String>,
    #[serde(default)]
    expanded: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemPagesAnswer {
    pages: Vec<PageAnswer>,
    resource_labels: OrderedMap<String, String>,
    resource_tags: InferredTags,
    /// The nodes that are not the host's.
    made_nodes: Vec<MadeNode>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PageAnswer {
    slice: ViewSlice,
    /// The edges the page made, as they are before they get their ids. Their places
    /// follow those of the host's.
    made_edges: Vec<KrsEdge>,
    diagnostics: Vec<AmbiguousEdgeBase>,
    ids: Vec<Option<String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MadeNode {
    at: NodeAt,
    /// `None` for the frame of the blocks without a system.
    copy_of: Option<NodeAt>,
    kind: String,
    id: String,
    label: Option<String>,
    tags: Option<Vec<String>>,
    children: Vec<NodeAt>,
}

impl SystemPagesCall {
    pub fn run(self) -> SystemPagesAnswer {
        let own_edges = self.model.edges.len();
        let mut extractor = ViewExtractor::new(self.model, &self.file);
        let mut pages = Vec::new();
        for PageCall { path, expanded } in self.pages {
            let slice = extractor.page(&path, &expanded);
            let model = &mut extractor.model;
            let made_edges = model.edges[own_edges..].to_vec();
            let diagnostics = assign_edge_canonical_ids(model, &slice.child_edges);
            let edges = slice.child_edges.iter().map(|&at| &model[at]);
            let ids = edges.map(|edge| edge.canonical_id.clone()).collect();
            // The next page needs none of them.
            model.edges.truncate(own_edges);
            pages.push(PageAnswer {
                slice,
                made_edges,
                diagnostics,
                ids,
            });
        }
        let model = &extractor.model;
        let copies = extractor.shown.copies().map(|(of, at)| (at, Some(of)));
        let made_systems = &extractor.systems[self.file.systems.len()..];
        let made = made_systems.iter().map(|&at| (at, None)).chain(copies);
        let made = made.map(|(at, copy_of)| {
            let node = model[at].clone();
            MadeNode {
                at,
                copy_of,
                kind: node.kind,
                id: node.id,
                label: node.label,
                tags: node.tags,
                children: node.children,
            }
        });
        SystemPagesAnswer {
            pages,
            made_nodes: made.collect(),
            resource_labels: OrderedMap::clone(&extractor.resource_labels),
            resource_tags: extractor.shown.tags,
        }
    }
}
