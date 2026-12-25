//! Two pages of the organization view in one (`diff/org-view-diff.ts`).

use std::collections::{HashMap, HashSet, VecDeque};

use super::states::{DiffState, EdgeDiff, NodeDiff, edge_states, node_states, text_change};
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::render::layout_options::{NodeChanges, NodeDiffMeta};
use crate::render::org_card::{DiffStates, owns_edge_key};
use crate::view::org_model::{OrgModel, OrgNode, OrgNodeAt, OrgNodeKind};
use crate::view::org_view_extract::{
    OrgViewSlice, TeamChain, extract_org_view, resolve_team_chain,
};

/// The states of the teams and members by their id, and of what the teams own by
/// [`owns_edge_key`].
#[derive(Default)]
pub struct OrgDiff {
    pub nodes: NodeDiff,
    pub edges: EdgeDiff,
}

pub struct DiffedOrgView {
    pub slice: OrgViewSlice,
    pub diff: OrgDiff,
    /// Of each team of the top alone: two organizations may each have a team of one id.
    pub by_team: OrderedMap<OrgNodeAt, DiffStates>,
    /// Where the focused team was, if it is on both sides.
    pub before_focused_path: Option<Vec<String>>,
}

impl OrgDiff {
    pub fn states(&self) -> DiffStates {
        DiffStates {
            node_diff_state: Some(node_states(&self.nodes)),
            edge_diff_state: Some(edge_states(&self.edges)),
        }
    }

    /// Nothing for a member, which owns nothing.
    fn mark_owned(&mut self, team: &OrgNode, state: DiffState) {
        if team.kind != OrgNodeKind::Team {
            return;
        }
        for reference in &team.owns {
            let key = owns_edge_key(&team.id, &node_path_ref_id(reference));
            self.edges.set(key, state.into());
        }
    }

    /// `setDescriptiveStateForTeam()`: gives a team or a member and all in it one state.
    fn mark_all(&mut self, org: &OrgModel, root: OrgNodeAt, state: DiffState) {
        let mut open = vec![root];
        while let Some(at) = open.pop() {
            let node = &org[at];
            self.nodes.set(node.id.clone(), state.into());
            self.mark_owned(node, state);
            if node.kind == OrgNodeKind::Team {
                open.extend(node.children.iter().rev());
            }
        }
    }

    /// `diffOwns()`: what either team owns, and whether that differs.
    fn merge_owned(&mut self, before: &OrgNode, after: &OrgNode) -> (Vec<Vec<String>>, bool) {
        let ids = |team: &OrgNode| -> Vec<String> {
            team.owns
                .iter()
                .map(|path| node_path_ref_id(path))
                .collect()
        };
        let (earlier, later) = (ids(before), ids(after));
        let [in_before, in_after] =
            [&earlier, &later].map(|ids| ids.iter().collect::<HashSet<_>>());
        let mut is_changed = false;
        for id in &later {
            let state = match in_before.contains(id) {
                true => DiffState::Unchanged,
                false => DiffState::Added,
            };
            is_changed |= state == DiffState::Added;
            self.edges.set(owns_edge_key(&after.id, id), state.into());
        }
        let mut merged = after.owns.clone();
        for (id, path) in earlier.iter().zip(&before.owns) {
            if !in_after.contains(id) {
                let key = owns_edge_key(&after.id, id);
                self.edges.set(key, DiffState::Removed.into());
                is_changed = true;
                merged.push(path.clone());
            }
        }
        (merged, is_changed)
    }
}

fn text_changes(before: &OrgNode, after: &OrgNode) -> Option<NodeChanges> {
    let changes = NodeChanges {
        label: text_change(&before.label, &after.label),
        description: text_change(&before.description, &after.description),
        annotations: None,
    };
    (changes != NodeChanges::default()).then_some(changes)
}

fn changed_if(is_changed: bool, changes: Option<NodeChanges>) -> NodeDiffMeta {
    let state = match is_changed {
        true => DiffState::Changed,
        false => DiffState::Unchanged,
    };
    NodeDiffMeta::with_changes(state, changes)
}

