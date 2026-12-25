//! All pages asked for of one model, for the comparison with TypeScript: the program
//! draws a page where it is extracted.

use serde::{Deserialize, Serialize};

use super::krs_file::KrsFile;
use super::model::{KrsEdge, KrsNode};
use super::resource_promotion::InferredTags;
use super::view_extract::ViewExtractor;
use super::view_slice::ViewSlice;
use crate::ordered_map::OrderedMap;
use crate::resolver::canonical_id::{AmbiguousEdgeBase, assign_edge_canonical_ids};

#[derive(Deserialize)]
pub struct SystemPagesCall {
    file: KrsFile,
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
    /// The nodes that are not the host's. Their places follow those of the host's.
    made_nodes: Vec<KrsNode>,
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

impl SystemPagesCall {
    pub fn run(self) -> SystemPagesAnswer {
        let KrsFile { model, lists, .. } = self.file;
        let own_nodes = model.nodes.len();
        let mut extractor = ViewExtractor::new(model, &lists);
        let mut pages = Vec::new();
        for PageCall { path, expanded } in self.pages {
            let slice = extractor.page(&path, &expanded);
            let made_edges = extractor.made_edges().to_vec();
            let model = &mut extractor.model;
            let diagnostics = assign_edge_canonical_ids(model, &slice.child_edges);
            let edges = slice.child_edges.iter().map(|&at| &model[at]);
            let ids = edges.map(|edge| edge.canonical_id.clone()).collect();
            pages.push(PageAnswer {
                slice,
                made_edges,
                diagnostics,
                ids,
            });
        }
        SystemPagesAnswer {
            pages,
            made_nodes: extractor.model.nodes.split_off(own_nodes),
            resource_labels: OrderedMap::clone(&extractor.resource_labels),
            resource_tags: extractor.shown.tags,
        }
    }
}
