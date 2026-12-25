//! Every place a node has in the systems of a model, found by its path: the walks of
//! `buildGhostEndpointResolver()` and `buildDomainEntityIndex()`.

use std::collections::HashMap;

use super::model::{Model, NodeAt};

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
        Self { placed, by_id }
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
