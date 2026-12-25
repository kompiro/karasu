//! What a reference names in a whole model, and which of it the ends of an edge reach
//! (`collectDeclaredNodePaths()` of `parser/reference-validation.ts` and
//! `resolver/edge-endpoint.ts`). `edge_endpoint.rs` asks the same of the parser's nodes.

use std::cell::OnceCell;
use std::collections::{HashMap, HashSet};

use crate::view::model::{FileLists, KrsNode, Model, NodeAt};

/// A place in [`DeclaredPlaces::places`].
pub type PlaceAt = usize;
/// Stands for a path of ids: a place in [`DeclaredPlaces::paths`]. Places with equal
/// paths have the same one, whatever the kinds of their nodes.
pub type PathAt = usize;

/// Where a node is declared. One that an import puts into several systems has several.
pub struct Place<'m> {
    pub node: NodeAt,
    /// What a reference takes the node for: all in the list of systems is a system.
    pub kind: &'m str,
    pub parent: Option<PlaceAt>,
    pub path: PathAt,
}

pub struct DeclaredPath<'m> {
    id: &'m str,
    /// The path without its last id.
    pub above: Option<PathAt>,
    /// The path of its first id alone.
    pub root: PathAt,
    depth: usize,
    /// The first place that has it.
    pub first: PlaceAt,
}

/// All places in the order of declaration, and all paths: each after the one above it.
pub struct DeclaredPlaces<'m> {
    model: &'m Model,
    pub places: Vec<Place<'m>>,
    pub paths: Vec<DeclaredPath<'m>>,
    by_id: HashMap<&'m str, Vec<PlaceAt>>,
    first_of_node: HashMap<NodeAt, PlaceAt>,
    /// The kind and the path of all that is inside a system.
    inside_system: HashSet<(&'m str, PathAt)>,
    /// The kinds and ids of the children of a place, made when they are first asked for.
    children: Vec<OnceCell<Box<KindsAndIds<'m>>>>,
    /// The top-level domains.
    top_domains: KindsAndIds<'m>,
    /// The top-level blocks in the frame of those without a system: all but the clients.
    framed: KindsAndIds<'m>,
}

type KindsAndIds<'m> = HashSet<(&'m str, &'m str)>;

impl<'m> DeclaredPlaces<'m> {
    pub fn new(model: &'m Model, file: &FileLists) -> Self {
        let kinds_and_ids = |lists: &[&[NodeAt]]| {
            let nodes = lists.iter().copied().flatten().map(|&at| &model[at]);
            nodes.map(|node| (&*node.kind, &*node.id)).collect()
        };
        let mut declared = Self {
            model,
            places: Vec::new(),
            paths: Vec::new(),
            by_id: HashMap::new(),
            first_of_node: HashMap::new(),
            inside_system: HashSet::new(),
            children: Vec::new(),
            top_domains: kinds_and_ids(&[&file.domains]),
            framed: kinds_and_ids(&[
                &file.services,
                &file.databases,
                &file.queues,
                &file.storages,
                &file.domains,
            ]),
        };
        let mut path_ids = HashMap::new();
        let roots = [
            &file.systems[..],
            &file.services,
            &file.clients,
            &file.domains,
            &file.databases,
            &file.queues,
            &file.storages,
        ];
        for (list, roots) in roots.into_iter().enumerate() {
            let is_system = list == 0;
            let mut open: Vec<_> = roots.iter().rev().map(|&at| (at, None)).collect();
            while let Some((at, parent)) = open.pop() {
                let place = declared.add(at, parent, &mut path_ids);
                if is_system && parent.is_none() {
                    declared.places[place].kind = "system";
                } else if is_system {
                    let slot = declared.slot(place);
                    declared.inside_system.insert(slot);
                }
                let children = model[at].children.iter().rev();
                open.extend(children.map(|&child| (child, Some(place))));
            }
        }
        declared.children = declared.places.iter().map(|_| OnceCell::new()).collect();
        declared
    }

    fn add(
        &mut self,
        node: NodeAt,
        parent: Option<PlaceAt>,
        path_ids: &mut HashMap<(Option<PathAt>, &'m str), PathAt>,
    ) -> PlaceAt {
        let place = self.places.len();
        let id = &*self.model[node].id;
        let above = parent.map(|parent| self.places[parent].path);
        let path = *path_ids.entry((above, id)).or_insert_with(|| {
            let path = self.paths.len();
            let around = above.map(|above| &self.paths[above]);
            self.paths.push(DeclaredPath {
                id,
                above,
                root: around.map_or(path, |around| around.root),
                depth: around.map_or(1, |around| around.depth + 1),
                first: place,
            });
            path
        });
        let kind = &*self.model[node].kind;
        self.places.push(Place {
            node,
            kind,
            parent,
            path,
        });
        self.by_id.entry(id).or_default().push(place);
        self.first_of_node.entry(node).or_insert(place);
        place
    }

    pub fn node(&self, at: PlaceAt) -> &'m KrsNode {
        &self.model[self.places[at].node]
    }

    /// The first place of a node, from which its edges are read.
    pub fn first_place_of(&self, at: PlaceAt) -> PlaceAt {
        self.first_of_node[&self.places[at].node]
    }

