//! From a path to its nodes (`view/view-path.ts`).

use super::model::{Model, NodeAt};
use super::unassigned_system::is_unassigned_system;

pub struct ContainerChain {
    /// The system first, the container last.
    pub nodes: Vec<NodeAt>,
    /// How many segments of the path name the system: one or none.
    pub start_index: usize,
}

/// A path without a system names a top-level block first, and then what is in the
/// first system that has all of it.
pub fn resolve_container_chain(
    model: &Model,
    systems: &[NodeAt],
    path: &[String],
) -> Option<ContainerChain> {
    let first = path.first()?;
    let walk = |system: NodeAt, start_index: usize| {
        let mut nodes = vec![system];
        let mut current = system;
        for id in &path[start_index..] {
            let mut children = model[current].children.iter().copied();
            current = children.find(|&child| model[child].id == *id)?;
            nodes.push(current);
        }
        Some(ContainerChain { nodes, start_index })
    };
    let mut named = systems.iter().filter(|&&system| model[system].id == *first);
    if named.clone().next().is_some() {
        return named.find_map(|&system| walk(system, 1));
    }
    let is_unassigned = |&&system: &&NodeAt| is_unassigned_system(&model[system]);
    let unassigned = systems.iter().find(is_unassigned);
    let declared = systems.iter().filter(|system| Some(*system) != unassigned);
    unassigned
        .into_iter()
        .chain(declared)
        .find_map(|&system| walk(system, 0))
}
