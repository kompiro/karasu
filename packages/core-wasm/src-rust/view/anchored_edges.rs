//! The edges a canvas draws as they are written (`view/anchored-edges.ts`).

use std::collections::HashSet;

use super::edge_key::edge_style_key;
use super::model::{EdgeAt, KrsEdge, KrsNode, Model, NodeAt};

/// The child of the block at `container_path` that `edge` ends on (`edge-target.ts`).
pub fn child_end<'e, S>(edge: &'e KrsEdge, container_path: &[S]) -> Option<&'e str>
where
    String: PartialEq<S>,
{
    let (last, around) = edge.target.as_deref()?.split_last()?;
    (around == container_path).then_some(last)
}

/// The end of `edge` as `canvasSpelling()` has it: a peer of the block at `path`, which
/// declares the edge, or of one of its children goes by its own id.
pub fn canvas_end<'e, S>(edge: &'e KrsEdge, path: &[S]) -> &'e str
where
    String: PartialEq<S>,
{
    let around = path.split_last().map_or(path, |(_, around)| around);
    let peer = child_end(edge, path).or_else(|| child_end(edge, around));
    peer.unwrap_or(&edge.to)
}

pub fn is_anchored_at(block: &KrsNode, edge: &KrsEdge) -> bool {
    edge.from == block.id
}

pub fn anchored_edges_of(model: &Model, block: NodeAt) -> impl Iterator<Item = EdgeAt> {
    let block = &model[block];
    let edges = block.edges.iter().copied();
    edges.filter(|&edge| is_anchored_at(block, &model[edge]))
}

/// Whether the parser refused this edge of `block` for its source.
pub fn is_source_rejected(block: &KrsNode, edge: &KrsEdge) -> bool {
    matches!(&*block.kind, "service" | "domain" | "entity") && !is_anchored_at(block, edge)
}

/// Answers which child of a block an edge ends on. It asks the block and not only the
/// path: two systems of one id may be meant.
pub struct ChildEnds<'m> {
    path: &'m [String],
    ids: HashSet<&'m str>,
}

impl<'m> ChildEnds<'m> {
    pub fn new(model: &'m Model, container: NodeAt, path: &'m [String]) -> Self {
        let ids = model.ids_of(&model[container].children);
        Self { path, ids }
    }

    pub fn of<'e>(&self, edge: &'e KrsEdge) -> Option<&'e str> {
        child_end(edge, self.path).filter(|end| self.ids.contains(end))
    }

    /// Whether the TypeScript takes the edge for one between two children: it does not
    /// where the id is an empty text.
    pub fn is_end_of(&self, edge: &KrsEdge) -> bool {
        self.of(edge).is_some_and(|end| !end.is_empty())
    }
}

/// The edge with its end as the canvas names that node.
pub fn with_target(model: &mut Model, at: EdgeAt, to: &str) -> EdgeAt {
    if model[at].to == to {
        return at;
    }
    let edge = KrsEdge {
        to: to.into(),
        to_path: None,
        ..model[at].clone()
    };
    model.add_edge(edge)
}

/// What a view makes of `edge` between two other nodes. No node of the model is its end.
pub fn derived_edge(edge: &KrsEdge, from: &str, to: &str, tags: Vec<String>) -> KrsEdge {
    KrsEdge {
        from: from.into(),
        to: to.into(),
        tags: Some(tags),
        target: None,
        ..edge.clone()
    }
}

/// Where `edge` ends when it is between two of `peers`, nodes of the block at
/// `container_path`. A system's canvas may hold top-level blocks too (`beside_orphans`).
pub fn peer_end<'e>(
    edge: &'e KrsEdge,
    container_path: &[String],
    peers: &HashSet<&str>,
    beside_orphans: bool,
) -> Option<&'e str> {
    let orphan = || match edge.target.as_deref() {
        Some([only]) if beside_orphans => Some(only.as_str()),
        _ => None,
    };
    let to = child_end(edge, container_path).or_else(orphan)?;
    (peers.contains(&*edge.from) && peers.contains(to)).then_some(to)
}

/// The edges of a system, and those of its children that start at them.
pub fn with_child_anchored_edges(model: &Model, system: NodeAt) -> Vec<EdgeAt> {
    let children = model[system].children.iter();
    let anchored = children.flat_map(|&child| anchored_edges_of(model, child));
    model[system]
        .edges
        .iter()
        .copied()
        .chain(anchored)
        .collect()
}

/// The edges between the children of a block: its own, and those declared in one of the
/// children. Of the latter, one that is drawn already is left out.
pub fn container_canvas_edges(
    model: &mut Model,
    container: NodeAt,
    path: &[String],
) -> Vec<EdgeAt> {
    let is_system = model[container].kind == "system";
    canvas_edges_beside(model, container, path, is_system)
}

/// The same on a canvas that may hold top-level blocks too (`beside_orphans`).
pub fn canvas_edges_beside(
    model: &mut Model,
    container: NodeAt,
    path: &[String],
    beside_orphans: bool,
) -> Vec<EdgeAt> {
    let block = &model[container];
    let mut drawn_keys = HashSet::new();
    let key_of = |edge: &KrsEdge, to: &str| {
        let key = edge_style_key(&edge.from, to, edge.kind.as_deref());
        (key, edge.label.clone())
    };

    let children = model.ids_of(&block.children);
    let mut drawn: Vec<(EdgeAt, String)> = Vec::new();
    for &at in &block.edges {
        if let Some(to) = peer_end(&model[at], path, &children, beside_orphans) {
            drawn_keys.insert(key_of(&model[at], to));
            drawn.push((at, to.into()));
        }
    }
    let cards = model.drawn_children(container);
    let peers = model.ids_of(&cards);
    for &card in &cards {
        for &at in &model[card].edges {
            let edge = &model[at];
            if is_source_rejected(&model[card], edge) {
                continue;
            }
            if let Some(to) = peer_end(edge, path, &peers, beside_orphans)
                && drawn_keys.insert(key_of(edge, to))
            {
                drawn.push((at, to.into()));
            }
        }
    }
    let spelled = drawn.iter().map(|(at, to)| with_target(model, *at, to));
    spelled.collect()
}
