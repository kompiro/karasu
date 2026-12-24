//! Gives the horizontal runs that share a channel between two rows a lane each
//! (`edge-routing-lanes.ts`).

use std::collections::{BTreeMap, BTreeSet, HashMap};

use super::band_routing::{RoutingCanvas, is_peripheral_edge};
use super::geometry::{EPS, Rect, by_value, value_key};
use super::layout_types::{LayoutEdge, Nodes};
use crate::ordered_map::OrderedMap;

/// The distance between two lanes of a channel. Two runs in one lane keep it too,
/// so that their ends do not read as a junction.
pub const LANE_PITCH: f64 = 14.0;
const CONTAINER_LABEL_HEIGHT: f64 = 30.0;

/// The part of the frame around every card that the routes may use; infinite
/// where there is no such frame.
#[derive(Clone, Copy, Debug)]
pub struct ChannelLimits {
    /// The bottom of the frame's title strip.
    pub ceiling: f64,
    pub floor: f64,
    pub left: f64,
    pub right: f64,
}

pub const NO_CHANNEL_LIMITS: ChannelLimits = ChannelLimits {
    ceiling: f64::NEG_INFINITY,
    floor: f64::INFINITY,
    left: f64::NEG_INFINITY,
    right: f64::INFINITY,
};

pub fn channel_limits_of(frame: Option<&Rect>) -> ChannelLimits {
    frame.map_or(NO_CHANNEL_LIMITS, |frame| ChannelLimits {
        ceiling: frame.y + CONTAINER_LABEL_HEIGHT,
        floor: frame.bottom(),
        left: frame.x,
        right: frame.right(),
    })
}

/// A horizontal run between two bends whose other segments are vertical.
#[derive(Clone, Debug, PartialEq)]
pub struct ChannelRun {
    pub edge: usize,
    /// The run goes from this waypoint to the next.
    pub i: usize,
    pub y: f64,
    pub left_x: f64,
    pub right_x: f64,
    pub lane: usize,
}

/// The band between two rows of obstacles, and the runs in it.
#[derive(Debug)]
pub struct Channel {
    /// The bottom of the nearest obstacle above, or minus infinity.
    pub upper: f64,
    /// The top of the nearest obstacle below, or infinity.
    pub lower: f64,
    pub runs: Vec<ChannelRun>,
    /// How many lanes the runs need.
    pub lanes: usize,
}

impl Channel {
    pub fn is_bounded(&self) -> bool {
        self.upper.is_finite() && self.lower.is_finite()
    }
}

fn channel_runs_of(index: usize, edge: &LayoutEdge) -> Vec<ChannelRun> {
    let path = edge.path();
    path.windows(4)
        .enumerate()
        .filter_map(|(i, points)| {
            let [before, a, b, after] = [points[0], points[1], points[2], points[3]];
            let runs = (a.y - b.y).abs() <= EPS
                && (a.x - b.x).abs() > EPS
                && (before.x - a.x).abs() <= EPS
                && (after.x - b.x).abs() <= EPS;
            runs.then_some(ChannelRun {
                edge: index,
                i,
                y: a.y,
                left_x: a.x.min(b.x),
                right_x: a.x.max(b.x),
                lane: 0,
            })
        })
        .collect()
}

/// The channels the edges run through, with a lane for each run. The runs of one
/// bundle that are drawn on the same pixels share theirs.
pub fn collect_channels(
    nodes: &Nodes,
    edges: &[LayoutEdge],
    which: &[usize],
    frames: &[Rect],
    limits: &ChannelLimits,
) -> Vec<Channel> {
    let cards = nodes.values().map(|node| node.rect);
    let mut obstacles: Vec<(f64, f64)> = cards
        .chain(frames.iter().copied())
        .map(|r| (r.y, r.bottom()))
        .collect();
    let lines = [limits.ceiling, limits.floor].into_iter();
    obstacles.extend(lines.filter(|y| y.is_finite()).map(|y| (y, y)));

    let mut bands: OrderedMap<(u64, u64), Vec<ChannelRun>> = OrderedMap::default();
    for &at in which {
        if is_peripheral_edge(&edges[at]) {
            continue;
        }
        for run in channel_runs_of(at, &edges[at]) {
            let (upper, lower) = band_around(run.y, &obstacles);
            let band = (value_key(upper), value_key(lower));
            bands.or_default(band).push(run);
        }
    }
    let channel = |((upper, lower), mut runs): ((u64, u64), Vec<ChannelRun>)| {
        let lanes = assign_lanes(&mut runs, edges);
        Channel {
            upper: f64::from_bits(upper),
            lower: f64::from_bits(lower),
            runs,
            lanes,
        }
    };
    bands.into_entries().into_iter().map(channel).collect()
}

