//! The teams of two models (`compile/diff-team-sides.ts`), and the names of all groups.

use std::collections::{HashMap, HashSet, VecDeque};

use crate::group_key::{display_group_id, team_key, team_path_of};
use crate::ordered_map::OrderedMap;
use crate::render::group_labels::{declared_group_order, group_labels, team_labels};
use crate::render::layout_options::GroupLabels;
use crate::render::layout_types::GroupAxis;
use crate::view::krs_file::KrsFile;

/// What one of the models says of its groups.
pub struct Groups {
    /// Of the axis the canvas is grouped by.
    order: Vec<String>,
    labels: Option<GroupLabels>,
    teams: Vec<String>,
    team_labels: OrderedMap<String, String>,
}

impl Groups {
    pub fn of(file: &KrsFile, axis: Option<GroupAxis>) -> Self {
        let order = axis.map(|axis| declared_group_order(file, axis));
        Self {
            order: order.unwrap_or_default(),
            labels: axis.map(|axis| group_labels(file, axis)),
            teams: declared_group_order(file, GroupAxis::Team),
            team_labels: team_labels(&file.org),
        }
    }
}

/// `pairMovedTeams()`: the later key of each earlier team that is under another path now. A
/// team at the same path below its organization comes before one that has only the id.
fn pair_moved_teams(before: &[String], after: &[String]) -> HashMap<String, String> {
    let [in_before, in_after] =
        [before, after].map(|keys| keys.iter().map(String::as_str).collect::<HashSet<_>>());
    let mut gone: Vec<&String> = before.iter().collect();
    gone.retain(|key| !in_after.contains(key.as_str()));
    let mut appeared: Vec<&String> = after.iter().collect();
    appeared.retain(|key| !in_before.contains(key.as_str()));

    let below_organization = |key: &str| match team_path_of(key) {
        Some(path) => {
            let below: Vec<&str> = path.iter().skip(1).map(String::as_str).collect();
            team_key(&below)
        }
        None => team_key(&[key]),
    };
    let mut moved = HashMap::new();
    let identities: [fn(&str) -> String; 2] = [below_organization, display_group_id];
    for identity in identities {
        let mut left: HashMap<String, VecDeque<&String>> = HashMap::new();
        for &key in &appeared {
            left.entry(identity(key)).or_default().push_back(key);
        }
        gone.retain(|&key| {
            let next = left.get_mut(&identity(key)).and_then(VecDeque::pop_front);
            next.is_none_or(|next| {
                moved.insert(key.clone(), next.clone());
                false
            })
        });
        let taken: HashSet<&String> = moved.values().collect();
        appeared.retain(|key| !taken.contains(key));
    }
    moved
}

/// The groups of both models. What the later one declares goes by it alone: a label that was
/// deleted there does not come back.
pub struct MergedGroups {
    pub order: Vec<String>,
    pub labels: Option<GroupLabels>,
    pub team_labels: OrderedMap<String, String>,
    moved_teams: HashMap<String, String>,
}

impl MergedGroups {
    pub fn new(before: Groups, after: Groups, axis: Option<GroupAxis>) -> Self {
        let moved_teams = pair_moved_teams(&before.teams, &after.teams);
        let declared: HashSet<&String> = after.order.iter().collect();
        let is_team_axis = axis == Some(GroupAxis::Team);
        let is_gone =
            |id: &String| !declared.contains(id) && !(is_team_axis && moved_teams.contains_key(id));
        let mut labels = after.labels;
        if let (Some(labels), Some(earlier)) = (&mut labels, before.labels) {
            for (id, label) in earlier.model.into_entries() {
                if is_gone(&id) && !labels.model.contains_key(&id) {
                    labels.model.set(id, label);
                }
            }
            for (scope, earlier) in earlier.scoped.into_entries() {
                let mut gone = earlier.into_entries();
                gone.retain(|(id, _)| is_gone(id));
                if gone.is_empty() {
                    continue;
                }
                let own = labels.scoped.or_default(scope);
                for (id, label) in gone {
                    if !own.contains_key(&id) {
                        own.set(id, label);
                    }
                }
            }
        }
        let gone = before.order.into_iter().filter(is_gone);
        let gone: Vec<String> = gone.collect();
        let mut order = after.order;
        order.extend(gone);

        let teams: HashSet<&String> = after.teams.iter().collect();
        let mut team_labels = after.team_labels;
        for (key, label) in before.team_labels.into_entries() {
            if !teams.contains(&key) && !moved_teams.contains_key(&key) {
                team_labels.set(key, label);
            }
        }
        Self {
            order,
            labels,
            team_labels,
            moved_teams,
        }
    }

    /// `mergeTeamSides()`: gives each node that is gone, by its path, back to its team.
    pub fn restore_owners(
        &self,
        owners: &mut OrderedMap<String, String>,
        before: &OrderedMap<String, String>,
        removed: &[String],
    ) {
        for path in removed {
            if let Some(former) = before.get(path)
                && !owners.contains_key(path)
            {
                let owner = self.moved_teams.get(former).unwrap_or(former);
                owners.set(path.clone(), owner.clone());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(paths: &[&[&str]]) -> Vec<String> {
        paths.iter().map(|path| team_key(path)).collect()
    }

    #[test]
    fn teams_of_a_renamed_organization_keep_their_places() {
        let before = keys(&[&["Old", "Web"], &["Old", "A"], &["Old", "A", "Web"]]);
        let after = keys(&[&["New", "A"], &["New", "A", "Web"], &["New", "Web"]]);
        let moved = pair_moved_teams(&before, &after);
        for (at, to) in [(0, 2), (1, 0), (2, 1)] {
            assert_eq!(moved[&before[at]], after[to]);
        }
    }

    #[test]
    fn a_team_moves_once_and_only_to_a_new_place() {
        let before = keys(&[&["Org", "A", "Web"], &["Org", "B", "Web"], &["Org", "Ops"]]);
        let after = keys(&[&["Org", "Web"], &["Org", "Ops"], &["Other", "Ops"]]);
        let moved = pair_moved_teams(&before, &after);
        assert_eq!(moved.len(), 1);
        assert_eq!(moved[&before[0]], after[0]);
    }
}
