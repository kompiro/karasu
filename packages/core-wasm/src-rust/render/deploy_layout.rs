//! Lays out a deploy diagram (`deploy-layout.ts`): the containers in layers by what
//! they depend on, those of jobs in a band below, and the units that realize
//! nothing at the bottom.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::rc::Rc;

use super::aspect_search::{CanvasSize, search_width_budget};
use super::band_routing::BandRouting;
use super::deploy_unit_grid::{
    CONTAINER_PADDING_BOTTOM, CONTAINER_PADDING_TOP, CONTAINER_PADDING_X, MeasuredUnit, NODE_GAP,
    deploy_unit_description, layout_container_units, measure_deploy_unit, row_height,
};
use super::deploy_view::{DeployContainer, DeployGhostEdge, DeployViewSlice, JOB_KIND};
use super::empty_state_labels::EmptyStateLabels;
use super::geometry::{Point, Rect};
use super::layer_layout_logics::{Size, grid_column_count, sort_by_barycenter};
use super::layout_edges::{RoutingOptions, run_routing_chain};
use super::layout_geometry::normalize_coordinates;
use super::layout_result::LayoutResult;
use super::layout_types::{
    CardDetail, CardProperties, ContainerRect, FrameDetail, LayoutEdge, LayoutNode, Nodes,
};
use crate::view::deploy_model::{DeployModel, DeployUnit, UnitAt};

const CONTAINER_GAP: f64 = 48.0;
const OUTER_PADDING: f64 = 40.0;
/// Between two layers, where the edges run.
const ROW_GAP: f64 = 64.0;
/// The width a layer may take before a wider one is tried.
const MAX_LAYER_WIDTH: f64 = 1200.0;
const JOB_BAND_ID: &str = "__job_band__";
const UNCLASSIFIED_ID: &str = "__unclassified__";

/// A container before it has a place.
struct Group<'a> {
    id: &'a str,
    label: &'a str,
    /// Without a second unit of the same id: only one of the two would be drawn.
    units: Vec<MeasuredUnit<'a>>,
    kind_band: Option<&'a str>,
    realized_node_id: Option<&'a str>,
    /// Whether these are the units that realize nothing.
    is_unclassified: bool,
}

fn measured<'a>(deploy: &'a DeployModel, units: &[UnitAt]) -> Vec<MeasuredUnit<'a>> {
    let mut known = HashSet::new();
    let units = units.iter().map(|&at| &deploy[at]);
    let units = units.filter(|unit| known.insert(&unit.id));
    units
        .map(|unit| (unit, measure_deploy_unit(unit)))
        .collect()
}

impl<'a> Group<'a> {
    fn new(deploy: &'a DeployModel, container: &'a DeployContainer) -> Self {
        Self {
            id: &container.service_id,
            label: &container.service_label,
            units: measured(deploy, &container.units),
            kind_band: container.kind_band.as_deref(),
            realized_node_id: container.node_id.as_deref(),
            is_unclassified: false,
        }
    }

    /// A unit that realizes several services has a card in the container of each.
    fn node_key(&self, unit: &DeployUnit) -> String {
        match self.is_unclassified {
            true => unit.id.clone(),
            false => format!("{}::{}", self.id, unit.id),
        }
    }
}

/// How far each container is from one nothing depends on, by the longest way. The
/// containers of a cycle stay where the way into it put them.
fn assign_layers<'a>(ids: &[&'a str], edges: &'a [DeployGhostEdge]) -> HashMap<&'a str, usize> {
    let mut layers: HashMap<&str, usize> = ids.iter().map(|&id| (id, 0)).collect();
    let mut in_degrees = layers.clone();
    let mut successors: HashMap<&str, Vec<&str>> = HashMap::new();
    for edge in edges {
        let (from, to) = (edge.from.as_str(), edge.to.as_str());
        if layers.contains_key(from) && layers.contains_key(to) {
            *in_degrees.entry(to).or_default() += 1;
            successors.entry(from).or_default().push(to);
        }
    }
    let roots = ids.iter().copied().filter(|id| in_degrees[id] == 0);
    let mut queue: VecDeque<&str> = roots.collect();
    let mut done = HashSet::new();
    while let Some(id) = queue.pop_front() {
        if !done.insert(id) {
            continue;
        }
        let next = layers[id] + 1;
        for &successor in successors.get(id).into_iter().flatten() {
            let layer = layers.entry(successor).or_default();
            *layer = next.max(*layer);
            let left = in_degrees.entry(successor).or_default();
            *left -= 1;
            if *left == 0 {
                queue.push_back(successor);
            }
        }
    }
    layers
}