/// What becomes of a team or a member in the merged team.
enum Child {
    /// Only one side has it.
    Marked(OrgNodeAt, DiffState),
    /// Both have it.
    Paired(OrgNodeAt, OrgNodeAt),
}

/// A team that is being merged, with what of its children is still to come.
struct OpenTeam {
    merged: OrgNode,
    changes: Option<NodeChanges>,
    is_changed: bool,
    /// The next one last.
    left: Vec<Child>,
}

impl OpenTeam {
    fn new(org: &OrgModel, before: OrgNodeAt, after: OrgNodeAt, diff: &mut OrgDiff) -> Self {
        let (before, after) = (&org[before], &org[after]);
        let (owns, is_other) = diff.merge_owned(before, after);
        let id_of = |at: OrgNodeAt| &*org[at].id;
        let earlier = before.children.iter().map(|&at| (id_of(at), at));
        let earlier: HashMap<&str, OrgNodeAt> = earlier.collect();
        let later: HashSet<&str> = after.children.iter().map(|&at| id_of(at)).collect();
        let kept = after
            .children
            .iter()
            .map(|&at| match earlier.get(id_of(at)) {
                Some(&previous) => Child::Paired(previous, at),
                None => Child::Marked(at, DiffState::Added),
            });
        let gone = before.children.iter().copied();
        let gone = gone.filter(|&at| !later.contains(id_of(at)));
        let gone = gone.map(|at| Child::Marked(at, DiffState::Removed));
        let mut left: Vec<Child> = kept.chain(gone).collect();
        left.reverse();
        let changes = text_changes(before, after);
        Self {
            is_changed: is_other || changes.is_some(),
            changes,
            left,
            merged: OrgNode {
                owns,
                children: Vec::new(),
                ..after.clone()
            },
        }
    }
}

/// `mergeTeam()` and `mergeChildren()`: a team with all that either side has in it.
fn merge_team(
    org: &mut OrgModel,
    before: OrgNodeAt,
    after: OrgNodeAt,
    diff: &mut OrgDiff,
) -> OrgNodeAt {
    let mut team = OpenTeam::new(org, before, after, diff);
    let mut around = Vec::new();
    loop {
        match team.left.pop() {
            Some(Child::Marked(at, state)) => {
                diff.mark_all(org, at, state);
                team.merged.children.push(at);
            }
            Some(Child::Paired(previous, at)) => {
                let (earlier, later) = (&org[previous], &org[at]);
                match (earlier.kind, later.kind) {
                    (OrgNodeKind::Team, OrgNodeKind::Team) => {
                        let inner = OpenTeam::new(org, previous, at, diff);
                        around.push(std::mem::replace(&mut team, inner));
                        continue;
                    }
                    (OrgNodeKind::Member, OrgNodeKind::Member) => {
                        let changes = text_changes(earlier, later);
                        let meta = changed_if(changes.is_some(), changes);
                        diff.nodes.set(later.id.clone(), meta);
                    }
                    // A team that became a member, or the other way round. What is in the
                    // team has no state.
                    _ => {
                        diff.mark_owned(earlier, DiffState::Removed);
                        diff.mark_owned(later, DiffState::Added);
                        diff.nodes.set(later.id.clone(), changed_if(true, None));
                    }
                }
                team.merged.children.push(at);
            }
            None => {
                let meta = changed_if(team.is_changed, team.changes);
                diff.nodes.set(team.merged.id.clone(), meta);
                let merged = org.add_node(team.merged);
                let Some(outer) = around.pop() else {
                    return merged;
                };
                team = outer;
                team.merged.children.push(merged);
            }
        }
    }
}

type Page<'a> = (&'a OrgModel, &'a OrgViewSlice);

/// `teamKey()` of the core: a team of the top by its organization and its id.
fn path_id_of((org, slice): Page, team: OrgNodeAt) -> String {
    let path = slice.team_paths.get(&team);
    path.map_or_else(
        || node_path_ref_id(&[&org[team].id]),
        |path| node_path_ref_id(path),
    )
}

