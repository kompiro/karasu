//! The pages of the system view and those of the entities, which one bundle has together
//! (`collectEntityLevels()` of `drill-down-svg.ts`).

use std::collections::HashMap;

use super::anchor_owner::{AnchorOwner, NamedNodes, ROOT};
use super::drill_down::{BundledLevel, back_button, bundled_level, plan_drill_down};
use super::page_drawing::LogicalPages;
use crate::compile::findings::Findings;
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::render::system_anchor_paths::system_anchor_paths;
use crate::view::model::NodeAt;
use crate::view::unassigned_system::without_unassigned_segment;
use crate::view::view_extract::ViewExtractor;

const SYSTEM: &str = "system";
const ENTITY: &str = "entity";

/// Which node an anchor means is one question for both kinds of page, and who has it is
/// one for each.
pub struct SystemAnchors<'a> {
    names: NamedNodes<'a>,
    system: AnchorOwner,
    entity: AnchorOwner,
}

impl<'a> SystemAnchors<'a> {
    /// `bundleAnchorOwners()`, with the `node_path_index` of the file.
    pub fn new(pages: &mut LogicalPages, index: &'a OrderedMap<String, Vec<String>>) -> Self {
        Self {
            names: NamedNodes {
                index,
                others: system_anchor_paths(&mut pages.levels, index),
                first_seen: HashMap::new(),
            },
            system: AnchorOwner::new(SYSTEM),
            entity: AnchorOwner::new(ENTITY),
        }
    }

    /// `nearestOwnLevel()`: the id of the last node on `path` with a page of its own. The
    /// page of a system is the top.
    fn nearest_page<'p>(&mut self, path: &'p [String]) -> &'p str {
        let mut depths = (2..=path.len()).rev();
        let own = depths.find(|&depth| self.system.opens(&mut self.names, &path[..depth]));
        own.map_or(ROOT, |depth| &path[depth - 1])
    }
}

/// Every domain with its path, each before those in it.
fn domains_of(extractor: &ViewExtractor) -> Vec<(NodeAt, Vec<String>)> {
    let model = &extractor.model;
    let mut domains = Vec::new();
    let below = |at: NodeAt, around: &[String]| {
        let children = model[at].children.iter().rev();
        let children = children.map(|&child| {
            let id = std::slice::from_ref(&model[child].id);
            (child, [around, id].concat())
        });
        children.collect::<Vec<_>>()
    };
    let systems = extractor.systems.iter().rev();
    let mut open: Vec<_> = systems
        .flat_map(|&at| below(at, std::slice::from_ref(&model[at].id)))
        .collect();
    while let Some((at, path)) = open.pop() {
        open.extend(below(at, &path));
        if model[at].kind == "domain" {
            domains.push((at, path));
        }
    }
    domains
}

impl LogicalPages<'_> {
    pub fn system_levels(
        &mut self,
        anchors: &mut SystemAnchors,
        findings: &mut Findings,
    ) -> Vec<BundledLevel> {
        let link_key = |path: &[String]| node_path_ref_id(without_unassigned_segment(path));
        let SystemAnchors { names, system, .. } = anchors;
        let planned = plan_drill_down(&mut self.levels, system, names, link_key, findings);
        let levels = planned.into_iter().map(|mut level| {
            let links = Some(std::mem::take(&mut level.links));
            let svg = self.system_page(&level.path, links, findings);
            level.bundled(SYSTEM, &svg)
        });
        levels.collect()
    }

    /// The entities of each domain that has some.
    pub fn entity_levels(
        &mut self,
        anchors: &mut SystemAnchors,
        findings: &mut Findings,
    ) -> Vec<BundledLevel> {
        let mut levels = Vec::new();
        for (at, path) in domains_of(&self.levels.extractor) {
            let slice = self.levels.extractor.entity_page(&path);
            // A domain without entities does not keep the anchor from another one.
            if slice.child_nodes.is_empty()
                || !anchors.entity.claim(&mut anchors.names, &path, findings)
            {
                continue;
            }
            let svg = self.draw(&slice, Some(OrderedMap::default()), findings);
            let model = &self.levels.extractor.model;
            // With nothing but entities it has no page in the system view.
            let mut children = model[at].children.iter();
            let has_page = children.any(|&child| model[child].kind != "entity");
            let [around @ .., id] = &path[..] else {
                continue;
            };
            let back = anchors.nearest_page(if has_page { &path } else { around });
            let back = back_button(back, SYSTEM);
            levels.push(bundled_level(ENTITY, id, false, &svg, &back));
        }
        levels
    }
}
