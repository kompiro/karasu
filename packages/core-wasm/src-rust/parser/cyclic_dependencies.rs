//! Marks the edges on a cycle of sync edges
//! (`markCyclicEdges` of `packages/core/src/parser/cyclic-dependencies.ts`).

use std::collections::HashMap;

use crate::ast::{EdgeKind, KrsEdge, KrsFile, KrsNode, NodeKind};

/// Each system's own edges and those of every node below it are searched on
/// their own. A cycle across such scopes is not looked for, nor one between entities.
pub fn mark_cyclic_edges(file: &KrsFile<'_>) {
    fn walk<'f>(nodes: &'f [KrsNode<'_>], path: &mut Vec<&'f str>) {
        for node in nodes {
            let parent = path.len();
            path.push(&node.id);
            if node.kind != NodeKind::Entity {
                mark_in_edges(&node.edges, &[&path[..parent], path]);
            }
            walk(&node.children, path);
            path.pop();
        }
    }
    for system in &file.systems {
        let mut path = vec![&*system.id];
        mark_in_edges(&system.edges, &[&path]);
        walk(&system.children, &mut path);
    }
}

/// The end of an edge as an id on one of the canvases: a target there is the
/// child it was settled on, however it is spelled.
fn target_id<'a>(edge: &'a KrsEdge<'_>, canvases: &[&[&str]]) -> &'a str {
    let settled = edge.target.get().and_then(|target| target.split_last());
    match settled {
        Some((id, above)) if canvases.iter().any(|canvas| above == *canvas) => id,
        _ => &edge.to,
    }
}

/// The edges of one scope, by the numbers of the ids they connect.
#[derive(Default)]
struct Graph<'e, 't> {
    /// Per source: each target and its edge, in the order written.
    outgoing: Vec<Vec<(usize, &'e KrsEdge<'t>)>>,
    /// Every edge from one id to another.
    parallel: HashMap<(usize, usize), Vec<&'e KrsEdge<'t>>>,
}

fn mark_in_edges(edges: &[KrsEdge<'_>], canvases: &[&[&str]]) {
    let mut graph = Graph::default();
    let mut numbers: HashMap<&str, usize> = HashMap::new();
    for edge in edges.iter().filter(|edge| edge.kind == EdgeKind::Sync) {
        let [from, to] = [edge.from, target_id(edge, canvases)].map(|id| {
            let next = numbers.len();
            *numbers.entry(id).or_insert(next)
        });
        graph.outgoing.resize_with(numbers.len(), Vec::new);
        graph.outgoing[from].push((to, edge));
        graph.parallel.entry((from, to)).or_default().push(edge);
    }
    let mut visits = vec![Visit::New; graph.outgoing.len()];
    for root in 0..visits.len() {
        if visits[root] == Visit::New {
            graph.mark_from(root, &mut visits);
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Visit {
    New,
    /// On the path from the root, at this depth.
    OnPath(usize),
    Done,
}

impl Graph<'_, '_> {
    /// Walks depth first with a stack of its own. An edge back to a node on the
    /// path closes a cycle, and marks itself and every edge along it.
    fn mark_from(&self, root: usize, visits: &mut [Visit]) {
        let mut path: Vec<(usize, usize)> = vec![(root, 0)];
        // Hop `h` leads from `path[h]` to `path[h + 1]`. For a marked hop this
        // holds a lower one to look at next, so no hop is marked twice.
        let mut unmarked: Vec<Option<usize>> = Vec::new();
        visits[root] = Visit::OnPath(0);
        while let Some((node, next)) = path.last_mut() {
            let node = *node;
            let Some(&(target, edge)) = self.outgoing[node].get(*next) else {
                visits[node] = Visit::Done;
                path.pop();
                unmarked.pop();
                continue;
            };
            *next += 1;
            match visits[target] {
                Visit::New => {
                    visits[target] = Visit::OnPath(path.len());
                    unmarked.push(Some(unmarked.len()));
                    path.push((target, 0));
                }
                Visit::OnPath(start) => {
                    edge.cyclic.set(true);
                    let mut from = path.len().checked_sub(2);
                    while let Some(hop) = from.and_then(|hop| highest_unmarked(&mut unmarked, hop))
                    {
                        if hop < start {
                            break;
                        }
                        for edge in &self.parallel[&(path[hop].0, path[hop + 1].0)] {
                            edge.cyclic.set(true);
                        }
                        unmarked[hop] = hop.checked_sub(1);
                        from = unmarked[hop];
                    }
                }
                Visit::Done => {}
            }
        }
    }
}

/// The highest unmarked hop at or below `hop`. Shortens the way there.
fn highest_unmarked(unmarked: &mut [Option<usize>], hop: usize) -> Option<usize> {
    let mut top = Some(hop);
    while let Some(at) = top
        && unmarked[at] != top
    {
        top = unmarked[at];
    }
    let mut at = Some(hop);
    while at != top
        && let Some(hop) = at
    {
        at = std::mem::replace(&mut unmarked[hop], top);
    }
    top
}
