//! What the view of an organization shows (`view/org-view-extract.ts`).

use serde::{Deserialize, Serialize};

use super::org_model::{OrgModel, OrgNodeAt, OrgNodeKind, Organization};
use crate::ordered_map::OrderedMap;

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrgViewSlice {
    /// The teams of the top, or those in the focused one.
    pub teams: Vec<OrgNodeAt>,
    pub focused_team: Option<OrgNodeAt>,
    /// The teams around the focused one that the path names.
    #[serde(default)]
    pub ancestor_chain: Vec<OrgNodeAt>,
    /// The full path of the focused team, organization first. A slice that was built by
    /// hand may have none, and no `team_paths`.
    pub focused_path: Option<Vec<String>>,
    /// The full path of each of `teams`: two may have one id.
    #[serde(default)]
    pub team_paths: OrderedMap<OrgNodeAt, Vec<String>>,
}

impl OrgViewSlice {
    /// The slice after its model was put behind one with `count` nodes.
    pub fn behind(mut self, count: usize) -> Self {
        let places = [&mut self.teams, &mut self.ancestor_chain];
        let places = places.into_iter().flatten().chain(&mut self.focused_team);
        places.for_each(|at| *at = at.behind(count));
        let paths = self.team_paths.into_entries().into_iter();
        self.team_paths = paths.map(|(at, path)| (at.behind(count), path)).collect();
        self
    }

    /// The teams and members that have a card.
    pub fn cards<'o>(&'o self, org: &'o OrgModel) -> &'o [OrgNodeAt] {
        match self.focused_team {
            Some(team) => &org[team].children,
            None => &self.teams,
        }
    }

    /// The full path of one of the cards.
    pub fn path_of(&self, org: &OrgModel, card: OrgNodeAt) -> Option<Vec<String>> {
        match org[card].kind {
            OrgNodeKind::Team => self.team_paths.get(&card).cloned(),
            OrgNodeKind::Member => Some(path_in(self.focused_path.as_deref()?, &org[card].id)),
        }
    }
}

fn path_in(around: &[String], id: &str) -> Vec<String> {
    let mut path = around.to_vec();
    path.push(id.into());
    path
}

pub struct TeamChain {
    /// The teams the path names, the focused one last.
    pub teams: Vec<OrgNodeAt>,
    /// The full path of the focused one.
    pub path: Vec<String>,
}

fn team_named(org: &OrgModel, teams: &[OrgNodeAt], id: &str) -> Option<OrgNodeAt> {
    teams.iter().copied().find(|&team| org[team].id == id)
}

/// The first team with this id among `teams` and all in them.
fn find_team(org: &OrgModel, teams: &[OrgNodeAt], id: &str) -> Option<OrgNodeAt> {
    let mut open: Vec<_> = teams.iter().rev().copied().collect();
    while let Some(team) = open.pop() {
        if org[team].id == id {
            return Some(team);
        }
        open.extend(org.children_of_kind(team, OrgNodeKind::Team).rev());
    }
    None
}

fn teams_in(org: &OrgModel, team: OrgNodeAt) -> Vec<OrgNodeAt> {
    org.children_of_kind(team, OrgNodeKind::Team).collect()
}

/// The teams `ids` names, each right in the one before.
fn walk_teams(org: &OrgModel, top: &Organization, ids: &[String]) -> Option<Vec<OrgNodeAt>> {
    let mut teams = Vec::new();
    let mut candidates = top.teams.clone();
    for id in ids {
        let team = team_named(org, &candidates, id)?;
        teams.push(team);
        candidates = teams_in(org, team);
    }
    Some(teams)
}

/// `resolveTeamChain()`. A path whose first id is that of an organization starts with it. In
/// any other each id is that of a team right in the one before, or else of one deeper in it.
pub fn resolve_team_chain(org: &OrgModel, path: &[String]) -> Option<TeamChain> {
    if let [first, below @ ..] = path
        && !below.is_empty()
    {
        let mut named = org.organizations.iter().filter(|own| own.id == *first);
        if named.clone().next().is_some() {
            let teams = named.find_map(|own| walk_teams(org, own, below))?;
            let path = path.to_vec();
            return Some(TeamChain { teams, path });
        }
    }

    let mut teams = Vec::new();
    let mut candidates = all_teams(org);
    for id in path {
        let team = team_named(org, &candidates, id).or_else(|| find_team(org, &candidates, id))?;
        teams.push(team);
        candidates = teams_in(org, team);
    }
    let focused = *teams.last()?;
    let mut full_path = None;
    org.for_each_team(|team, path| {
        if team == focused && full_path.is_none() {
            full_path = Some(path.iter().map(|&id| id.into()).collect());
        }
    });
    full_path.map(|path| TeamChain { teams, path })
}

