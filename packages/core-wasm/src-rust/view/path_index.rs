//! Every place a node has in the systems of a model, found by its path: the walks of
//! `buildGhostEndpointResolver()` and `buildDomainEntityIndex()`.

use std::cell::OnceCell;
use std::collections::HashMap;

use super::model::{Model, NodeAt};
use super::unassigned_system::system_path;

#[derive(Clone, Copy)]
pub struct Placed {
    pub node: NodeAt,
    pub system: NodeAt,
    /// The place of the node around it, unless that is the system.
    parent: Option<usize>,
}

/// The places in the order of declaration. A place knows the one around it and not its
/// path: the paths of a deep model would take room by the square of its depth.
pub struct PathIndex {
    pub placed: Vec<Placed>,
    by_id: HashMap<String, Vec<usize>>,
    /// Made when it is first asked for.
    by_node: OnceCell<HashMap<NodeAt, Vec<Placed>>>,
}

impl PathIndex {
    pub fn new(model: &Model, systems: &[NodeAt]) -> Self {
        let mut placed: Vec<Placed> = Vec::new();
        let mut by_id: HashMap<String, Vec<usize>> = HashMap::new();
        for &system in systems {
            let below = |at: NodeAt, parent| {
                let children = model[at].children.iter().rev();
                children.map(move |&child| (child, parent))
            };
            let mut open: Vec<_> = below(system, None).collect();
            while let Some((node, parent)) = open.pop() {
                let place = placed.len();
                match by_id.get_mut(&model[node].id) {
                    Some(places) => places.push(place),
                    None => {
                        by_id.insert(model[node].id.clone(), vec![place]);
                    }
                }
                placed.push(Placed {
                    node,
                    system,
                    parent,
                });
                open.extend(below(node, Some(place)));
            }
        }
        Self {
            placed,
            by_id,
            by_node: OnceCell::new(),
        }
    }

    /// The places whose path below their system is `path`.
    pub fn at<'i>(
        &'i self,
        model: &'i Model,
        path: &'i [String],
    ) -> impl Iterator<Item = &'i Placed> {
        let places = path.last().and_then(|id| self.by_id.get(id));
        let places = places.into_iter().flatten().map(|&at| &self.placed[at]);
        places.filter(move |&place| {
            let mut around = Some(place);
            for id in path.iter().rev() {
                match around {
                    Some(place) if model[place.node].id == *id => {
                        around = place.parent.map(|at| &self.placed[at]);
                    }
                    _ => return false,
                }
            }
            around.is_none()
        })
    }

    /// The nodes with this id right in the node at `around`, in the order of declaration.
    pub fn nodes_in(&self, around: Placed, id: &str) -> impl DoubleEndedIterator<Item = NodeAt> {
        let places = self.by_id.get(id).into_iter().flatten();
        let places = places.map(|&at| &self.placed[at]).filter(move |place| {
            let parent = place.parent.map(|at| &self.placed[at]);
            parent.is_some_and(|at| at.node == around.node && at.system == around.system)
        });
        places.map(|place| place.node)
    }

    /// All places of a node of the host, in the order of declaration. For a copy a view
    /// made ask for its `original`; a system has none.
    pub fn places_of(&self, node: NodeAt) -> &[Placed] {
        let by_node = self.by_node.get_or_init(|| {
            let mut by_node: HashMap<NodeAt, Vec<Placed>> = HashMap::new();
            for place in &self.placed {
                by_node.entry(place.node).or_default().push(*place);
            }
            by_node
        });
        by_node.get(&node).map_or(&[], Vec::as_slice)
    }

    /// The path of this place, without the made system of the top-level blocks.
    pub fn path_of(&self, model: &Model, place: &Placed) -> Vec<String> {
        let mut path = system_path(&model[place.system]).to_vec();
        let nodes = self.ancestors(place).into_iter().chain([place.node]);
        path.extend(nodes.map(|at| model[at].id.clone()));
        path
    }

    /// The nodes between the system and this place, the outermost first.
    pub fn ancestors(&self, place: &Placed) -> Vec<NodeAt> {
        let mut nodes = Vec::new();
        let mut around = place.parent;
        while let Some(at) = around {
            nodes.push(self.placed[at].node);
            around = self.placed[at].parent;
        }
        nodes.reverse();
        nodes
    }
}