    /// The ids of a path.
    pub fn segments(&self, path: PathAt) -> Vec<&'m str> {
        let mut segments: Vec<_> = self.upwards(path).collect();
        segments.reverse();
        segments
    }

    fn upwards(&self, path: PathAt) -> impl Iterator<Item = &'m str> {
        let mut next = Some(path);
        std::iter::from_fn(move || {
            let path = &self.paths[next?];
            next = path.above;
            Some(path.id)
        })
    }

    /// All places whose path ends in `reference`: every one of its id for a bare id.
    pub fn resolve(&self, reference: &[&str]) -> Vec<PlaceAt> {
        let candidates = reference.last().and_then(|id| self.by_id.get(id));
        let candidates = candidates.into_iter().flatten().copied();
        let is_end_of = |path: PathAt| {
            let segments = reference.iter().rev();
            reference.len() <= self.paths[path].depth
                && self.upwards(path).zip(segments).all(|(id, own)| id == *own)
        };
        candidates
            .filter(|&at| is_end_of(self.places[at].path))
            .collect()
    }

    /// Those of `matches`, which `reference` names, that an edge declared in `container`
    /// reaches: its peers by a bare id, and by a longer one what it spells from a system
    /// down. `container` is the first place of its node.
    pub fn in_scope(
        &self,
        container: PlaceAt,
        reference: &[&str],
        matches: &[PlaceAt],
    ) -> Vec<PlaceAt> {
        let is_reached = |&at: &PlaceAt| match reference {
            [_] => self.is_peer(container, at),
            _ => {
                let path = self.places[at].path;
                self.paths[path].depth == reference.len()
                    && self.inside_system.contains(&self.slot(at))
            }
        };
        matches.iter().copied().filter(is_reached).collect()
    }

    /// The path does not tell a node: a top-level block may share its id with a system.
    fn slot(&self, at: PlaceAt) -> (&'m str, PathAt) {
        (self.places[at].kind, self.places[at].path)
    }

    /// Whether `target` stands beside `container` on a canvas. The peers of a system are
    /// its children and the top-level domains; any other block is its own peer.
    fn is_peer(&self, container: PlaceAt, target: PlaceAt) -> bool {
        let (block, other) = (&self.places[container], &self.places[target]);
        let kind = &*self.node(container).kind;
        let is_among = |tops: &KindsAndIds| {
            other.parent.is_none() && tops.contains(&(other.kind, self.paths[other.path].id))
        };
        if kind == "system" {
            return self.has_child_like(container, target) || is_among(&self.top_domains);
        }
        if (kind, block.path) == (other.kind, other.path) {
            return true;
        }
        match block.parent {
            Some(parent) => self.has_child_like(parent, target),
            None => {
                let is_framed = self.framed.contains(&(kind, self.paths[block.path].id));
                is_framed && is_among(&self.framed)
            }
        }
    }

    /// Whether the block at `parent` has a child of the kind and the path of `target`.
    fn has_child_like(&self, parent: PlaceAt, target: PlaceAt) -> bool {
        let path = &self.paths[self.places[target].path];
        path.above == Some(self.places[parent].path)
            && self.children[parent]
                .get_or_init(|| {
                    let children = self.node(parent).children.iter();
                    let children = children.map(|&child| &self.model[child]);
                    Box::new(children.map(|child| (&*child.kind, &*child.id)).collect())
                })
                .contains(&(self.places[target].kind, path.id))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    /// The ids of the nodes in scope of a reference, as `kind path`.
    fn reached(declared: &DeclaredPlaces, container: &[&str], reference: &[&str]) -> Vec<String> {
        let container = declared.first_place_of(declared.resolve(container)[0]);
        let matches = declared.resolve(reference);
        let reached = declared.in_scope(container, reference, &matches);
        let text = |at: PlaceAt| {
            let path = declared.segments(declared.places[at].path);
            format!("{} {}", declared.node(at).kind, path.join("."))
        };
        reached.into_iter().map(text).collect()
    }

    #[test]
    fn a_bare_id_reaches_peers_and_a_path_what_is_in_a_system() {
        let nodes = json!([
            {"kind": "system", "id": "S", "children": [1, 2]},
            {"kind": "service", "id": "A", "children": [3]},
            {"kind": "service", "id": "B"},
            {"kind": "domain", "id": "D"},
            // A top-level block with the id of the system, and with the same path in it.
            {"kind": "domain", "id": "S", "children": [5]},
            {"kind": "usecase", "id": "A"},
            {"kind": "domain", "id": "D"},
            {"kind": "client", "id": "Web"}
        ]);
        let model = serde_json::from_value(json!({"nodes": nodes, "edges": []})).unwrap();
        let lists = json!({"systems": [0], "services": [], "clients": [7], "domains": [4, 6],
                           "databases": [], "queues": [], "storages": []});
        let lists: FileLists = serde_json::from_value(lists).unwrap();
        let declared = DeclaredPlaces::new(&model, &lists);
        assert_eq!(reached(&declared, &["B"], &["A"]), ["service S.A"]);
        assert_eq!(reached(&declared, &["B"], &["D"]), [""; 0]);
        assert_eq!(reached(&declared, &["B"], &["B"]), ["service S.B"]);
        // From the system: its children and the top-level domains.
        assert_eq!(reached(&declared, &["S"], &["D"]), ["domain D"]);
        assert_eq!(reached(&declared, &["B"], &["S", "A"]), ["service S.A"]);
        assert_eq!(reached(&declared, &["B"], &["A", "D"]), [""; 0]);
        assert_eq!(reached(&declared, &["Web"], &["Web"]), ["client Web"]);
        assert_eq!(reached(&declared, &["Web"], &["D"]), [""; 0]);
    }
}
