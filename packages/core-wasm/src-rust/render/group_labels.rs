//! The names of teams and boundaries (`group-labels.ts`, and the group ids of
//! `types/ast.ts`).

use super::layout_options::GroupLabels;
use crate::ordered_map::OrderedMap;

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

/// The name the author gave a group, without the scope its id may carry.
pub fn display_group_id(group_id: &str) -> String {
    let path = match group_id.starts_with('[') {
        true => serde_json::from_str::<Vec<String>>(group_id).ok(),
        false => None,
    };
    let name = path.and_then(|mut path| path.pop());
    name.unwrap_or_else(|| group_id.into())
}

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
        }
    }
}