/// The straight line between two containers: down or up between layers, and across
/// within one.
fn ghost_edge_points(from: &Rect, to: &Rect) -> (Point, Point) {
    let (a, b) = (from.centre(), to.centre());
    let at = |x, y| Point { x, y };
    if from.y < to.y {
        (at(a.x, from.bottom()), at(b.x, to.y))
    } else if from.y > to.y {
        (at(a.x, from.y), at(b.x, to.bottom()))
    } else if from.x < to.x {
        (at(from.right(), a.y), at(to.x, b.y))
    } else {
        (at(from.x, a.y), at(to.right(), b.y))
    }
}

fn node_at(id: String, rect: Rect, card: CardDetail) -> LayoutNode {
    LayoutNode {
        id,
        rect,
        ghost: false,
        ghost_band: None,
        source_path: None,
        card: Rc::new(card),
        degraded_boundaries: Vec::new(),
    }
}

fn card_of(unit: &DeployUnit) -> CardDetail {
    let description = deploy_unit_description(unit);
    CardDetail {
        kind: unit.kind.clone(),
        model_id: Some(unit.id.clone()),
        label: unit.name().into(),
        has_description: description.is_some_and(|text| !text.is_empty()),
        properties: CardProperties {
            description: description.map(String::from),
            ..CardProperties::default()
        },
        ..CardDetail::default()
    }
}

/// Where a block of containers ends.
struct Block {
    bottom: f64,
    right: f64,
}

/// The containers and cards placed so far.
struct Placement<'a> {
    width_budget: f64,
    nodes: Nodes,
    containers: Vec<ContainerRect>,
    /// The middle of each placed container, which the layers below are sorted by.
    centres: HashMap<&'a str, f64>,
    width_bound: bool,
}

impl<'a> Placement<'a> {
    /// Places `groups` side by side from `x`, `y`, in as many rows as they need.
    fn place_group_block(&mut self, groups: &[&Group<'a>], x: f64, y: f64) -> Block {
        let columns = grid_column_count(groups.len(), None);
        let mut column = 0;
        let mut at = Point { x, y };
        let mut height = 0.0f64;
        let mut right = x;
        for group in groups {
            let grid = layout_container_units(&group.units, group.label, self.width_budget);
            self.width_bound |= grid.width_bound;
            let size = grid.size;
            let is_row_full = column >= columns;
            if at.x > x && (is_row_full || at.x + size.width > x + self.width_budget) {
                self.width_bound |= !is_row_full;
                at = Point {
                    x,
                    y: at.y + height + CONTAINER_GAP,
                };
                height = 0.0;
                column = 0;
            }
            self.containers.push(ContainerRect {
                id: group.id.into(),
                rect: Rect {
                    x: at.x,
                    y: at.y,
                    width: size.width,
                    height: size.height,
                },
                detail: FrameDetail {
                    label: group.label.into(),
                    kind_band: group.kind_band.map(String::from),
                    realized_node_id: group.realized_node_id.map(String::from),
                    ..FrameDetail::default()
                },
                ..ContainerRect::default()
            });
            self.place_units(group, &grid.rows, at);
            self.centres.insert(group.id, at.x + size.width / 2.0);
            height = height.max(size.height);
            at.x += size.width + CONTAINER_GAP;
            column += 1;
            right = right.max(at.x - CONTAINER_GAP);
        }
        Block {
            bottom: at.y + height,
            right,
        }
    }

    fn place_units(&mut self, group: &Group, rows: &[&[MeasuredUnit]], container: Point) {
        let mut y = container.y + CONTAINER_PADDING_TOP;
        for row in rows {
            let mut x = container.x + CONTAINER_PADDING_X;
            for &(unit, Size { width, height }) in *row {
                let rect = Rect {
                    x,
                    y,
                    width,
                    height,
                };
                let key = group.node_key(unit);
                let node = node_at(key.clone(), rect, card_of(unit));
                self.nodes.set(key, node);
                x += width + NODE_GAP;
            }
            y += row_height(row) + NODE_GAP;
        }
    }
}

/// The part of a canvas that is the same at every width.
struct DeployCanvas<'a> {
    edges: &'a [DeployGhostEdge],
    /// The containers of each layer from the top, in the order of declaration.
    layers: Vec<Vec<&'a Group<'a>>>,
    predecessors: HashMap<&'a str, Vec<&'a str>>,
    jobs: Vec<&'a Group<'a>>,
    job_band_label: &'a str,
    unclassified: Option<Group<'a>>,
}

