//! The names of teams and boundaries (`group-labels.ts`).

use super::layout_options::GroupLabels;
use super::layout_types::GroupAxis;
use crate::group_key::{boundary_scope_key, scoped_boundary_group_id, team_key};
use crate::ordered_map::OrderedMap;
use crate::view::krs_file::KrsFile;
use crate::view::org_model::OrgModel;

/// The labels of the groups on one canvas.
#[derive(Clone, Copy)]
pub struct CanvasGroupLabels<'a> {
    model: &'a OrderedMap<String, String>,
    scoped: Option<&'a OrderedMap<String, String>>,
}

impl<'a> CanvasGroupLabels<'a> {
    pub fn at(labels: &'a GroupLabels, scope: &[&str]) -> Self {
        Self {
            model: &labels.model,
            scoped: labels.scoped.get(&boundary_scope_key(scope)),
        }
    }

    pub fn get(&self, group_id: &str) -> Option<&'a str> {
        let scoped = self.scoped.and_then(|scoped| scoped.get(group_id));
        scoped
            .or_else(|| self.model.get(group_id))
            .map(String::as_str)
    }
}

/// `buildTeamLabelIndex()`: by the key of the team.
pub fn team_labels(org: &OrgModel) -> OrderedMap<String, String> {
    let mut labels = OrderedMap::default();
    org.for_each_team(|team, path| {
        if let Some(label) = &org[team].label {
            set_first(&mut labels, team_key(path), label.clone());
        }
    });
    labels
}

fn set_first(map: &mut OrderedMap<String, String>, key: String, value: String) {
    if !map.contains_key(&key) {
        map.set(key, value);
    }
}

/// `buildGroupLabelIndex()`. A boundary declared in a node always has a label: its id
/// in the map tells where it is declared, and is not to be shown.
pub fn group_labels(file: &KrsFile, axis: GroupAxis) -> GroupLabels {
    if axis == GroupAxis::Team {
        return GroupLabels {
            model: team_labels(&file.org),
            scoped: OrderedMap::default(),
        };
    }
    let mut labels = GroupLabels::default();
    for boundary in file.boundaries.iter().map(|&at| &file.model[at]) {
        if let Some(label) = &boundary.label {
            set_first(&mut labels.model, boundary.id.clone(), label.clone());
        }
    }
    file.model.walk_paths(&file.lists.roots(), |at, scope| {
        let boundaries = &file.model[at].boundaries;
        if boundaries.is_empty() {
            return;
        }
        let own = labels.scoped.or_default(boundary_scope_key(scope));
        for boundary in boundaries.iter().map(|&at| &file.model[at]) {
            let label = boundary.label.as_ref().unwrap_or(&boundary.id);
            let key = scoped_boundary_group_id(scope, &boundary.id);
            set_first(own, key, label.clone());
        }
    });
    labels
}

/// `declaredGroupOrderOf()`: every group there is, whether anything is in it or not.
pub fn declared_group_order(file: &KrsFile, axis: GroupAxis) -> Vec<String> {
    let mut ids: OrderedMap<String, ()> = OrderedMap::default();
    match axis {
        GroupAxis::Team => file
            .org
            .for_each_team(|_, path| ids.set(team_key(path), ())),
        GroupAxis::Boundary => {
            for &boundary in &file.boundaries {
                ids.set(file.model[boundary].id.clone(), ());
            }
            file.model.walk_paths(&file.lists.roots(), |at, scope| {
                for &boundary in &file.model[at].boundaries {
                    let id = &file.model[boundary].id;
                    ids.set(scoped_boundary_group_id(scope, id), ());
                }
            });
        }
    }
    ids.into_entries().into_iter().map(|(id, ())| id).collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_boundary_in_a_node_is_shown_by_its_id_where_it_has_no_label() {
        let file: KrsFile = serde_json::from_value(json!({
            "model": {
                "nodes": [{"kind": "service", "id": "Api", "boundaries": [2, 3]}],
                "edges": [], "storages": [],
                "boundaries": [{"id": "core"}, {"id": "core", "label": "Core"},
                               {"id": "in"}, {"id": "in", "label": "Later"}]
            },
            "lists": {"systems": [], "services": [0], "clients": [], "domains": [],
                      "databases": [], "queues": [], "storages": []},
            "boundaries": [0, 1]
        }))
        .unwrap();
        let inner = scoped_boundary_group_id(&["Api"], "in");
        let order = declared_group_order(&file, GroupAxis::Boundary);
        assert_eq!(order, ["core", &inner]);
        let labels = group_labels(&file, GroupAxis::Boundary);
        let on_canvas = CanvasGroupLabels::at(&labels, &["Api"]);
        assert_eq!(on_canvas.get("core"), Some("Core"));
        assert_eq!(on_canvas.get(&inner), Some("in"));
    }
}
