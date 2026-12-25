//! Two pages of the deploy view in one (`diff/deploy-view-diff.ts`).

use std::collections::{HashMap, HashSet};

use super::states::{DiffState, EdgeDiff, NodeDiff, pair_edges, text_change};
use crate::ordered_map::OrderedMap;
use crate::render::deploy_view::{DeployContainer, DeployGhostEdge, DeployViewSlice};
use crate::render::layout_options::{NodeChanges, NodeDiffMeta};
use crate::view::deploy_model::{DeployModel, UnitAt};
use crate::view::edge_key::{edge_diff_key, edge_key};

pub struct DiffedDeployView {
    pub slice: DeployViewSlice,
    /// By the id of the unit.
    pub nodes: NodeDiff,
    pub edges: EdgeDiff,
    /// By the id of the container.
    pub containers: OrderedMap<String, String>,
}

fn diff_units(
    deploy: &DeployModel,
    before: &[UnitAt],
    after: &[UnitAt],
    diff: &mut NodeDiff,
) -> Vec<UnitAt> {
    let id_of = |at: UnitAt| &*deploy[at].id;
    let earlier: HashMap<&str, UnitAt> = before.iter().map(|&at| (id_of(at), at)).collect();
    for &at in after {
        let meta = match earlier.get(id_of(at)) {
            None => DiffState::Added.into(),
            Some(&previous) => match text_change(&deploy[previous].label, &deploy[at].label) {
                None => DiffState::Unchanged.into(),
                label => {
                    let changes = NodeChanges {
                        label,
                        ..NodeChanges::default()
                    };
                    NodeDiffMeta::with_changes(DiffState::Changed, Some(changes))
                }
            },
        };
        diff.set(id_of(at).into(), meta);
    }
    let kept: HashSet<&str> = after.iter().map(|&at| id_of(at)).collect();
    let removed = before.iter().copied();
    let removed = removed.filter(|&at| !kept.contains(id_of(at)));
    let mut merged = after.to_vec();
    for at in removed {
        diff.set(id_of(at).into(), DiffState::Removed.into());
        merged.push(at);
    }
    merged
}

fn diff_containers(
    deploy: &DeployModel,
    before: Vec<DeployContainer>,
    after: Vec<DeployContainer>,
    nodes: &mut NodeDiff,
    states: &mut OrderedMap<String, String>,
) -> Vec<DeployContainer> {
    let mark = |units: &[UnitAt], state: DiffState, nodes: &mut NodeDiff| {
        for &unit in units {
            nodes.set(deploy[unit].id.clone(), state.into());
        }
        state
    };
    let earlier = before.iter().map(|own| (&*own.service_id, &*own.units));
    let earlier: HashMap<&str, &[UnitAt]> = earlier.collect();
    let kept: HashSet<String> = after.iter().map(|own| own.service_id.clone()).collect();
    let mut merged = Vec::new();
    for mut container in after {
        let state = match earlier.get(&*container.service_id) {
            None => mark(&container.units, DiffState::Added, nodes),
            Some(units) => {
                let mut own = NodeDiff::default();
                container.units = diff_units(deploy, units, &container.units, &mut own);
                let is_changed = own.values().any(|meta| !meta.is(DiffState::Unchanged));
                for (id, meta) in own.into_entries() {
                    nodes.set(id, meta);
                }
                match is_changed {
                    true => DiffState::Changed,
                    false => DiffState::Unchanged,
                }
            }
        };
        states.set(container.service_id.clone(), state.as_str().into());
        merged.push(container);
    }
    for container in before {
        if !kept.contains(&container.service_id) {
            let state = mark(&container.units, DiffState::Removed, nodes);
            states.set(container.service_id.clone(), state.as_str().into());
            merged.push(container);
        }
    }
    merged
}

/// `diffDeployViewSlices()`, for two slices of one table of units. What is gone comes last.
pub fn diff_deploy_slices(
    deploy: &DeployModel,
    before: DeployViewSlice,
    after: DeployViewSlice,
) -> DiffedDeployView {
    let mut nodes = NodeDiff::default();
    let mut edges = EdgeDiff::default();
    let mut states = OrderedMap::default();
    let containers = diff_containers(
        deploy,
        before.containers,
        after.containers,
        &mut nodes,
        &mut states,
    );
    let unclassified_units = diff_units(
        deploy,
        &before.unclassified_units,
        &after.unclassified_units,
        &mut nodes,
    );
    let [earlier, later]: [Vec<&DeployGhostEdge>; 2] =
        [&before.ghost_edges, &after.ghost_edges].map(|edges| edges.iter().collect());
    let keys_of = |edge: &DeployGhostEdge| {
        let DeployGhostEdge { from, to, .. } = edge;
        let label = edge.label.as_deref().unwrap_or_default();
        [
            edge_diff_key(from, to, edge.kind.as_deref(), label),
            edge_key(from, to),
        ]
    };
    let union = pair_edges(&earlier, &later, keys_of, &mut edges);
    let ghost_edges = union.into_iter().map(|(edge, state)| DeployGhostEdge {
        diff_state: Some(state.as_str().into()),
        ..edge.clone()
    });
    let slice = DeployViewSlice {
        containers,
        unclassified_units,
        ghost_edges: ghost_edges.collect(),
        deploy_label: match after.deploy_label.is_empty() {
            true => before.deploy_label,
            false => after.deploy_label,
        },
    };
    DiffedDeployView {
        slice,
        nodes,
        edges,
        containers: states,
    }
}

impl DeployViewSlice {
    /// The slice after its model was put behind one with `count` units.
    pub fn behind(mut self, count: usize) -> Self {
        let in_containers = self.containers.iter_mut().flat_map(|own| &mut own.units);
        let units = in_containers.chain(&mut self.unclassified_units);
        units.for_each(|at| *at = at.behind(count));
        self
    }
}