/// `pairTopLevelTeams()`: the earlier team for each later one: that at its path, or else one
/// of its id which is at the path of no other.
fn pair_top_level_teams(before: Page, after: Page) -> OrderedMap<OrgNodeAt, OrgNodeAt> {
    let mut left = OrderedMap::<OrgNodeAt, ()>::default();
    for &team in &before.1.teams {
        left.set(team, ());
    }
    let mut left: Vec<OrgNodeAt> = left.into_entries().into_iter().map(|own| own.0).collect();
    let mut pairs: OrderedMap<OrgNodeAt, OrgNodeAt> = OrderedMap::default();
    let id_of = |(org, _): Page, team: OrgNodeAt| org[team].id.clone();
    let names: [fn(Page, OrgNodeAt) -> String; 2] = [path_id_of, id_of];
    for name_of in names {
        let mut named: HashMap<String, VecDeque<OrgNodeAt>> = HashMap::new();
        for &team in &left {
            let own = named.entry(name_of(before, team)).or_default();
            own.push_back(team);
        }
        for &team in &after.1.teams {
            if pairs.contains_key(&team) {
                continue;
            }
            let previous = named.get_mut(&name_of(after, team));
            if let Some(previous) = previous.and_then(VecDeque::pop_front) {
                pairs.set(team, previous);
            }
        }
        let paired: HashSet<OrgNodeAt> = pairs.values().copied().collect();
        left.retain(|team| !paired.contains(team));
    }
    pairs
}

/// `orgDiffPaths()`: where each side has the team that `path` names on the other: they
/// differ if its organization does. The root, where a side has no such team.
fn paths_on_sides(before: &OrgModel, after: &OrgModel, path: &[String]) -> [Vec<String>; 2] {
    // Only a path that is read as one from an organization on counts.
    let find = |org| {
        let found = resolve_team_chain(org, path);
        found.filter(|found| found.teams.len() < path.len())
    };
    let own = || path.to_vec();
    let (named, is_in_after) = match (find(before), find(after)) {
        (None, Some(named)) => (named, true),
        (Some(named), None) => (named, false),
        _ => return [own(), own()],
    };
    let TeamChain { path: named, .. } = named;
    let (top, below) = named.split_at(named.len().min(2));
    let top = node_path_ref_id(top);

    let [slice_before, slice_after] = [before, after].map(|org| extract_org_view(org, &[]));
    let (before, after) = ((before, &slice_before), (after, &slice_after));
    let pairs = pair_top_level_teams(before, after);
    let mut pairs = pairs.entries().iter();
    let other = match is_in_after {
        true => pairs
            .find(|(team, _)| path_id_of(after, *team) == top)
            .and_then(|(_, previous)| slice_before.team_paths.get(previous)),
        false => pairs
            .find(|(_, previous)| path_id_of(before, *previous) == top)
            .and_then(|(team, _)| slice_after.team_paths.get(team)),
    };
    let other = other.map_or_else(Vec::new, |around| [around, below].concat());
    match is_in_after {
        true => [other, own()],
        false => [own(), other],
    }
}

/// `mergeTopLevelTeams()`.
fn merge_top_level(org: &mut OrgModel, before: OrgViewSlice, after: OrgViewSlice) -> DiffedOrgView {
    let pairs = pair_top_level_teams((org, &before), (org, &after));
    let paired: HashSet<OrgNodeAt> = pairs.values().copied().collect();
    let kept = after.teams.iter().map(|&team| (&after, team));
    let gone = before.teams.iter().filter(|team| !paired.contains(team));
    let mut diff = OrgDiff::default();
    let mut by_team = OrderedMap::default();
    let mut team_paths = OrderedMap::default();
    let gone = gone.map(|&team| (&before, team));
    for (is_gone, (side, team)) in kept
        .map(|own| (false, own))
        .chain(gone.map(|own| (true, own)))
    {
        let mut own = OrgDiff::default();
        let merged = match pairs.get(&team).filter(|_| !is_gone) {
            Some(&previous) => merge_team(org, previous, team, &mut own),
            None => {
                let state = match is_gone {
                    true => DiffState::Removed,
                    false => DiffState::Added,
                };
                own.mark_all(org, team, state);
                team
            }
        };
        by_team.set(merged, own.states());
        if let Some(path) = side.team_paths.get(&team) {
            team_paths.set(merged, path.clone());
        }
        for (id, meta) in own.nodes.into_entries() {
            diff.nodes.set(id, meta);
        }
        for (key, meta) in own.edges.into_entries() {
            diff.edges.set(key, meta);
        }
    }
    DiffedOrgView {
        slice: OrgViewSlice {
            teams: by_team.entries().iter().map(|&(team, _)| team).collect(),
            team_paths,
            ..OrgViewSlice::default()
        },
        diff,
        by_team,
        before_focused_path: None,
    }
}