/// The bottom of the nearest obstacle above `y` and the top of the nearest below.
fn band_around(y: f64, obstacles: &[(f64, f64)]) -> (f64, f64) {
    let mut band = (f64::NEG_INFINITY, f64::INFINITY);
    for &(top, bottom) in obstacles {
        if bottom <= y + EPS {
            band.0 = band.0.max(bottom);
        }
        if top >= y - EPS {
            band.1 = band.1.min(top);
        }
    }
    band
}

/// Puts each run into the first lane that is free from its left end on, and
/// answers how many lanes that takes.
fn assign_lanes(runs: &mut [ChannelRun], edges: &[LayoutEdge]) -> usize {
    runs.sort_by(|a, b| by_value(a.left_x, b.left_x).then(by_value(a.right_x, b.right_x)));
    let mut lane_ends: Vec<f64> = Vec::new();
    let mut bundle_lanes = HashMap::new();
    for run in runs {
        let pixels = [run.y, run.left_x, run.right_x].map(value_key);
        let shared = edges[run.edge].bundle().map(|bundle| (bundle, pixels));
        if let Some(&lane) = shared.and_then(|key| bundle_lanes.get(&key)) {
            run.lane = lane;
            continue;
        }
        let free = |&end: &f64| end + LANE_PITCH <= run.left_x;
        run.lane = lane_ends.iter().position(free).unwrap_or(lane_ends.len());
        match lane_ends.get_mut(run.lane) {
            Some(end) => *end = run.right_x,
            None => lane_ends.push(run.right_x),
        }
        if let Some(key) = shared {
            bundle_lanes.insert(key, run.lane);
        }
    }
    lane_ends.len()
}

/// Moves the runs of each channel onto its lanes, around its middle, or away
/// from the row where the channel is open on one side. A run the phase does not
/// move holds its place, and the others keep a lane's distance from it.
pub fn distribute_channel_lanes(
    canvas: &RoutingCanvas,
    edges: &mut [LayoutEdge],
    which: &[usize],
    frames: &[Rect],
) {
    for channel in collect_channels(canvas.nodes, edges, which, frames, &canvas.limits) {
        if channel.lanes < 2 {
            continue;
        }
        let lane_ys = lane_ys(&channel, edges);
        let (moved, held): (Vec<&ChannelRun>, Vec<&ChannelRun>) = channel
            .runs
            .iter()
            .partition(|run| canvas.phase.routes(&edges[run.edge]));
        let any_held = !held.is_empty();
        let mut occupied: Vec<ChannelRun> = held.into_iter().cloned().collect();
        let mut bundle_ys: HashMap<(String, usize), f64> = HashMap::new();
        for run in moved {
            let edge = &mut edges[run.edge];
            let bundle = edge.bundle().map(|bundle| (bundle.to_string(), run.lane));
            let shared = bundle.as_ref().and_then(|key| bundle_ys.get(key)).copied();
            let y = shared.unwrap_or_else(|| {
                let base = lane_ys[run.lane];
                if any_held {
                    free_y(base, run, &occupied, &channel)
                } else {
                    base
                }
            });
            if let Some(key) = bundle {
                bundle_ys.insert(key, y);
            }
            if any_held {
                occupied.push(ChannelRun { y, ..run.clone() });
            }
            for bend in edge.waypoints.iter_mut().flatten().skip(run.i).take(2) {
                bend.y = y;
            }
        }
    }
}

