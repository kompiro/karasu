//! What an anchor in a link can name (`system-anchor-paths.ts`, `anchor-ids.ts`).

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use serde::Serialize;

use crate::ordered_map::{OrderedMap, OrderedSet};
use crate::view::krs_file::KrsFile;
use crate::view::model::NodeAt;
use crate::view::unassigned_system::without_unassigned_segment;
use crate::view::view_extract::ViewExtractor;
use crate::view::view_slice::ViewSlice;

/// The ids of a model, each once.
#[derive(Debug, PartialEq, Serialize)]
pub struct ModelAnchorIds {
    system: Vec<String>,
    /// Of the organizations, the teams and the members.
    org: Vec<String>,
}

pub fn model_anchor_ids(file: &KrsFile) -> ModelAnchorIds {
    let mut system = OrderedSet::default();
    let nodes = file.model.walk(&file.lists.roots(), |_| true);
    system.extend(nodes.iter().map(|&at| &*file.model[at].id));
    let mut org = OrderedSet::default();
    for organization in &file.org.organizations {
        org.extend([&*organization.id]);
        let mut open: Vec<_> = organization.teams.iter().rev().collect();
        while let Some(&at) = open.pop() {
            org.extend([&*file.org[at].id]);
            open.extend(file.org[at].children.iter().rev());
        }
    }
    let [system, org] = [system, org].map(|ids| {
        let ids = ids.items().iter();
        ids.map(|&id| id.into()).collect()
    });
    ModelAnchorIds { system, org }
}

/// `systemDrillChildren()`: the cards of a page, each with the path of its own.
pub fn system_drill_children(
    extractor: &ViewExtractor,
    slice: &ViewSlice,
    path: &[String],
) -> Vec<(NodeAt, Vec<String>)> {
    let model = &extractor.model;
    let below = |around: &[String], cards: &[NodeAt]| {
        let cards = cards.iter().map(|&at| {
            let id = std::slice::from_ref(&model[at].id);
            (at, [around, id].concat())
        });
        cards.collect::<Vec<_>>()
    };
    if !path.is_empty() {
        return below(path, &slice.child_nodes);
    }
    let systems = slice.systems.iter().map(|&at| &model[at]);
    systems
        .flat_map(|system| below(std::slice::from_ref(&system.id), &system.children))
        .collect()
}

/// A page as far as the way down goes through it.
struct Level {
    has_content: bool,
    /// The cards that have something in them.
    below: Vec<(NodeAt, Vec<String>)>,
}

fn level_at(extractor: &mut ViewExtractor, path: &[String]) -> Rc<Level> {
    let slice = extractor.page(path, &[]);
    let mut below = system_drill_children(extractor, &slice, path);
    below.retain(|&(at, _)| !extractor.model[at].children.is_empty());
    Rc::new(Level {
        has_content: !slice.child_nodes.is_empty() || !slice.systems.is_empty(),
        below,
    })
}

/// `buildSystemAnchorPaths()`: the first page of each id that `indexed`, the
/// `node_path_index` of the file, does not have. All cards of a page come before those
/// below any of them.
pub fn system_anchor_paths(
    extractor: &mut ViewExtractor,
    indexed: &OrderedMap<String, Vec<String>>,
) -> OrderedMap<String, Vec<String>> {
    let mut paths: OrderedMap<String, Vec<String>> = OrderedMap::default();
    let mut levels: HashMap<Vec<String>, Rc<Level>> = HashMap::new();
    let root = level_at(extractor, &[]);
    let mut open = Vec::from_iter(root.has_content.then_some(root));
    // A page that two cards lead to has nothing new the second time.
    let mut opened = HashSet::new();
    while let Some(level) = open.pop() {
        let mut next = Vec::new();
        for (at, path) in &level.below {
            let known = levels.get(path).cloned();
            let own = known.unwrap_or_else(|| {
                let own = level_at(extractor, path);
                levels.insert(path.clone(), Rc::clone(&own));
                own
            });
            if !own.has_content {
                continue;
            }
            let id = &extractor.model[*at].id;
            if !indexed.contains_key(id) && !paths.contains_key(id) {
                paths.set(id.clone(), without_unassigned_segment(path).to_vec());
            }
            if opened.insert(path.clone()) {
                next.push(own);
            }
        }
        open.extend(next.into_iter().rev());
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::view::model::{FileLists, KrsNode, Model};

    #[test]
    fn an_id_the_index_has_not_leads_to_its_first_page() {
        let mut model = Model::default();
        let mut add = |kind: &str, id: &str, children: Vec<NodeAt>| {
            model.add_node(KrsNode {
                kind: kind.into(),
                id: id.into(),
                children,
                ..KrsNode::default()
            })
        };
        let usecases = [(); 2].map(|()| {
            let resource = add("resource", "Row", Vec::new());
            add("usecase", "Buy", vec![resource])
        });
        let domains = usecases.map(|usecase| add("domain", "Order", vec![usecase]));
        let services = [("A", domains[0]), ("B", domains[1])];
        let services = services.map(|(id, domain)| add("service", id, vec![domain]));
        let system = add("system", "S", vec![services[1]]);
        let lists = FileLists {
            systems: vec![system],
            services: vec![services[0]],
            ..FileLists::default()
        };
        let mut extractor = ViewExtractor::new(model, &lists);
        let indexed = [("Order".to_string(), Vec::new())].into_iter().collect();
        let paths = system_anchor_paths(&mut extractor, &indexed).into_entries();
        let path = |own: &[&str]| own.iter().map(|&id| id.to_string()).collect::<Vec<_>>();
        let expected = [
            ("B".to_string(), path(&["S", "B"])),
            // Without the frame of the blocks without a system.
            ("A".to_string(), path(&["A"])),
            ("Buy".to_string(), path(&["S", "B", "Order", "Buy"])),
        ];
        assert_eq!(paths, expected);
    }
}
