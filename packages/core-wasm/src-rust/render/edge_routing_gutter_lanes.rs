//! Gives the vertical corridors beside the content a lane each, or one for all
//! that share an end (`edge-routing-gutter-lanes.ts`).

use std::hash::Hash;

use super::band_routing::{RoutingCanvas, RoutingPhase, is_peripheral_edge};
use super::edge_routing_groups::{
    GUTTER_GAP, TRUNK_LANE_GAP, cmp_edge_id, content_bounds, max_trunk_x_of,
};
use super::geometry::{Point, by_value, value_key};
use super::layout_types::{LayoutEdge, path_through};
use crate::ordered_map::OrderedMap;

pub fn distribute_gutter_lanes(canvas: &RoutingCanvas, edges: &mut [LayoutEdge], which: &[usize]) {
    if canvas.nodes.is_empty() {
        return;
    }
    let content = content_bounds(canvas);
    let right_base = content.max_right + GUTTER_GAP;
    let left_base = content.min_left - GUTTER_GAP;
    let max_trunk_x = right_base.max(max_trunk_x_of(edges, which));

    let mut right = Vec::new();
    let mut left = Vec::new();
    // The outermost corridors that this phase does not move.
    let mut held_right = f64::NEG_INFINITY;
    let mut held_left = f64::INFINITY;
    for &at in which {
        let edge = &edges[at];
        if is_peripheral_edge(edge) {
            continue;
        }
        let Some(corridor) = gutter_corridor(at, edge) else {
            continue;
        };
        let beyond_right = corridor.x > content.max_right;
        let beyond_left = corridor.x < content.min_left;
        if !canvas.phase.routes(edge) {
            if beyond_right {
                held_right = held_right.max(corridor.x);
            } else if beyond_left {
                held_left = held_left.min(corridor.x);
            }
        } else if edge.bundle().is_none() {
            if beyond_right {
                right.push(corridor);
            } else if beyond_left {
                left.push(corridor);
            }
        }
    }

    let mut ids = BundleIds {
        next: 0,
        prefix: match canvas.phase {
            RoutingPhase::Canvas => "",
            RoutingPhase::Band => "band-",
        },
    };
    let units = bundle_gutter_corridors(right, edges, &mut ids);
    assign_gutter_lanes(units, edges, |lane| {
        if held_right.is_finite() {
            max_trunk_x.max(held_right) + (lane + 1.0) * TRUNK_LANE_GAP
        } else if lane == 0.0 {
            right_base
        } else {
            max_trunk_x + lane * TRUNK_LANE_GAP
        }
    });
    let units = bundle_gutter_corridors(left, edges, &mut ids);
    assign_gutter_lanes(units, edges, |lane| {
        if held_left.is_finite() {
            left_base.min(held_left) - (lane + 1.0) * TRUNK_LANE_GAP
        } else {
            left_base - lane * TRUNK_LANE_GAP
        }
    });
}

/// The vertical corridor of an edge's route.
#[derive(Clone, Copy, Debug)]
struct GutterCorridor {
    edge: usize,
    /// The corridor goes from this waypoint to the next.
    i: usize,
    x: f64,
    lo: f64,
    hi: f64,
}

/// The first vertical between two bends of a route.
fn gutter_corridor(at: usize, edge: &LayoutEdge) -> Option<GutterCorridor> {
    let bends = edge.bends();
    let i = bends
        .windows(2)
        .position(|pair| pair[0].x == pair[1].x && pair[0].y != pair[1].y)?;
    let (a, b) = (bends[i], bends[i + 1]);
    Some(GutterCorridor {
        edge: at,
        i,
        x: a.x,
        lo: a.y.min(b.y),
        hi: a.y.max(b.y),
    })
}

/// The corridors that take one lane, and the stretch they fill together.
struct LaneUnit {
    members: Vec<GutterCorridor>,
    lo: f64,
    hi: f64,
}

impl LaneUnit {
    fn of(members: Vec<GutterCorridor>) -> Self {
        let lo = members.iter().map(|m| m.lo).fold(f64::INFINITY, f64::min);
        let hi = members.iter().map(|m| m.hi);
        let hi = hi.fold(f64::NEG_INFINITY, f64::max);
        Self { members, lo, hi }
    }
}

/// Numbers the bundles, so that each has an id of its own.
struct BundleIds {
    next: usize,
    prefix: &'static str,
}

impl BundleIds {
    fn new_id(&mut self, node: &str, way: &str) -> String {
        let id = format!("{node}#lane-{way}-{}{}", self.prefix, self.next);
        self.next += 1;
        id
    }
}

fn group_by<K: Clone + Eq + Hash>(
    corridors: Vec<GutterCorridor>,
    key: impl Fn(&GutterCorridor) -> K,
) -> Vec<Vec<GutterCorridor>> {
    let mut groups: OrderedMap<K, Vec<GutterCorridor>> = OrderedMap::default();
    for corridor in corridors {
        groups.or_default(key(&corridor)).push(corridor);
    }
    let groups = groups.into_entries().into_iter();
    groups.map(|(_, group)| group).collect()
}