impl<'a> DeployCanvas<'a> {
    fn new(
        deploy: &'a DeployModel,
        slice: &'a DeployViewSlice,
        groups: &'a [Group<'a>],
        labels: &'a EmptyStateLabels,
    ) -> Self {
        // Where a job would be in a layer depends on what it realizes and says
        // nothing about the job.
        let (jobs, others): (Vec<&Group>, Vec<&Group>) = groups
            .iter()
            .partition(|group| group.kind_band == Some(JOB_KIND));
        let ids: Vec<&str> = others.iter().map(|group| group.id).collect();
        let layer_of = assign_layers(&ids, &slice.ghost_edges);
        let mut layers: BTreeMap<usize, Vec<&Group>> = BTreeMap::new();
        for group in others {
            layers.entry(layer_of[group.id]).or_default().push(group);
        }
        let mut predecessors: HashMap<&str, Vec<&str>> = HashMap::new();
        for edge in &slice.ghost_edges {
            let (from, to) = (edge.from.as_str(), edge.to.as_str());
            if layer_of.contains_key(from) && layer_of.contains_key(to) {
                predecessors.entry(to).or_default().push(from);
            }
        }
        let units = &slice.unclassified_units;
        Self {
            edges: &slice.ghost_edges,
            layers: layers.into_values().collect(),
            predecessors,
            jobs,
            job_band_label: labels.deploy_job_band(),
            unclassified: (!units.is_empty()).then(|| Group {
                id: UNCLASSIFIED_ID,
                label: labels.deploy_unclassified(),
                units: measured(deploy, units),
                kind_band: None,
                realized_node_id: None,
                is_unclassified: true,
            }),
        }
    }

    fn place(&self, width_budget: f64) -> LayoutResult {
        let mut placement = Placement {
            width_budget,
            nodes: Nodes::default(),
            containers: Vec::new(),
            centres: HashMap::new(),
            width_bound: false,
        };
        let mut y = OUTER_PADDING;
        let mut width = 0.0f64;
        for (order, layer) in self.layers.iter().enumerate() {
            let sorted = (order > 0).then(|| {
                let (before, centres) = (&self.predecessors, &placement.centres);
                sort_by_barycenter(layer, |group| group.id, before, centres)
            });
            let layer = sorted.as_ref().unwrap_or(layer);
            let block = placement.place_group_block(layer, OUTER_PADDING, y);
            width = width.max(block.right + OUTER_PADDING);
            y = block.bottom + ROW_GAP;
        }
        if !self.jobs.is_empty() {
            let band = self.place_job_band(&mut placement, y);
            width = width.max(band.right() + OUTER_PADDING);
            y = band.bottom() + ROW_GAP;
        }
        let height = match &self.unclassified {
            Some(group) => {
                let block = placement.place_group_block(&[group], OUTER_PADDING, y);
                width = width.max(block.right + OUTER_PADDING);
                block.bottom + OUTER_PADDING
            }
            None => y - ROW_GAP + OUTER_PADDING,
        };

        let Placement {
            mut nodes,
            mut containers,
            width_bound,
            ..
        } = placement;
        let mut edges = self.straight_edges(&containers);
        route_deploy_edges(&containers, &mut edges);
        normalize_coordinates(&mut containers, &mut nodes, &mut edges);
        // A route may run outside every container.
        let corners = containers.iter().map(|frame| Point {
            x: frame.rect.right(),
            y: frame.rect.bottom(),
        });
        let corners = corners.chain(edges.iter().flat_map(LayoutEdge::path));
        let (width, height) = corners.fold((width, height), |(width, height), corner| {
            (
                width.max(corner.x + OUTER_PADDING),
                height.max(corner.y + OUTER_PADDING),
            )
        });
        LayoutResult {
            nodes,
            edges,
            containers,
            width,
            height,
            width_bound,
            ..LayoutResult::default()
        }
    }

    /// The containers of the jobs with a frame around them, whose place it answers.
    fn place_job_band(&self, placement: &mut Placement<'a>, top: f64) -> Rect {
        let left = OUTER_PADDING + CONTAINER_PADDING_X;
        let block = placement.place_group_block(&self.jobs, left, top + CONTAINER_PADDING_TOP);
        let band = Rect {
            x: OUTER_PADDING,
            y: top,
            width: block.right - OUTER_PADDING + CONTAINER_PADDING_X,
            height: block.bottom - top + CONTAINER_PADDING_BOTTOM,
        };
        placement.containers.push(ContainerRect {
            id: JOB_BAND_ID.into(),
            rect: band,
            detail: FrameDetail {
                label: self.job_band_label.into(),
                // The ghosts are drawn first, so this is behind the containers.
                ghost: true,
                kind_band: Some(JOB_KIND.into()),
                ..FrameDetail::default()
            },
            ..ContainerRect::default()
        });
        band
    }

    fn straight_edges(&self, containers: &[ContainerRect]) -> Vec<LayoutEdge> {
        let places = containers
            .iter()
            .map(|frame| (frame.id.as_str(), &frame.rect));
        let places: HashMap<&str, &Rect> = places.collect();
        let edges = self.edges.iter().filter_map(|edge| {
            let from = places.get(edge.from.as_str())?;
            let to = places.get(edge.to.as_str())?;
            let (from, to) = ghost_edge_points(from, to);
            let mut line = LayoutEdge::straight(edge.from.clone(), edge.to.clone(), from, to);
            line.detail.label = edge.label.clone();
            line.detail.diff_state = edge.diff_state.clone();
            Some(line)
        });
        edges.collect()
    }
}

