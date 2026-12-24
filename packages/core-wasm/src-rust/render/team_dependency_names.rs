//! What the graph calls each team (`view/team-dependency-names.ts`).

use super::team_dependency_graph::Team;
use crate::formatter::quote_id::push_quoted_id;
use crate::parser::node_path::{node_path_ref_id, parse_node_path_ref_id};

pub struct TeamDisplayName {
    pub full: String,
    /// The label or the id alone.
    pub name: String,
    /// The team's path, where `full` has it.
    pub path: Option<String>,
}

/// A path as a name has it. A segment with a parenthesis is quoted: the path may
/// stand in parentheses itself.
fn path_text(segments: &[String]) -> String {
    let segments = segments.iter().map(|segment| {
        if !segment.contains(['(', ')']) {
            return node_path_ref_id(&[segment]);
        }
        let mut quoted = String::new();
        push_quoted_id(&mut quoted, segment);
        quoted
    });
    segments.collect::<Vec<_>>().join(".")
}

/// The name of each team: its label, or its id. The path is written too where
/// another team has the same id and name, or where the name reads like another team
/// written with its path.
pub fn team_display_names(teams: &[Team]) -> Vec<TeamDisplayName> {
    struct Known<'a> {
        id: &'a str,
        name: &'a str,
        path: String,
        with_path: String,
    }
    let known = teams.iter().map(|Team { id, label, path }| {
        let path = path_text(&parse_node_path_ref_id(path));
        let with_path = match label {
            Some(label) => format!("{label} ({path})"),
            None => path.clone(),
        };
        Known {
            id,
            name: label.as_ref().unwrap_or(id),
            path,
            with_path,
        }
    });
    let known: Vec<Known> = known.collect();
    let is_taken = |at: usize| {
        let Known { id, name, .. } = known[at];
        // A label that is the team's own path is no one else's.
        let mut others = known.iter().enumerate().filter(|&(other, _)| other != at);
        others.any(|(_, other)| {
            (other.id, other.name) == (id, name) || other.path == name || other.with_path == name
        })
    };
    let names = known.iter().enumerate().map(|(at, team)| {
        let name = team.name.to_string();
        match is_taken(at) {
            true => TeamDisplayName {
                full: team.with_path.clone(),
                name,
                path: Some(team.path.clone()),
            },
            false => TeamDisplayName {
                full: name.clone(),
                name,
                path: None,
            },
        }
    });
    names.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(teams: &[(&str, Option<&str>, &str)]) -> Vec<String> {
        let teams = teams.iter().map(|&(id, label, path)| Team {
            id: id.into(),
            label: label.map(String::from),
            path: path.into(),
        });
        let names = team_display_names(&teams.collect::<Vec<_>>());
        names.into_iter().map(|name| name.full).collect()
    }

    #[test]
    fn a_team_is_called_by_its_path_where_its_name_does_not_tell_it() {
        let teams = [
            ("T", None, "A.T"),
            ("T", None, "B.T"),
            ("T", Some("Web"), "C.T"),
        ];
        assert_eq!(names(&teams), ["A.T", "B.T", "Web"]);
        let labelled = [("T", Some("Web"), "A.T"), ("T", Some("Web"), "B.T")];
        assert_eq!(names(&labelled), ["Web (A.T)", "Web (B.T)"]);
        // A label that reads like the path of another team, and one that is its own.
        let lookalikes = [("U", Some("A.T"), "B.U"), ("T", Some("A.T"), "A.T")];
        assert_eq!(names(&lookalikes), ["A.T (B.U)", "A.T"]);
    }

    #[test]
    fn a_parenthesis_in_a_path_is_quoted() {
        assert_eq!(path_text(&["A".into(), "X (B".into()]), r#"A."X (B""#);
        assert_eq!(path_text(&["A.B".into(), "C".into()]), r#""A.B".C"#);
    }
}
