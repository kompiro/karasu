//! The ids `edge#<id>` selects the edges of a page by
//! (`packages/core/src/resolver/canonical-id.ts`).

use serde::Serialize;

use crate::ordered_map::OrderedMap;
use crate::style::edge_endpoint_literal::edge_base_form;
use crate::view::model::{EdgeAt, KrsEdge, LocAt, Model, NodeAt};

#[derive(Debug, Serialize)]
pub struct AmbiguousEdgeBase {
    severity: &'static str,
    code: &'static str,
    params: AmbiguousEdgeBaseParams,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loc: Option<LocAt>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AmbiguousEdgeBaseParams {
    from_id: String,
    to_id: String,
    arrow: &'static str,
    base: String,
}

fn edge_arrow(edge: &KrsEdge) -> &'static str {
    match edge.kind.as_deref() {
        Some("async") => "-->",
        _ => "->",
    }
}

/// The id of an edge without one of its author's, ending on `to`.
pub fn edge_base_id(edge: &KrsEdge, to: &str) -> String {
    edge_base_form(&edge.from, edge_arrow(edge), to)
}

/// An id an author gave more than one edge of the file.
#[derive(Debug, Serialize)]
pub struct DuplicateEdgeId {
    severity: &'static str,
    code: &'static str,
    params: DuplicateEdgeIdParams,
    #[serde(skip_serializing_if = "Option::is_none")]
    loc: Option<LocAt>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DuplicateEdgeIdParams {
    author_id: String,
}

/// `validateProjectEdgeIdUniqueness()`. A resource has an id too: that of the edge to it.
pub fn duplicate_edge_ids(model: &Model, systems: &[NodeAt]) -> Vec<DuplicateEdgeId> {
    let mut sites: OrderedMap<&str, Vec<Option<LocAt>>> = OrderedMap::default();
    for at in model.walk(systems, |_| true) {
        let node = &model[at];
        let own = node
            .author_id
            .as_deref()
            .filter(|_| node.kind == "resource");
        if let Some(id) = own {
            sites.or_default(id).push(node.loc);
        }
        for edge in node.edges.iter().map(|&at| &model[at]) {
            if let Some(id) = &edge.author_id {
                sites.or_default(id).push(edge.loc);
            }
        }
    }
    let shared = sites.entries().iter().filter(|(_, locs)| locs.len() > 1);
    let of_id = |(id, locs): &(&str, Vec<Option<LocAt>>)| {
        let author_id = String::from(*id);
        let of_loc = locs.clone().into_iter().map(move |loc| DuplicateEdgeId {
            severity: "error",
            code: "duplicate-edge-id",
            params: DuplicateEdgeIdParams {
                author_id: author_id.clone(),
            },
            loc,
        });
        of_loc.collect::<Vec<_>>()
    };
    shared.flat_map(of_id).collect()
}

/// Writes its id on each edge. Edges that would have the same one get none, which is
/// reported here unless an author gave one of them its id.
pub fn assign_edge_canonical_ids(model: &mut Model, edges: &[EdgeAt]) -> Vec<AmbiguousEdgeBase> {
    let mut groups: OrderedMap<String, Vec<EdgeAt>> = OrderedMap::default();
    for &at in edges {
        let edge = &mut model[at];
        let id = edge.author_id.clone();
        let id = id.unwrap_or_else(|| edge_base_id(edge, &edge.to));
        edge.canonical_id = Some(id.clone());
        groups.or_default(id).push(at);
    }

    let mut diagnostics = Vec::new();
    for group in groups.values().filter(|group| group.len() > 1) {
        if group.iter().all(|&at| model[at].author_id.is_none()) {
            diagnostics.extend(group.iter().map(|&at| {
                let edge = &model[at];
                AmbiguousEdgeBase {
                    severity: "warning",
                    code: "ambiguous-edge-base",
                    params: AmbiguousEdgeBaseParams {
                        from_id: edge.from.clone(),
                        to_id: edge.to.clone(),
                        arrow: edge_arrow(edge),
                        base: edge_base_id(edge, &edge.to),
                    },
                    loc: edge.loc,
                }
            }));
        }
        for &at in group {
            model[at].canonical_id = None;
        }
    }
    diagnostics
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edges_that_would_share_an_id_get_none() {
        let edge = |to: &str, author_id: Option<&str>| KrsEdge {
            from: "a".into(),
            to: to.into(),
            kind: Some("async".into()),
            author_id: author_id.map(String::from),
            ..KrsEdge::default()
        };
        let mut model = Model::default();
        let edges = [
            edge("b", None),
            edge("b", None),
            edge("b", Some("own")),
            edge("c", None),
            // No diagnostic: the check of the whole file has reported it.
            edge("d", Some("a-->c")),
        ]
        .map(|edge| model.add_edge(edge));
        let found = assign_edge_canonical_ids(&mut model, &edges);
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].params.base, "a-->b");
        let ids = edges.map(|at| model[at].canonical_id.as_deref());
        assert_eq!(ids, [None, None, Some("own"), None, None]);
    }
}
