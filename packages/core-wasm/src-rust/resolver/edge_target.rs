//! Decides which node each edge ends on (`packages/core/src/resolver/edge-target.ts`).

use super::edge_endpoint::EdgeEndpointIndex;
use crate::ast::{KrsEdge, NodeKind};
use crate::parser::reference_validation::{DeclaredNodes, NodeAt};

/// Writes `target` on every edge whose end some view draws.
pub fn settle_edge_targets(declared: &DeclaredNodes<'_, '_>) {
    let index = EdgeEndpointIndex::new(declared);
    for (container, block) in declared.nodes.iter().enumerate() {
        for edge in &block.node.edges {
            if let Some(target) = read_edge_target(&index, container, edge) {
                let mut path: Vec<_> = declared
                    .upwards(target)
                    .map(|node| node.id.clone())
                    .collect();
                path.reverse();
                // An edge is settled once per parse.
                let _ = edge.target.set(path);
            }
        }
    }
}

/// A lone `"b.c"` is tried as one id first, and as a path after that.
fn read_edge_target(
    index: &EdgeEndpointIndex<'_, '_, '_>,
    container: NodeAt,
    edge: &KrsEdge<'_>,
) -> Option<NodeAt> {
    if let Some(path) = &edge.to_path {
        return read_as(index, container, edge.from, path);
    }
    read_as(index, container, edge.from, &[&edge.to]).or_else(|| {
        if !edge.to.contains('.') {
            return None;
        }
        let path: Vec<&str> = edge.to.split('.').collect();
        read_as(index, container, edge.from, &path)
    })
}

fn read_as(
    index: &EdgeEndpointIndex<'_, '_, '_>,
    container: NodeAt,
    from: &str,
    reference: &[&str],
) -> Option<NodeAt> {
    let mut drawn = index.declared.resolve(reference);
    drawn.retain(|&target| index.draws_edge_target(container, from, reference, target));
    let first = *drawn.first()?;
    let child = if index.draws_child(container, from) {
        let is_child = |&at: &NodeAt| index.is_child(at, container);
        drawn.iter().copied().find(is_child)
    } else {
        None
    };
    let block = index.declared.nodes[container].node;
    if child.is_some() && from != block.id {
        return child;
    }
    let peer = drawn
        .iter()
        .copied()
        .find(|&at| index.is_peer(container, at));
    let mut beyond = drawn.iter().copied().filter(|&at| Some(at) != child);
    // Between domains of two other services the last one wins.
    peer.or_else(|| match block.kind {
        NodeKind::Domain => beyond.next_back(),
        _ => beyond.next(),
    })
    .or(Some(first))
}
