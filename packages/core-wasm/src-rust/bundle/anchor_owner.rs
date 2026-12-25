//! Which node each anchor of a bundle opens (`anchor-owner.ts`).

use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::compile::findings::{Finding, Findings};
use crate::lexer::char_classes::is_ident_part;
use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::view::unassigned_system::without_unassigned_segment;

/// `sanitizeId()`: two ids may come out as one.
fn segment_of(id: &str) -> String {
    let word = |ch| {
        if is_ident_part(ch) || ch == '-' {
            ch
        } else {
            '_'
        }
    };
    id.chars().map(word).collect()
}

/// `anchorId()`. The top of a view has the id [`ROOT`].
pub fn anchor_id(view: &str, id: &str) -> String {
    format!("krs-{view}-{}", segment_of(id))
}

pub const ROOT: &str = "root";

/// Tells which of the nodes of one id the id stands for.
pub trait Names {
    fn names(&mut self, path: &[String]) -> bool;
}

/// Each of the nodes, and the one with the first page has the anchor.
pub struct EveryNode;

impl Names for EveryNode {
    fn names(&mut self, _: &[String]) -> bool {
        true
    }
}

/// The node the app opens for the id, too.
pub struct NamedNodes<'a> {
    /// `node_path_index` of the file.
    pub index: &'a OrderedMap<String, Vec<String>>,
    /// Of the ids it does not have: `system_anchor_paths()`.
    pub others: OrderedMap<String, Vec<String>>,
    /// Of the ids neither has, the first path that was asked about.
    pub first_seen: HashMap<String, String>,
}

impl Names for NamedNodes<'_> {
    fn names(&mut self, path: &[String]) -> bool {
        let Some(id) = path.last() else {
            return false;
        };
        let key = node_path_ref_id(without_unassigned_segment(path));
        match self.index.get(id).or_else(|| self.others.get(id)) {
            Some(named) => node_path_ref_id(named) == key,
            None => *self.first_seen.entry(id.clone()).or_insert(key.clone()) == key,
        }
    }
}

/// A node without a page, as its anchor opens another one.
#[derive(Debug, Serialize)]
pub struct SharedAnchor {
    severity: &'static str,
    code: &'static str,
    params: SharedAnchorParams,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SharedAnchorParams {
    node_id: String,
    anchor: String,
    /// `None` is the top of the view.
    #[serde(skip_serializing_if = "Option::is_none")]
    owner_id: Option<String>,
}

struct Holder {
    /// Of the full path: a node at the top and one of a system can have one path in the
    /// index.
    key: String,
    id: Option<String>,
}

/// The anchors of one view.
pub struct AnchorOwner {
    pub view: &'static str,
    holders: HashMap<String, Holder>,
    written: HashSet<String>,
    reported: HashSet<String>,
}

impl AnchorOwner {
    pub fn new(view: &'static str) -> Self {
        let top = Holder {
            key: String::new(),
            id: None,
        };
        Self {
            view,
            holders: [(ROOT.into(), top)].into(),
            written: HashSet::new(),
            reported: HashSet::new(),
        }
    }

    /// Takes the anchor for the node at `path`, and tells whether its page is written. To
    /// be asked in the order the pages are written: a browser opens the first of two.
    pub fn claim(
        &mut self,
        names: &mut impl Names,
        path: &[String],
        findings: &mut Findings,
    ) -> bool {
        let Some(id) = path.last().filter(|_| names.names(path)) else {
            return false;
        };
        let key = node_path_ref_id(path);
        let holder = self
            .holders
            .entry(segment_of(id))
            .or_insert_with(|| Holder {
                key: key.clone(),
                id: Some(id.clone()),
            });
        if holder.id.as_ref() != Some(id) && self.reported.insert(id.clone()) {
            findings.list.push(Finding::Anchor(SharedAnchor {
                severity: "warning",
                code: "drill-anchor-shared",
                params: SharedAnchorParams {
                    node_id: id.clone(),
                    anchor: anchor_id(self.view, id),
                    owner_id: holder.id.clone(),
                },
            }));
        }
        // Two nodes at the top with one id have one path.
        holder.key == key && self.written.insert(key)
    }

    /// Whether the anchor opens the page of this node, once all pages have claimed theirs.
    pub fn opens(&self, names: &mut impl Names, path: &[String]) -> bool {
        let is_holder = |id: &String| {
            let holder = self.holders.get(&segment_of(id));
            holder.is_some_and(|holder| holder.key == node_path_ref_id(path))
        };
        names.names(path) && path.last().is_some_and(is_holder)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn path(text: &str) -> Vec<String> {
        text.split('.').map(String::from).collect()
    }

    fn claims(paths: &[&str], names: &mut impl Names) -> (Vec<bool>, AnchorOwner, Value) {
        let mut anchors = AnchorOwner::new("system");
        let mut findings = Findings::default();
        let claims = paths.iter().map(|own| {
            let own = path(own);
            anchors.claim(names, &own, &mut findings)
        });
        let claims = claims.collect();
        (
            claims,
            anchors,
            serde_json::to_value(findings.list).unwrap(),
        )
    }

    #[test]
    fn an_anchor_is_a_word() {
        assert_eq!(anchor_id("org", "a.b c-d_é"), "krs-org-a_b_c-d_é");
    }

    #[test]
    fn the_first_of_two_ids_with_one_anchor_has_it() {
        let paths = ["S.a b", "S.a_b", "T.a_b", "S.a b"];
        let (own, anchors, found) = claims(&paths, &mut EveryNode);
        // The last is the first again, whose page is written.
        assert_eq!(own, [true, false, false, false]);
        // Each id is reported once.
        assert_eq!(found.as_array().unwrap().len(), 1);
        let params = json!({"nodeId": "a_b", "anchor": "krs-system-a_b", "ownerId": "a b"});
        assert_eq!(found[0]["params"], params);
        assert!(anchors.opens(&mut EveryNode, &path("S.a b")));
        assert!(!anchors.opens(&mut EveryNode, &path("S.a_b")));
    }

    #[test]
    fn two_nodes_with_one_id_share_it_without_a_report() {
        let (own, _, found) = claims(&["S.a", "T.a"], &mut EveryNode);
        assert_eq!((own, found), (vec![true, false], json!([])));
    }

    #[test]
    fn no_node_has_the_anchor_of_the_top() {
        let (own, _, found) = claims(&["S.root"], &mut EveryNode);
        assert_eq!(own, [false]);
        let params = json!({"nodeId": "root", "anchor": "krs-system-root"});
        assert_eq!(found[0]["params"], params);
    }

    #[test]
    fn an_id_names_the_node_of_the_index_or_else_the_first_asked_about() {
        let index = [("a".into(), path("T.a"))].into_iter().collect();
        let mut names = NamedNodes {
            index: &index,
            others: [("a", "S.a"), ("b", "T.b")]
                .map(|(id, own)| (id.into(), path(own)))
                .into_iter()
                .collect(),
            first_seen: HashMap::new(),
        };
        let mut named = |own: &str| names.names(&path(own));
        assert_eq!([named("S.a"), named("T.a")], [false, true]);
        assert_eq!([named("S.b"), named("T.b")], [false, true]);
        assert_eq!(
            [named("S.c"), named("T.c"), named("S.c")],
            [true, false, true]
        );
        assert_eq!(named("__unassigned__.d"), named("d"));
        assert!(!names.names(&[]));
    }
}