/// The y of each lane of a channel.
fn lane_ys(channel: &Channel, edges: &[LayoutEdge]) -> Vec<f64> {
    let &Channel {
        upper,
        lower,
        lanes,
        ..
    } = channel;
    let count = lanes as f64;
    let ys = channel.runs.iter().map(|run| run.y);
    let y_of = |rank: usize| {
        let rank = rank as f64;
        if channel.is_bounded() {
            // A channel nobody reserved room in squeezes its lanes.
            let pitch = LANE_PITCH.min((lower - upper) / count);
            (upper + lower) / 2.0 + (rank - (count - 1.0) / 2.0) * pitch
        } else if lower.is_finite() {
            ys.clone().fold(f64::NEG_INFINITY, f64::max) - (count - 1.0 - rank) * LANE_PITCH
        } else if upper.is_finite() {
            ys.clone().fold(f64::INFINITY, f64::min) + rank * LANE_PITCH
        } else {
            channel.runs[0].y + (rank - (count - 1.0) / 2.0) * LANE_PITCH
        }
    };
    let ranks = lane_order(&channel.runs, lanes, edges);
    ranks.into_iter().map(y_of).collect()
}

/// `base`, or the nearest y that is whole lanes away from it and free, or else
/// the one with the most room.
fn free_y(base: f64, run: &ChannelRun, occupied: &[ChannelRun], channel: &Channel) -> f64 {
    let &Channel { upper, lower, .. } = channel;
    let near: Vec<f64> = occupied
        .iter()
        .filter(|other| other.left_x < run.right_x && run.left_x < other.right_x)
        .map(|other| other.y)
        .collect();
    if near.is_empty() {
        return base;
    }
    let clearance = |y: f64| {
        near.iter()
            .map(|o| (o - y).abs())
            .fold(f64::INFINITY, f64::min)
    };
    let free = |&y: &f64| {
        clearance(y) >= LANE_PITCH - EPS
            && y > upper + LANE_PITCH / 2.0 - EPS
            && y < lower - LANE_PITCH / 2.0 + EPS
    };
    if free(&base) {
        return base;
    }
    let steps = near.len() + 1;
    let at_pitch = (1..=steps)
        .map(|k| k as f64 * LANE_PITCH)
        .flat_map(|shift| [base - shift, base + shift])
        .find(free);
    at_pitch.unwrap_or_else(|| {
        let reach = steps as f64 * LANE_PITCH;
        let from = upper.max(base - reach);
        let to = lower.min(base + reach);
        // The cast turns what is below 0 into 0.
        let count = ((to - from).floor() + 1.0) as usize;
        (0..count)
            .map(|k| from + k as f64)
            .filter(|&y| y > upper && y < lower)
            .fold(base, |best, y| {
                if clearance(y) > clearance(best) {
                    y
                } else {
                    best
                }
            })
    })
}

/// The place of each lane from top to bottom. Where one run carries on upwards
/// from the x at which another carries on downwards, the first one's lane goes
/// above, or the two verticals would lie on each other between the lanes. Lanes
/// whose requests contradict each other stay together in their own order.
pub fn lane_order(runs: &[ChannelRun], lanes: usize, edges: &[LayoutEdge]) -> Vec<usize> {
    // The lanes whose runs carry on upwards and downwards from each end.
    let mut ends: BTreeMap<i64, [BTreeSet<usize>; 2]> = BTreeMap::new();
    for run in runs {
        let path = edges[run.edge].path();
        for (end, beyond) in [(run.i + 1, run.i), (run.i + 2, run.i + 3)] {
            let (end, beyond) = (path[end], path[beyond]);
            let dy = beyond.y - end.y;
            if (beyond.x - end.x).abs() <= EPS && dy.abs() > EPS {
                let sides = ends.entry((end.x / EPS).round() as i64).or_default();
                sides[usize::from(dy > 0.0)].insert(run.lane);
            }
        }
    }
    let mut below = vec![BTreeSet::new(); lanes];
    for [up, down] in ends.values() {
        for &upper in up {
            below[upper].extend(down.iter().copied().filter(|&lower| lower != upper));
        }
    }

    // The lanes that ask to be below each other, by the lowest of them.
    let component = components(&below);
    let mut members: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for (lane, &first) in component.iter().enumerate() {
        members.entry(first).or_default().push(lane);
    }
    let mut above: BTreeMap<usize, BTreeSet<usize>> = BTreeMap::new();
    for (upper, lowers) in below.iter().enumerate() {
        for &lower in lowers {
            if component[upper] != component[lower] {
                let waits = above.entry(component[lower]).or_default();
                waits.insert(component[upper]);
            }
        }
    }
    let mut rank = vec![0; lanes];
    let mut position = 0;
    while let Some(next) = members
        .keys()
        .copied()
        .find(|first| above.get(first).is_none_or(BTreeSet::is_empty))
    {
        for lane in members.remove(&next).unwrap_or_default() {
            rank[lane] = position;
            position += 1;
        }
        for waits in above.values_mut() {
            waits.remove(&next);
        }
    }
    rank
}

