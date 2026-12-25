//! What an anchor in a link can name (`system-anchor-paths.ts`, `anchor-ids.ts`).

use std::collections::HashSet;

use serde::Serialize;

use crate::ordered_map::{OrderedMap, OrderedSet};
use crate::view::drill_levels::{Levels, SystemLevels};
use crate::view::krs_file::KrsFile;
use crate::view::unassigned_system::without_unassigned_segment;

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

/// `buildSystemAnchorPaths()`: the first page of each id that `indexed`, the
/// `node_path_index` of the file, does not have. All cards of a page come before those
/// below any of them.
pub fn system_anchor_paths(
    levels: &mut SystemLevels,
    indexed: &OrderedMap<String, Vec<String>>,
) -> OrderedMap<String, Vec<String>> {
    let mut paths: OrderedMap<String, Vec<String>> = OrderedMap::default();
    let mut open = vec![Vec::new()];
    // A page that two cards lead to has nothing new the second time.
    let mut opened = HashSet::new();
    while let Some(path) = open.pop() {
        let level = levels.at(&path);
        if !level.has_content || !opened.insert(path) {
            continue;
        }
        let drillable = levels.drillable(&level);
        for child in &drillable {
            if !indexed.contains_key(&child.id) && !paths.contains_key(&child.id) {
                let path = without_unassigned_segment(&child.path).to_vec();
                paths.set(child.id.clone(), path);
            }
        }
        open.extend(drillable.iter().rev().map(|child| child.path.clone()));
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::view::model::{FileLists, KrsNode, Model, NodeAt};
    use crate::view::view_extract::ViewExtractor;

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
        let mut levels = SystemLevels::new(ViewExtractor::new(model, &lists));
        let indexed = [("Order".to_string(), Vec::new())].into_iter().collect();
        let paths = system_anchor_paths(&mut levels, &indexed).into_entries();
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