/// Routes the edges around the containers, which are the cards here: what is inside
/// one adds nothing, and the frame around the jobs is in no edge's way.
fn route_deploy_edges(containers: &[ContainerRect], edges: &mut [LayoutEdge]) {
    let boxes = containers.iter().filter(|frame| !frame.detail.ghost);
    let boxes = boxes.map(|frame| {
        let node = node_at(frame.id.clone(), frame.rect, CardDetail::default());
        (frame.id.clone(), node)
    });
    let mut boxes: Nodes = boxes.collect();
    let options = RoutingOptions {
        expanded_frames: None,
        grouped: false,
        ports: None,
        enclosure: None,
        labels: &|_, _| Vec::new(),
    };
    let mut band = BandRouting::default();
    run_routing_chain(&mut boxes, edges, &[], &options, &mut band);
    // They are drawn as ghosts, but the chain leaves a ghost where it is.
    for edge in edges {
        edge.ghost = true;
    }
}

/// The placement at the width that gives the best canvas.
pub fn layout_deploy(
    deploy: &DeployModel,
    slice: &DeployViewSlice,
    labels: &EmptyStateLabels,
) -> LayoutResult {
    let containers = slice.containers.iter();
    let groups: Vec<Group> = containers.map(|own| Group::new(deploy, own)).collect();
    let canvas = DeployCanvas::new(deploy, slice, &groups, labels);
    let size = |result: &LayoutResult| CanvasSize {
        width: result.width,
        height: result.height,
        exhausted: !result.width_bound,
    };
    search_width_budget(MAX_LAYER_WIDTH, |budget| canvas.place(budget), size).0
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn edges(pairs: &[(&str, &str)]) -> Value {
        let edges = pairs
            .iter()
            .map(|(from, to)| json!({ "from": from, "to": to }));
        edges.collect()
    }

    fn container(id: &str, units: &[&str]) -> Value {
        let units = units.iter();
        let units = units.map(|id| json!({ "kind": "oci", "id": id, "properties": {} }));
        json!({ "serviceId": id, "serviceLabel": id, "units": units.collect::<Value>() })
    }

    fn lay_out(
        mut containers: Vec<Value>,
        mut unclassified: Value,
        ghost_edges: Value,
    ) -> LayoutResult {
        let mut units = Vec::new();
        let lists = containers.iter_mut().map(|own| &mut own["units"]);
        for unit in lists
            .chain([&mut unclassified])
            .flat_map(|list| list.as_array_mut().unwrap())
        {
            units.push(unit.take());
            *unit = json!(units.len() - 1);
        }
        let deploy: DeployModel =
            serde_json::from_value(json!({ "blocks": [], "units": units })).unwrap();
        let slice = json!({
            "deployLabel": "",
            "containers": containers,
            "unclassifiedUnits": unclassified,
            "ghostEdges": ghost_edges,
        });
        let slice: DeployViewSlice = serde_json::from_value(slice).unwrap();
        layout_deploy(&deploy, &slice, &EmptyStateLabels::default())
    }

    #[test]
    fn a_layer_is_the_longest_way_and_a_cycle_does_not_hang() {
        let layers = |pairs| {
            let edges: Vec<DeployGhostEdge> = serde_json::from_value(edges(pairs)).unwrap();
            let layers = assign_layers(&["a", "b", "c"], &edges);
            ["a", "b", "c"].map(|id| layers[id])
        };
        assert_eq!(layers(&[("a", "c"), ("a", "b"), ("b", "c")]), [0, 1, 2]);
        assert_eq!(layers(&[("a", "b"), ("b", "c"), ("c", "b")]), [0, 1, 0]);
        assert_eq!(layers(&[("a", "elsewhere"), ("b", "b")]), [0, 0, 0]);
    }

    #[test]
    fn a_unit_has_a_card_in_each_container_and_one_in_each() {
        let containers = vec![container("a", &["x", "x"]), container("b", &["x"])];
        let unclassified = json!([{ "kind": "oci", "id": "y", "properties": {} }]);
        let result = lay_out(containers, unclassified, edges(&[]));
        let cards = result.nodes.entries().iter();
        let cards: Vec<(&str, &str)> = cards
            .map(|(key, node)| (key.as_str(), node.model_id()))
            .collect();
        assert_eq!(cards, [("a::x", "x"), ("b::x", "x"), ("y", "y")]);
        assert_eq!(
            result.containers[0].rect.height,
            result.containers[1].rect.height
        );
    }

    #[test]
    fn jobs_stand_in_a_frame_below_what_depends_on_them() {
        let mut job = container("job", &["nightly"]);
        job["kindBand"] = "job".into();
        let result = lay_out(
            vec![job, container("a", &["x"])],
            json!([]),
            edges(&[("job", "a")]),
        );
        let ids: Vec<&str> = result.containers.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, ["a", "job", JOB_BAND_ID]);
        let [above, job, band] = [0, 1, 2].map(|at| result.containers[at].rect);
        assert!(above.bottom() < band.y && band.y < job.y);
        assert!(band.bottom() > job.bottom());
        assert!(result.edges[0].ghost);
    }
}
