//! Every place a node has in the systems of a model, found by its path: the walks of
//! `buildGhostEndpointResolver()` and `buildDomainEntityIndex()`.

use std::cell::OnceCell;
use std::collections::HashMap;

use super::model::{KrsNode, Model, NodeAt};
use super::unassigned_system::system_path;

#[derive(Clone, Copy)]
pub struct Placed {
    pub node: NodeAt,
    pub system: NodeAt,
    /// The place of the node around it, unless that is the system.
    parent: Option<usize>,
}

/// Which of the places with one path a reference may mean.
#[derive(Default)]
struct AtPath {
    first: Option<usize>,
    first_domain: Option<usize>,
}

/// The places in the order of declaration. A place knows the one around it and not its
/// path: the paths of a deep model would take room by the square of its depth. A path is
/// a number, found by that of the path around it and the number of its last id.
pub struct PathIndex {
    pub placed: Vec<Placed>,
    id_numbers: HashMap<String, usize>,
    systems_by_id: HashMap<String, Vec<NodeAt>>,
    /// The path of each system, which is one for each and not for each id.
    roots: HashMap<NodeAt, usize>,
    path_numbers: HashMap<(usize, usize), usize>,
    paths: Vec<AtPath>,
    /// The last entity of an id in the node at a place.
    entities: HashMap<(usize, usize), NodeAt>,
    /// Made when it is first asked for.
    by_node: OnceCell<HashMap<NodeAt, Vec<Placed>>>,
}

impl PathIndex {
    /// A system that is listed twice counts once.
    pub fn new(model: &Model, systems: &[NodeAt]) -> Self {
        let mut index = Self {
            placed: Vec::new(),
            id_numbers: HashMap::new(),
            systems_by_id: HashMap::new(),
            roots: HashMap::new(),
            path_numbers: HashMap::new(),
            paths: Vec::new(),
            entities: HashMap::new(),
            by_node: OnceCell::new(),
        };
        for &system in systems {
            if !index.roots.contains_key(&system) {
                index.add_system(model, system);
            }
        }
        index
    }

    fn add_system(&mut self, model: &Model, system: NodeAt) {
        let root = self.paths.len();
        self.paths.push(AtPath::default());
        self.roots.insert(system, root);
        let same_id = self.systems_by_id.entry(model[system].id.clone());
        same_id.or_default().push(system);

        let below = |at: NodeAt, parent, path: usize| {
            let children = model[at].children.iter().rev();
            children.map(move |&child| (child, parent, path))
        };
        let mut open: Vec<_> = below(system, None, root).collect();
        while let Some((node, parent, around)) = open.pop() {
            let place = self.placed.len();
            let KrsNode { kind, id, .. } = &model[node];
            let id = self.number_of(id);
            let path = *self.path_numbers.entry((around, id)).or_insert_with(|| {
                self.paths.push(AtPath::default());
                self.paths.len() - 1
            });
            let ends = &mut self.paths[path];
            ends.first.get_or_insert(place);
            if kind == "domain" {
                ends.first_domain.get_or_insert(place);
            }
            if let Some(parent) = parent.filter(|_| kind == "entity") {
                self.entities.insert((parent, id), node);
            }
            self.placed.push(Placed {
                node,
                system,
                parent,
            });
            open.extend(below(node, Some(place), path));
        }
    }

    fn number_of(&mut self, id: &str) -> usize {
        if let Some(&number) = self.id_numbers.get(id) {
            return number;
        }
        let number = self.id_numbers.len();
        self.id_numbers.insert(id.into(), number);
        number
    }

    /// What is at `path` below a system.
    fn at(&self, system: NodeAt, path: &[String]) -> Option<&AtPath> {
        let root = *self.roots.get(&system)?;
        let number = path.iter().try_fold(root, |around, id| {
            let id = *self.id_numbers.get(id)?;
            self.path_numbers.get(&(around, id)).copied()
        })?;
        Some(&self.paths[number])
    }

    /// The first node a whole path names, the id of its system first.
    pub fn first_at(&self, path: &[String]) -> Option<&Placed> {
        let (system, below) = path.split_first()?;
        let mut systems = self.systems_by_id.get(system)?.iter();
        let first = systems.find_map(|&system| self.at(system, below)?.first)?;
        Some(&self.placed[first])
    }

    /// The entity `id` of the domain at `path` below a system, with the place of the
    /// domain. Of two domains there the first one counts, also where only the other has
    /// the entity, and of two entities in it the last one.
    pub fn entity_at(&self, system: NodeAt, path: &[String], id: &str) -> Option<(Placed, NodeAt)> {
        let domain = self.at(system, path)?.first_domain?;
        let id = *self.id_numbers.get(id)?;
        let entity = *self.entities.get(&(domain, id))?;
        Some((self.placed[domain], entity))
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