/// `childTeamPaths()`: below the later path of the focused team where the later side has the
/// team, else below the earlier one.
fn paths_of_children(
    org: &OrgModel,
    teams: &[OrgNodeAt],
    sides: [&OrgViewSlice; 2],
) -> OrderedMap<OrgNodeAt, Vec<String>> {
    let by_id = sides.map(|side| {
        let mut paths: HashMap<&str, Option<&Vec<String>>> = HashMap::new();
        for team in &side.teams {
            let path = side.team_paths.get(team);
            paths.entry(&org[*team].id).or_insert(path);
        }
        paths
    });
    let path_of = |team: OrgNodeAt| {
        let mut sides = by_id.iter();
        sides.find_map(|paths| paths.get(&*org[team].id).copied().flatten())
    };
    let paths = teams.iter().filter_map(|&team| {
        let path = path_of(team)?;
        Some((team, path.clone()))
    });
    paths.collect()
}

/// `diffOrgViewSlices()`, for two slices of one table.
fn diff_org_slices(org: &mut OrgModel, before: OrgViewSlice, after: OrgViewSlice) -> DiffedOrgView {
    let mut diff = OrgDiff::default();
    let (focused, state) = match (before.focused_team, after.focused_team) {
        (None, None) => return merge_top_level(org, before, after),
        (Some(earlier), Some(later)) if org[earlier].id == org[later].id => {
            let merged = merge_team(org, earlier, later, &mut diff);
            let teams: Vec<_> = org.children_of_kind(merged, OrgNodeKind::Team).collect();
            let team_paths = paths_of_children(org, &teams, [&after, &before]);
            return DiffedOrgView {
                slice: OrgViewSlice {
                    teams,
                    focused_team: Some(merged),
                    team_paths,
                    ..after
                },
                diff,
                by_team: OrderedMap::default(),
                before_focused_path: before.focused_path,
            };
        }
        (_, Some(team)) => (team, DiffState::Added),
        (Some(team), None) => (team, DiffState::Removed),
    };
    diff.mark_all(org, focused, state);
    DiffedOrgView {
        slice: match state {
            DiffState::Added => after,
            _ => before,
        },
        diff,
        by_team: OrderedMap::default(),
        before_focused_path: None,
    }
}

/// `diffOrgViews()`: the page of `path`, with what either side has on it. The nodes of
/// `before` are behind those of `after` then, and the merged teams behind both.
pub fn diff_org_views(before: OrgModel, after: &mut OrgModel, path: &[String]) -> DiffedOrgView {
    let paths = paths_on_sides(&before, after, path);
    let earlier = extract_org_view(&before, &paths[0]);
    let later = extract_org_view(after, &paths[1]);
    let count = after.append(before);
    diff_org_slices(after, earlier.behind(count), later)
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    #[test]
    fn a_deep_organization_does_not_fill_the_stack() {
        const DEPTH: usize = 50_000;
        let side = || -> OrgModel {
            let nodes = (0..DEPTH).map(|at| {
                let children: Vec<usize> = (at + 1..DEPTH).take(1).collect();
                json!({"kind": "team", "id": format!("t{at}"), "children": children})
            });
            let nodes: Vec<Value> = nodes.collect();
            let organizations = json!([{"id": "O", "teams": [0]}]);
            let org = json!({"organizations": organizations, "nodes": nodes});
            serde_json::from_value(org).unwrap()
        };
        let diffed = diff_org_views(side(), &mut side(), &[]);
        assert_eq!(diffed.diff.nodes.entries().len(), DEPTH);
    }
}