/// The points as part of a key.
fn points_key(points: &[Point]) -> Vec<(u64, u64)> {
    let key = |p: &Point| (value_key(p.x), value_key(p.y));
    points.iter().map(key).collect()
}

/// Bundles the corridors whose routes are the same from the corridor's far end
/// on, then of the rest those whose routes are the same up to its near end.
/// Edges of different kinds are drawn differently and never share one.
fn bundle_gutter_corridors(
    corridors: Vec<GutterCorridor>,
    edges: &mut [LayoutEdge],
    ids: &mut BundleIds,
) -> Vec<LaneUnit> {
    let mut units = Vec::new();
    let into_target = group_by(corridors, |corridor| {
        let edge = &edges[corridor.edge];
        let (near, far) = edge.bends().split_at(corridor.i + 2);
        let tail = path_through(near[corridor.i + 1], far, edge.to_point);
        let mut points = points_key(&tail);
        // The corridor's x is what the lane decides.
        points[0].0 = 0;
        (edge.kind.as_deref(), edge.to.as_str(), points)
    });
    let mut rest = Vec::new();
    for group in into_target {
        if group.len() < 2 {
            rest.extend(group);
            continue;
        }
        let id = ids.new_id(&edges[group[0].edge].to, "in");
        for corridor in &group {
            let edge = &mut edges[corridor.edge];
            edge.trunk_id = Some(id.clone());
            edge.trunk_join = Some(corridor.i);
            edge.group_backward = Some(false);
        }
        units.push(LaneUnit::of(group));
    }

    let out_of_source = group_by(rest, |corridor| {
        let edge = &edges[corridor.edge];
        let (near, _) = edge.bends().split_at(corridor.i);
        let head = path_through(edge.from_point, near, edge.bends()[corridor.i]);
        let mut points = points_key(&head);
        points[corridor.i + 1].0 = 0;
        (edge.kind.as_deref(), edge.from.as_str(), points)
    });
    for group in out_of_source {
        if group.len() >= 2 {
            let id = ids.new_id(&edges[group[0].edge].from, "out");
            for corridor in &group {
                let edge = &mut edges[corridor.edge];
                edge.out_trunk_id = Some(id.clone());
                edge.trunk_join = Some(corridor.i + 1);
                edge.group_backward = Some(false);
            }
        }
        units.push(LaneUnit::of(group));
    }
    units
}

/// Puts each unit into the first lane whose last unit ends above it.
fn assign_gutter_lanes(
    mut units: Vec<LaneUnit>,
    edges: &mut [LayoutEdge],
    lane_x: impl Fn(f64) -> f64,
) {
    units.sort_by(|a, b| {
        let first = |unit: &LaneUnit| &edges[unit.members[0].edge];
        by_value(a.lo, b.lo)
            .then(by_value(a.hi, b.hi))
            .then_with(|| cmp_edge_id(first(a), first(b)))
    });
    let mut lane_ends: Vec<f64> = Vec::new();
    for unit in units {
        let free = lane_ends.iter().position(|&end| end <= unit.lo);
        let lane = free.unwrap_or_else(|| {
            lane_ends.push(unit.hi);
            lane_ends.len() - 1
        });
        lane_ends[lane] = unit.hi;
        let x = lane_x(lane as f64);
        for corridor in unit.members {
            let bends = edges[corridor.edge].waypoints.iter_mut().flatten();
            for bend in bends.skip(corridor.i).take(2) {
                bend.x = x;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::edge_routing_lanes::NO_CHANNEL_LIMITS;
    use super::super::layout_types::samples::{edge, nodes, p, rect};
    use super::super::obstacle_index::ObstacleIndex;
    use super::*;

    fn gutter(from: &str, to: &str, y1: f64, y2: f64) -> LayoutEdge {
        let path = [p(100.0, y1), p(128.0, y1), p(128.0, y2), p(100.0, y2)];
        edge(from, to, &path)
    }

    #[test]
    fn overlapping_corridors_part_and_those_into_one_card_share() {
        let nodes = nodes(&[("card", rect(0.0, 0.0, 100.0, 40.0))]);
        let canvas = RoutingCanvas {
            nodes: &nodes,
            expanded_frames: None,
            frames: &[],
            obstacles: &ObstacleIndex::build(&nodes, &[], None),
            ports: None,
            limits: NO_CHANNEL_LIMITS,
            phase: RoutingPhase::Canvas,
        };
        let mut edges = vec![
            gutter("a", "x", 0.0, 100.0),
            gutter("b", "y", 50.0, 200.0),
            gutter("c", "y", 80.0, 200.0),
            gutter("d", "z", 210.0, 300.0),
        ];
        distribute_gutter_lanes(&canvas, &mut edges, &[0, 1, 2, 3]);
        let xs: Vec<f64> = edges.iter().map(|e| e.bends()[0].x).collect();
        assert_eq!(xs, [128.0, 152.0, 152.0, 128.0]);
        assert_eq!(edges[1].trunk_id.as_deref(), Some("y#lane-in-0"));
        assert_eq!(edges[2].trunk_id, edges[1].trunk_id);
        assert_eq!(edges[0].trunk_id, None);
    }
}