/// For each node of a graph, the lowest one it can reach and be reached from.
fn components(next: &[BTreeSet<usize>]) -> Vec<usize> {
    let mut previous = vec![Vec::new(); next.len()];
    for (from, tos) in next.iter().enumerate() {
        for &to in tos {
            previous[to].push(from);
        }
    }
    // Kosaraju: along the edges in the order of leaving, then against them.
    let mut left = Vec::new();
    let mut seen = vec![false; next.len()];
    for root in 0..next.len() {
        let mut stack = vec![(root, false)];
        while let Some((node, leaving)) = stack.pop() {
            if leaving {
                left.push(node);
            } else if !std::mem::replace(&mut seen[node], true) {
                stack.push((node, true));
                stack.extend(next[node].iter().map(|&to| (to, false)));
            }
        }
    }
    let mut component = vec![usize::MAX; next.len()];
    for root in left.into_iter().rev() {
        let mut found = Vec::new();
        let mut stack = vec![root];
        while let Some(node) = stack.pop() {
            if component[node] == usize::MAX {
                component[node] = root;
                found.push(node);
                stack.extend(&previous[node]);
            }
        }
        let first = found.iter().copied().min().unwrap_or(root);
        for node in found {
            component[node] = first;
        }
    }
    component
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, nodes, p, rect};
    use super::*;

    fn route(from_y: f64, y: f64, to_y: f64, x1: f64, x2: f64) -> LayoutEdge {
        edge("a", "b", &[p(x1, from_y), p(x1, y), p(x2, y), p(x2, to_y)])
    }

    #[test]
    fn runs_that_overlap_take_lanes_and_a_bundle_shares_one() {
        let nodes = nodes(&[
            ("a", rect(0.0, 0.0, 400.0, 40.0)),
            ("b", rect(0.0, 140.0, 400.0, 40.0)),
        ]);
        let mut edges = vec![
            route(40.0, 90.0, 140.0, 10.0, 100.0),
            route(40.0, 90.0, 140.0, 50.0, 200.0),
            route(40.0, 90.0, 140.0, 300.0, 350.0),
            route(40.0, 90.0, 140.0, 50.0, 200.0),
        ];
        edges[1].trunk_id = Some("t".into());
        edges[3].trunk_id = Some("t".into());
        let channels = collect_channels(&nodes, &edges, &[0, 1, 2, 3], &[], &NO_CHANNEL_LIMITS);
        assert_eq!(channels.len(), 1);
        let channel = &channels[0];
        assert_eq!(
            (channel.upper, channel.lower, channel.lanes),
            (40.0, 140.0, 2)
        );
        let lanes: Vec<_> = channel.runs.iter().map(|r| (r.edge, r.lane)).collect();
        assert_eq!(lanes, [(0, 0), (1, 1), (3, 1), (2, 0)]);
        let limits = channel_limits_of(Some(&rect(0.0, 0.0, 500.0, 120.0)));
        let channels = collect_channels(&nodes, &edges, &[0], &[], &limits);
        assert_eq!(channels[0].lower, 120.0);
    }

    #[test]
    fn the_run_that_goes_up_is_above_the_one_that_goes_down() {
        // The first ends at 100 and goes down there; the second comes from above.
        let edges = [
            route(0.0, 50.0, 100.0, 0.0, 100.0),
            route(0.0, 50.0, 100.0, 100.0, 200.0),
        ];
        let run = |edge, lane| ChannelRun {
            lane,
            ..channel_runs_of(edge, &edges[edge]).remove(0)
        };
        let order = lane_order(&[run(0, 0), run(1, 1)], 2, &edges);
        assert_eq!(order, [1, 0]);
    }

    #[test]
    fn components_are_what_reaches_each_other() {
        let next = [vec![1], vec![2], vec![1, 3], vec![]].map(BTreeSet::from_iter);
        assert_eq!(components(&next), [0, 1, 1, 3]);
    }
}
