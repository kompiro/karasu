//! Folds the external services or the infrastructure of a canvas into one card
//! (`category-collapse.ts`).

use super::collapse_stub::{Folded, Stubs, fold_edges, make_stub_node};
use super::layer_assignment::is_infra_kind;
use super::layout_options::DiffStates;
use crate::view::model::{Card, CardEdge};

pub const CATEGORY_STUB_TAG: &str = "__category_stub__";

/// The kinds of cards a viewer can fold into one.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Category {
    External,
    Infra,
}

impl Category {
    /// `None` for a name that is no category, of which there is nothing to fold.
    fn named(name: &str) -> Option<Self> {
        [Self::External, Self::Infra]
            .into_iter()
            .find(|own| own.name() == name)
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::External => "external",
            Self::Infra => "infra",
        }
    }
}

pub fn category_of(kind: &str, is_external: bool) -> Option<Category> {
    if is_infra_kind(kind) {
        return Some(Category::Infra);
    }
    is_external.then_some(Category::External)
}

/// The id of a stub. `scope` tells the stubs of several systems apart.
fn stub_id(category: Category, scope: Option<&str>) -> String {
    let name = category.name();
    match scope {
        Some(scope) => format!("__collapsed_{scope}_{name}__"),
        None => format!("__collapsed_{name}__"),
    }
}

fn stub_node<'a>(category: Category, count: usize, id: String) -> Card<'a> {
    match category {
        Category::Infra => make_stub_node(
            id,
            format!("Infra ({count})"),
            "database",
            &[CATEGORY_STUB_TAG],
        ),
        Category::External => make_stub_node(
            id,
            format!("External ({count})"),
            "service",
            &[CATEGORY_STUB_TAG, "external"],
        ),
    }
}

pub fn collapse_categories<'a>(
    nodes: Vec<Card<'a>>,
    edges: Vec<CardEdge<'a>>,
    collapsed: &[String],
    scope: Option<&str>,
    diff_states: Option<&DiffStates>,
) -> Folded<'a> {
    let names = collapsed.iter();
    let collapsed: Vec<Category> = names.filter_map(|name| Category::named(name)).collect();
    if collapsed.is_empty() {
        return Folded {
            nodes,
            edges,
            ..Folded::default()
        };
    }
    let mut stubs = Stubs::new();
    let mut counts = vec![0; collapsed.len()];
    let mut kept = Vec::with_capacity(nodes.len());
    for node in nodes {
        let category = category_of(&node.kind, node.has_tag("external"));
        let at = collapsed.iter().position(|&own| Some(own) == category);
        match at {
            Some(at) => {
                counts[at] += 1;
                stubs.insert(node.id.clone(), stub_id(collapsed[at], scope));
            }
            None => kept.push(node),
        }
    }
    for (category, count) in collapsed.into_iter().zip(counts) {
        if count > 0 {
            kept.push(stub_node(category, count, stub_id(category, scope)));
        }
    }
    let (edges, edge_diff_state) = fold_edges(edges, &stubs, diff_states);
    Folded {
        nodes: kept,
        edges,
        stubs,
        edge_diff_state,
    }
}
