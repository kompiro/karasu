//! The annotations a node takes from the service it is in
//! (`resolver/inherited-annotations.ts`).

use std::collections::HashMap;

use crate::view::model::{Model, NodeAt};

/// The inherited annotations by the id of the node.
pub type InheritedAnnotations<'a> = HashMap<&'a str, &'a [String]>;

/// A node without annotations has those of the nearest node around it that has
/// some. A system hands none down.
pub fn build_inherited_annotations<'a>(
    model: &'a Model,
    roots: impl Iterator<Item = NodeAt>,
) -> InheritedAnnotations<'a> {
    let mut inherited = InheritedAnnotations::new();
    for root in roots {
        let node = &model[root];
        match node.kind.as_str() {
            "system" => {
                for &child in &node.children {
                    walk_root_child(model, child, &mut inherited);
                }
            }
            "service" => walk_service(model, root, &mut inherited),
            _ => walk(model, root, &[], &mut inherited),
        }
    }
    inherited
}

fn walk_root_child<'a>(model: &'a Model, at: NodeAt, inherited: &mut InheritedAnnotations<'a>) {
    match model[at].kind.as_str() {
        "service" => walk_service(model, at, inherited),
        _ => walk(model, at, &[], inherited),
    }
}

fn walk_service<'a>(model: &'a Model, at: NodeAt, inherited: &mut InheritedAnnotations<'a>) {
    for &child in &model[at].children {
        walk(model, child, &model[at].annotations, inherited);
    }
}

/// Goes through the node and all in it, in the order of declaration: of two nodes
/// with one id the later one counts.
fn walk<'a>(
    model: &'a Model,
    at: NodeAt,
    from_parent: &'a [String],
    inherited: &mut InheritedAnnotations<'a>,
) {
    let mut open = vec![(at, from_parent)];
    while let Some((at, from_parent)) = open.pop() {
        let node = &model[at];
        let mut effective = &node.annotations[..];
        if effective.is_empty() {
            effective = from_parent;
            if !effective.is_empty() {
                inherited.insert(&node.id, effective);
            }
        }
        open.extend(node.children.iter().rev().map(|&child| (child, effective)));
    }
}
