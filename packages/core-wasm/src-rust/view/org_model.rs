//! The organizations of a model as tables (`types/ast.ts`), with the fields their
//! readers in Rust need.

use std::ops::Index;

use serde::{Deserialize, Serialize};

/// The place of a team or a member in [`OrgModel::nodes`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct OrgNodeAt(usize);

/// A table, so that a deep organization is no deep JSON.
#[derive(Default, Deserialize)]
pub struct OrgModel {
    pub organizations: Vec<Organization>,
    /// Every team and member: a team has both among its children, in one order.
    pub nodes: Vec<OrgNode>,
}

#[derive(Debug, Deserialize)]
pub struct Organization {
    pub id: String,
    pub label: Option<String>,
    pub teams: Vec<OrgNodeAt>,
}

/// A team or a member, with the fields of both.
#[derive(Clone, Debug, Deserialize)]
pub struct OrgNode {
    pub kind: OrgNodeKind,
    pub id: String,
    pub label: Option<String>,
    /// Of a team.
    #[serde(default)]
    pub annotations: Vec<String>,
    /// Of a team: the ends of paths of nodes, as the author wrote them.
    #[serde(default)]
    pub owns: Vec<Vec<String>>,
    pub description: Option<String>,
    /// Of a member.
    pub slack: Option<String>,
    /// Of a member.
    pub github: Option<String>,
    #[serde(default)]
    pub children: Vec<OrgNodeAt>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OrgNodeKind {
    Team,
    Member,
}

impl OrgNode {
    /// The label, or the id where the author gave none.
    pub fn name(&self) -> &str {
        self.label.as_ref().unwrap_or(&self.id)
    }
}

impl OrgNodeAt {
    /// The place after the table was put behind one with `count` nodes.
    pub fn behind(self, count: usize) -> Self {
        Self(self.0 + count)
    }
}

impl OrgModel {
    pub fn add_node(&mut self, node: OrgNode) -> OrgNodeAt {
        self.nodes.push(node);
        OrgNodeAt(self.nodes.len() - 1)
    }

    /// Puts the nodes of another model behind these, and answers how many there were.
    pub fn append(&mut self, other: OrgModel) -> usize {
        let count = self.nodes.len();
        self.nodes.extend(other.nodes.into_iter().map(|mut node| {
            for child in &mut node.children {
                *child = child.behind(count);
            }
            node
        }));
        count
    }

    /// The children of this kind.
    pub fn children_of_kind(
        &self,
        at: OrgNodeAt,
        kind: OrgNodeKind,
    ) -> impl DoubleEndedIterator<Item = OrgNodeAt> {
        let children = self[at].children.iter().copied();
        children.filter(move |&child| self[child].kind == kind)
    }

    /// `forEachTeam()`: visits every team with its path, organization first, each before
    /// the teams in it.
    pub fn for_each_team<'m>(&'m self, mut visit: impl FnMut(OrgNodeAt, &[&'m str])) {
        for organization in &self.organizations {
            let mut path = vec![&*organization.id];
            let top = organization.teams.iter().rev();
            // Each with the length of the path it is under.
            let mut open: Vec<_> = top.map(|&team| (team, 1)).collect();
            while let Some((at, depth)) = open.pop() {
                path.truncate(depth);
                path.push(&self[at].id);
                visit(at, &path);
                let teams = self.children_of_kind(at, OrgNodeKind::Team).rev();
                open.extend(teams.map(|team| (team, depth + 1)));
            }
        }
    }
}

impl Index<OrgNodeAt> for OrgModel {
    type Output = OrgNode;

    fn index(&self, at: OrgNodeAt) -> &OrgNode {
        &self.nodes[at.0]
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn reads_teams_and_members_and_visits_the_teams_in_order() {
        let org: OrgModel = serde_json::from_value(json!({
            "organizations": [
                {"id": "Acme", "label": "ACME", "teams": [0, 4]},
                {"id": "Beta", "teams": [4]}
            ],
            "nodes": [
                {"kind": "team", "id": "Web", "label": "Web team", "annotations": ["deprecated"],
                 "owns": [["Shop", "Api"], ["Log"]], "description": "d", "children": [1, 2, 3]},
                {"kind": "member", "id": "ann", "slack": "@ann", "github": "ann", "children": []},
                {"kind": "team", "id": "Ui"},
                {"kind": "team", "id": "Bff"},
                {"kind": "team", "id": "Ops"}
            ]
        }))
        .unwrap();
        let [web, ann, ui, ..] = &org.nodes[..] else {
            panic!("five nodes");
        };
        assert_eq!((web.name(), ui.name()), ("Web team", "Ui"));
        assert_eq!(
            (&web.owns[0][1], &web.annotations[0]),
            (&"Api".into(), &"deprecated".into())
        );
        assert_eq!(
            (ann.kind, ann.slack.as_deref()),
            (OrgNodeKind::Member, Some("@ann"))
        );
        assert!(ui.owns.is_empty() && ui.annotations.is_empty() && ui.description.is_none());
        let mut paths = Vec::new();
        org.for_each_team(|_, path| paths.push(path.join("/")));
        let expected = [
            "Acme/Web",
            "Acme/Web/Ui",
            "Acme/Web/Bff",
            "Acme/Ops",
            "Beta/Ops",
        ];
        assert_eq!(paths, expected);
    }
}
