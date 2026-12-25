//! The keys of groups and teams (`packages/core/src/types/group-key.ts`, with
//! `boundaryScopeKey` of `types/ast.ts`).

use std::collections::HashSet;

use crate::ast::{OrgNode, OrganizationBlock, TeamNode};

/// The key of the path of ids a boundary is declared at.
pub fn boundary_scope_key(path: &[&str]) -> String {
    // Writing strings as JSON cannot fail.
    serde_json::to_string(path).unwrap_or_default()
}

/// The group id of a boundary declared inside a node: another node may declare
/// one of the same name.
pub fn scoped_boundary_group_id(scope: &[&str], boundary_id: &str) -> String {
    boundary_scope_key(&[scope, &[boundary_id]].concat())
}

/// The name the author gave a group, without the path its id may carry.
pub fn display_group_id(group_id: &str) -> String {
    let name = team_path_of(group_id).and_then(|mut path| path.pop());
    name.unwrap_or_else(|| group_id.into())
}

/// The key of a team: its path, organization first. Two organizations may each have
/// a team of one id.
pub fn team_key(path: &[&str]) -> String {
    boundary_scope_key(path)
}

/// The path a [`team_key`] was made of, which is never empty; `None` for a bare id.
pub fn team_path_of(key: &str) -> Option<Vec<String>> {
    if !key.starts_with('[') {
        return None;
    }
    let path: Vec<String> = serde_json::from_str(key).ok()?;
    (!path.is_empty()).then_some(path)
}

/// Visits every team with its path, each before the teams in it.
pub fn for_each_team<'f, 't>(
    organizations: &'f [OrganizationBlock<'t>],
    mut visit: impl FnMut(&'f TeamNode<'t>, &[&'f str]),
) {
    fn walk<'f, 't>(
        team: &'f TeamNode<'t>,
        path: &mut Vec<&'f str>,
        visit: &mut impl FnMut(&'f TeamNode<'t>, &[&'f str]),
    ) {
        path.push(team.id);
        visit(team, path);
        for child in &team.children {
            if let OrgNode::Team(team) = child {
                walk(team, path, visit);
            }
        }
        path.pop();
    }
    for organization in organizations {
        let mut path = vec![organization.id];
        for team in &organization.teams {
            walk(team, &mut path, &mut visit);
        }
    }
}

/// Whether the set has the team of `key`, by the key or by its bare id. An id that
/// reads as a key itself counts by its own key only.
pub fn names_team(set: &HashSet<String>, key: &str) -> bool {
    let id = display_group_id(key);
    set.contains(key) || (team_path_of(&id).is_none() && set.contains(&id))
}

/// `collapsedTeamKeys()`: what a viewer folded, and the keys of the `declared` teams it
/// names by a bare id.
pub fn collapsed_team_keys(collapsed: Vec<String>, declared: &[String]) -> Vec<String> {
    let mut known: HashSet<String> = collapsed.iter().cloned().collect();
    let named = declared.iter().filter(|key| names_team(&known, key));
    let named: Vec<String> = named.cloned().collect();
    let mut keys = collapsed;
    keys.extend(named.into_iter().filter(|key| known.insert(key.clone())));
    keys
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scoped_group_is_shown_by_its_name() {
        let id = scoped_boundary_group_id(&["Shop", "Api"], "pci");
        assert_eq!(id, r#"["Shop","Api","pci"]"#);
        assert_eq!(display_group_id(&id), "pci");
        for plain in ["pci", "[1]", "[]", "[pci"] {
            assert_eq!(display_group_id(plain), plain);
            assert_eq!(team_path_of(plain), None);
        }
    }

    #[test]
    fn a_bare_id_folds_every_team_that_has_it() {
        let [a, b, other] = [["A", "T"], ["B", "T"], ["B", "U"]].map(|path| team_key(&path));
        let declared = [a.clone(), b.clone(), other];
        let folded = collapsed_team_keys(vec![b.clone(), "T".into()], &declared);
        assert_eq!(folded, [b, "T".into(), a]);
    }

    #[test]
    fn a_set_names_a_team_by_its_key_or_its_id() {
        let set = |name: &str| HashSet::from([name.to_string()]);
        let key = team_key(&["A", "T"]);
        assert!(names_team(&set(&key), &key));
        assert!(names_team(&set("T"), &key));
        assert!(!names_team(&set(&key), &team_key(&["B", "T"])));
        // A team whose id is spelled like the key of another one.
        let spelled = team_key(&["B", &key]);
        assert!(!names_team(&set(&key), &spelled));
        assert!(names_team(&set(&spelled), &spelled));
    }
}
