//! All pages of the entity, organization and deploy views of one model, for the comparison
//! with TypeScript, as `system_pages.rs` has those of the system view.

use serde::{Deserialize, Serialize};

use super::krs_file::KrsFile;
use super::model::{KrsEdge, KrsNode};
use super::org_view_extract::{OrgViewSlice, extract_org_view};
use super::view_extract::ViewExtractor;
use super::view_slice::ViewSlice;
use crate::render::deploy_view::DeployViewSlice;

/// `P` says which page: a path, or the id of a deploy block.
#[derive(Deserialize)]
pub struct PagesCall<P> {
    file: KrsFile,
    pages: Vec<P>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EntityPagesAnswer {
    pages: Vec<EntityPage>,
    /// The nodes that are not the host's. Their places follow those of the host's.
    made_nodes: Vec<KrsNode>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EntityPage {
    slice: ViewSlice,
    /// Their places follow those of the host's.
    made_edges: Vec<KrsEdge>,
}

pub fn entity_pages(call: PagesCall<Vec<String>>) -> EntityPagesAnswer {
    let KrsFile { model, lists, .. } = call.file;
    let own_nodes = model.nodes.len();
    let mut extractor = ViewExtractor::new(model, &lists);
    let pages = call.pages.iter().map(|path| EntityPage {
        slice: extractor.entity_page(path),
        made_edges: extractor.made_edges().to_vec(),
    });
    EntityPagesAnswer {
        pages: pages.collect(),
        made_nodes: extractor.model.nodes.split_off(own_nodes),
    }
}

pub fn org_pages(call: PagesCall<Vec<String>>) -> Vec<OrgViewSlice> {
    let pages = call.pages.iter();
    pages
        .map(|path| extract_org_view(&call.file.org, path))
        .collect()
}

pub fn deploy_pages(call: PagesCall<Option<String>>) -> Vec<DeployViewSlice> {
    let KrsFile {
        model,
        lists,
        deploy,
        ..
    } = call.file;
    let extractor = ViewExtractor::new(model, &lists);
    let pages = call.pages.iter();
    pages
        .map(|selected| extractor.deploy_page(&deploy, selected.as_deref()))
        .collect()
}