fn all_teams(org: &OrgModel) -> Vec<OrgNodeAt> {
    let teams = org.organizations.iter().flat_map(|own| &own.teams);
    teams.copied().collect()
}

/// `extractOrgView()`: the team at `path`, or all organizations where it names none.
pub fn extract_org_view(org: &OrgModel, path: &[String]) -> OrgViewSlice {
    let Some(TeamChain { mut teams, path }) = resolve_team_chain(org, path) else {
        let paths = org.organizations.iter().flat_map(|own| {
            let around = std::slice::from_ref(&own.id);
            let teams = own.teams.iter();
            teams.map(|&team| (team, path_in(around, &org[team].id)))
        });
        return OrgViewSlice {
            teams: all_teams(org),
            team_paths: paths.collect(),
            ..OrgViewSlice::default()
        };
    };
    let focused_team = teams.pop();
    let shown = focused_team.map_or_else(Vec::new, |team| teams_in(org, team));
    let paths = shown
        .iter()
        .map(|&team| (team, path_in(&path, &org[team].id)));
    OrgViewSlice {
        team_paths: paths.collect(),
        teams: shown,
        focused_team,
        ancestor_chain: teams,
        focused_path: Some(path),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// `Acme` twice, and `Beta`; there is a `Web` in `Ops` and one right in `Beta`.
    fn org() -> OrgModel {
        serde_json::from_value(json!({
            "organizations": [
                {"id": "Acme", "teams": [0]},
                {"id": "Acme", "teams": [3]},
                {"id": "Beta", "teams": [4]}
            ],
            "nodes": [
                {"kind": "team", "id": "Ops", "children": [1, 2]},
                {"kind": "member", "id": "ann"},
                {"kind": "team", "id": "Web"},
                {"kind": "team", "id": "Data"},
                {"kind": "team", "id": "Web", "children": [5]},
                {"kind": "team", "id": "Ui"}
            ]
        }))
        .unwrap()
    }

    /// The full path of the team, and how many are named around it.
    fn focused(path: &[&str]) -> Option<(String, usize)> {
        let path: Vec<String> = path.iter().map(|&id| id.into()).collect();
        let slice = extract_org_view(&org(), &path);
        let focused = slice.focused_path.map(|path| path.join("/"));
        assert_eq!(focused.is_some(), slice.focused_team.is_some());
        focused.map(|path| (path, slice.ancestor_chain.len()))
    }

    #[test]
    fn a_path_with_an_organization_stays_in_it() {
        assert_eq!(
            focused(&["Acme", "Ops", "Web"]),
            Some(("Acme/Ops/Web".into(), 1))
        );
        assert_eq!(focused(&["Acme", "Data"]), Some(("Acme/Data".into(), 0)));
        assert_eq!(
            focused(&["Beta", "Web", "Ui"]),
            Some(("Beta/Web/Ui".into(), 1))
        );
        // Not that of Beta, and not one deeper.
        assert_eq!(focused(&["Acme", "Web"]), None);
        assert_eq!(focused(&["Acme"]), None);
    }

    #[test]
    fn a_path_without_an_organization_takes_the_nearest_team() {
        // One of the top before one in the first of the top.
        assert_eq!(focused(&["Web"]), Some(("Beta/Web".into(), 0)));
        assert_eq!(focused(&["Ops", "Web"]), Some(("Acme/Ops/Web".into(), 1)));
        assert_eq!(focused(&["Ui"]), Some(("Beta/Web/Ui".into(), 0)));
        assert_eq!(focused(&["ann"]), None);
        assert_eq!(focused(&[]), None);
    }

    #[test]
    fn cards_have_the_path_of_their_place() {
        let org = org();
        let paths = |slice: &OrgViewSlice| -> Vec<String> {
            let cards = slice.cards(&org).iter();
            let paths = cards.map(|&card| slice.path_of(&org, card).unwrap().join("/"));
            paths.collect()
        };
        let top = extract_org_view(&org, &[]);
        assert_eq!(paths(&top), ["Acme/Ops", "Acme/Data", "Beta/Web"]);
        let ops = extract_org_view(&org, &["Ops".into()]);
        assert_eq!(paths(&ops), ["Acme/Ops/ann", "Acme/Ops/Web"]);
        assert_eq!(ops.teams.len(), 1);
    }
}
