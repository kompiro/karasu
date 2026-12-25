//! The pages of a model as far as the way down goes through them (`DrillDownCallbacks` of
//! `all-layers-svg.ts`).

use std::collections::HashMap;
use std::rc::Rc;

use super::model::{Model, NodeAt};
use super::org_model::{OrgModel, OrgNodeAt, Organization};
use super::org_view_extract::extract_org_view;
use super::view_extract::ViewExtractor;

/// A card that may have a page of its own.
#[derive(Clone)]
pub struct DrillChild {
    pub id: String,
    /// The label, or the id where the author gave none.
    pub name: String,
    pub path: Vec<String>,
    pub has_children: bool,
    /// The name of the system or the organization it is in, on a page that shows several.
    pub scope: Option<String>,
}

#[derive(Default)]
pub struct Level {
    pub has_content: bool,
    pub children: Vec<DrillChild>,
}

pub trait Levels {
    fn at(&mut self, path: &[String]) -> Rc<Level>;

    /// The cards that open a page with something on it.
    fn drillable<'l>(&mut self, level: &'l Level) -> Vec<&'l DrillChild> {
        let children = level.children.iter();
        children
            .filter(|child| child.has_children && self.at(&child.path).has_content)
            .collect()
    }
}

fn joined(around: &[String], id: &str) -> Vec<String> {
    let mut path = around.to_vec();
    path.push(id.into());
    path
}

/// The pages of the system view. What a page shows is not kept, only where it leads.
pub struct SystemLevels {
    pub extractor: ViewExtractor,
    known: HashMap<Vec<String>, Rc<Level>>,
}

impl SystemLevels {
    pub fn new(extractor: ViewExtractor) -> Self {
        Self {
            extractor,
            known: HashMap::new(),
        }
    }
}

fn node_child(model: &Model, at: NodeAt, around: &[String], scope: Option<&str>) -> DrillChild {
    let node = &model[at];
    DrillChild {
        id: node.id.clone(),
        name: node.name().into(),
        path: joined(around, &node.id),
        has_children: !node.children.is_empty(),
        scope: scope.map(String::from),
    }
}

impl Levels for SystemLevels {
    /// With `systemDrillChildren()`.
    fn at(&mut self, path: &[String]) -> Rc<Level> {
        if let Some(known) = self.known.get(path) {
            return Rc::clone(known);
        }
        let slice = self.extractor.page(path, &[]);
        let model = &self.extractor.model;
        let children = if path.is_empty() {
            let systems = slice.systems.iter().map(|&at| &model[at]);
            let of_system = systems.flat_map(|system| {
                let around = std::slice::from_ref(&system.id);
                let cards = system.children.iter();
                cards.map(|&at| node_child(model, at, around, Some(system.name())))
            });
            of_system.collect()
        } else {
            let cards = slice.child_nodes.iter();
            cards.map(|&at| node_child(model, at, path, None)).collect()
        };
        let level = Rc::new(Level {
            has_content: !slice.child_nodes.is_empty() || !slice.systems.is_empty(),
            children,
        });
        self.known.insert(path.to_vec(), Rc::clone(&level));
        level
    }
}

/// The pages of the organization view.
pub struct OrgLevels<'o>(pub &'o OrgModel);

/// The name of the first organization with this id.
fn organization_name<'o>(organizations: &'o [Organization], id: &'o str) -> &'o str {
    let own = organizations.iter().find(|own| own.id == id);
    own.and_then(|own| own.label.as_deref()).unwrap_or(id)
}

impl Levels for OrgLevels<'_> {
    /// With `orgDrillChildren()`.
    fn at(&mut self, path: &[String]) -> Rc<Level> {
        let org = self.0;
        let slice = extract_org_view(org, path);
        let child = |&team: &OrgNodeAt| {
            let node = &org[team];
            let own = slice.team_paths.get(&team).cloned();
            let own = own.unwrap_or_else(|| joined(path, &node.id));
            let scope = own.first().filter(|_| path.is_empty());
            DrillChild {
                id: node.id.clone(),
                name: node.label.as_ref().unwrap_or(&node.id).clone(),
                has_children: !node.children.is_empty(),
                scope: scope.map(|id| organization_name(&org.organizations, id).into()),
                path: own,
            }
        };
        Rc::new(Level {
            has_content: slice.focused_team.is_some() || !slice.teams.is_empty(),
            children: slice.teams.iter().map(child).collect(),
        })
    }
}
