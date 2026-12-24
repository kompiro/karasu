//! The marks that tell a crossing from a connection (`crossing-marks.ts`):
//! a hop arc where two edges cross, a count where edges join a shared spine, and
//! the band that shows how many edges a stretch of the spine carries.

use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;

use serde::{Deserialize, Serialize};

use super::geometry::{Bounds, EPS, Point, Segment, by_value, point_pairs, value_key};
use super::layout_types::LayoutEdge;
use super::spatial_grid::{BoxGrid, choose_cell_size};
use crate::ordered_map::OrderedMap;

const TRUNK_BAND_BASE: f64 = 2.0;
const TRUNK_BAND_PITCH: f64 = 3.0;
const TRUNK_BAND_MAX_STEPS: usize = 8;
/// What a hop keeps clear of the band it crosses.
const BAND_CLEARANCE: f64 = 3.0;
/// How far beside a band a hop still counts as on it.
const BAND_MARGIN: f64 = 2.0;
pub const HOP_RADIUS: f64 = 6.0;
/// Crossings closer than this along one segment share a hop.
const HOP_CLUSTER_GAP: f64 = HOP_RADIUS * 2.0;
pub const JUNCTION_CHIP_RADIUS: f64 = 9.0;
/// How far a count moves along the spine at a time to get off a crossing.
const JUNCTION_SLIDE: f64 = JUNCTION_CHIP_RADIUS + 10.0;
const JUNCTION_SLIDE_STEPS: usize = 8;

/// The fields of a `LayoutEdge` the marks depend on.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Edge {
    from_point: Point,
    to_point: Point,
    #[serde(default)]
    waypoints: Vec<Point>,
    #[serde(default)]
    cyclic: bool,
    #[serde(default)]
    ghost: bool,
    #[serde(default)]
    band: bool,
    trunk_id: Option<String>,
    out_trunk_id: Option<String>,
    trunk_join: Option<usize>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HopMark {
    pub x: f64,
    pub y: f64,
    pub half_width: f64,
    /// Degrees, 0 for a horizontal edge.
    pub angle: f64,
    pub edge: usize,
    /// The arc's height where [`HOP_RADIUS`] is too low.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ry: Option<f64>,
}

impl HopMark {
    /// The points where the arc meets the line of its edge.
    pub fn ends(&self) -> [Point; 2] {
        let (sin, cos) = self.angle.to_radians().sin_cos();
        [-self.half_width, self.half_width].map(|along| Point {
            x: self.x + along * cos,
            y: self.y + along * sin,
        })
    }
}

#[derive(Debug, Serialize)]
pub struct JunctionMark {
    pub x: f64,
    pub y: f64,
    pub edge: usize,
    pub count: usize,
    pub edges: Vec<usize>,
}

#[derive(Debug, Serialize)]
pub struct TrunkBand {
    pub points: Vec<Point>,
    pub count: usize,
    pub edge: usize,
    pub edges: Vec<usize>,
}

#[derive(Debug, Serialize)]
pub struct CrossingMarks {
    pub hops: Vec<HopMark>,
    pub junctions: Vec<JunctionMark>,
    pub bands: Vec<TrunkBand>,
}

impl CrossingMarks {
    /// Names the edges by their place in a longer list, which `kept` was taken from.
    pub fn renumber(&mut self, kept: &[usize]) {
        let hops = self.hops.iter_mut().map(|hop| &mut hop.edge);
        let junctions = self.junctions.iter_mut();
        let junctions =
            junctions.flat_map(|mark| [&mut mark.edge].into_iter().chain(&mut mark.edges));
        let bands = self.bands.iter_mut();
        let bands = bands.flat_map(|band| [&mut band.edge].into_iter().chain(&mut band.edges));
        for edge in hops.chain(junctions).chain(bands) {
            *edge = kept[*edge];
        }
    }
}

pub fn compute_crossing_marks(edges: &[Edge]) -> CrossingMarks {
    // A cyclic edge and a ghost outside the ghost band carry no marks.
    let marked = || {
        let all = edges.iter().enumerate();
        all.filter(|(_, edge)| !edge.cyclic && (!edge.ghost || edge.band))
    };
    let mut hops = hops_of(&segments_of(marked()));
    let trunks = trunks_of(marked());
    let mut junctions = junctions_of(&trunks);
    let mut bands: Vec<TrunkBand> = trunks.iter().flat_map(bands_of).collect();
    clear_marks_of_bands(&mut hops, &mut junctions, &bands, &trunks);

    junctions.sort_by(|a, b| by_value(a.y, b.y).then(by_value(a.x, b.x)));
    bands.sort_by(|a, b| {
        let (p, q) = (a.points[0], b.points[0]);
        by_value(p.y, q.y)
            .then(by_value(p.x, q.x))
            .then(a.count.cmp(&b.count))
    });
    CrossingMarks {
        hops,
        junctions,
        bands,
    }
}

impl From<&LayoutEdge> for Edge {
    fn from(edge: &LayoutEdge) -> Self {
        Self {
            from_point: edge.from_point,
            to_point: edge.to_point,
            waypoints: edge.bends().to_vec(),
            cyclic: edge.cyclic,
            ghost: edge.ghost,
            band: edge.band,
            trunk_id: edge.trunk_id.clone(),
            out_trunk_id: edge.out_trunk_id.clone(),
            trunk_join: edge.trunk_join,
        }
    }
}

/// The points an edge is drawn through.
fn route(edge: &Edge) -> Vec<Point> {
    let mut points = vec![edge.from_point];
    points.extend(&edge.waypoints);
    points.push(edge.to_point);
    points
}

// Hops

/// A segment and the index of its edge.
struct EdgeSegment {
    edge: usize,
    line: Segment,
}

fn segments_of<'a>(edges: impl Iterator<Item = (usize, &'a Edge)>) -> Vec<EdgeSegment> {
    edges
        .flat_map(|(index, edge)| {
            let lines: Vec<_> = point_pairs(&route(edge))
                .filter_map(|(a, b)| Segment::new(a, b))
                .map(|line| EdgeSegment { edge: index, line })
                .collect();
            lines
        })
        .collect()
}

fn segment_grid(segments: &[EdgeSegment]) -> BoxGrid {
    let extent = Bounds::around(segments.iter().flat_map(|s| s.line.bounds.corners()));
    let lengths = segments.iter().map(|s| s.line.length).collect();
    let mut grid = BoxGrid::new(choose_cell_size(lengths, &extent), &extent);
    for (id, segment) in segments.iter().enumerate() {
        grid.insert(id, &segment.line.bounds);
    }
    grid
}

/// A crossing on the segment that carries its hop.
struct Crossing {
    /// The place along the segment's direction.
    along: f64,
    point: Point,
}

/// The crossings by the segment that carries the hop: the more horizontal of the
/// two, or that of the earlier edge. Segments come in the order their first
/// crossing is found in, which decides between equal hops at one point.
fn crossings_by_host(segments: &[EdgeSegment]) -> Vec<(usize, Vec<Crossing>)> {
    let mut by_host: OrderedMap<usize, Vec<Crossing>> = OrderedMap::default();
    let mut grid = segment_grid(segments);
    for (i, first) in segments.iter().enumerate() {
        let mut candidates = grid.query(&first.line.bounds);
        candidates.retain(|&j| j > i);
        candidates.sort_unstable();
        for j in candidates {
            let second = &segments[j];
            if first.edge == second.edge || !first.line.bounds.meets(&second.line.bounds) {
                continue;
            }
            let Some(point) = first.line.crossing(&second.line) else {
                continue;
            };
            let (flat, other) = (first.line.direction.x, second.line.direction.x);
            let first_hosts =
                flat > other + EPS || ((flat - other).abs() < EPS && first.edge <= second.edge);
            let host = if first_hosts { i } else { j };
            let direction = segments[host].line.direction;
            by_host.or_default(host).push(Crossing {
                along: point.x * direction.x + point.y * direction.y,
                point,
            });
        }
    }
    by_host.into_entries()
}

/// Rounds float noise away, so that hops at one point are seen as such.
fn round(value: f64) -> f64 {
    (value * 1e6).round() / 1e6
}

/// One hop per cluster of crossings and per point, the widest, from top to bottom.
fn hops_of(segments: &[EdgeSegment]) -> Vec<HopMark> {
    let mut by_point: HashMap<(u64, u64), HopMark> = HashMap::new();
    for (host, mut crossings) in crossings_by_host(segments) {
        crossings.sort_by(|a, b| by_value(a.along, b.along));
        let EdgeSegment { edge, line } = &segments[host];
        let angle = round(line.direction.y.atan2(line.direction.x) * 180.0 / PI);
        for cluster in crossings.chunk_by(|a, b| b.along - a.along <= HOP_CLUSTER_GAP) {
            let (from, to) = (cluster[0].point, cluster[cluster.len() - 1].point);
            let hop = HopMark {
                x: round((from.x + to.x) / 2.0),
                y: round((from.y + to.y) / 2.0),
                half_width: round((to.x - from.x).hypot(to.y - from.y) / 2.0 + HOP_RADIUS),
                angle,
                edge: *edge,
                ry: None,
            };
            let key = (value_key(hop.x), value_key(hop.y));
            let wider = |known: &HopMark| hop.half_width > known.half_width;
            if by_point.get(&key).is_none_or(wider) {
                by_point.insert(key, hop);
            }
        }
    }
    let mut hops: Vec<_> = by_point.into_values().collect();
    hops.sort_by(|a, b| by_value(a.y, b.y).then(by_value(a.x, b.x)));
    hops
}

// Trunks

/// Where an edge joins or leaves a spine.
struct Elbow {
    y: f64,
    edge: usize,
}

/// A vertical spine that edges share. In a fan-in they join it and share its end
/// at the target; in a fan-out they share its end at the source and leave it.
struct Trunk {
    x: f64,
    elbows: Vec<Elbow>,
    /// The shared end, and the x of the point the route goes on to from there.
    end_y: f64,
    entry_x: f64,
    out: bool,
}

/// The trunks in the order their first edge comes in. That edge's route decides
/// where the shared end is.
fn trunks_of<'a>(edges: impl Iterator<Item = (usize, &'a Edge)>) -> Vec<Trunk> {
    let mut trunks: OrderedMap<(bool, &str, u64), Trunk> = OrderedMap::default();
    for (index, edge) in edges {
        let Some(last) = edge.waypoints.len().checked_sub(1) else {
            continue;
        };
        let (out, id, default_join) = match (&edge.trunk_id, &edge.out_trunk_id) {
            (Some(id), _) => (false, id, 0),
            (None, Some(id)) => (true, id, last),
            (None, None) => continue,
        };
        let join = edge.trunk_join.unwrap_or(default_join);
        // The router never names a waypoint that is not there.
        let Some(&at) = edge.waypoints.get(join) else {
            continue;
        };
        let elbow = Elbow {
            y: at.y,
            edge: index,
        };
        let key = (out, id.as_str(), value_key(at.x));
        if let Some(trunk) = trunks.get_mut(&key) {
            trunk.elbows.push(elbow);
            continue;
        }
        // From the elbow to the shared end, and on to the node there.
        let points = route(edge);
        let towards_end: Vec<Point> = if out {
            points[..=join + 1].iter().rev().copied().collect()
        } else {
            points[join + 1..].to_vec()
        };
        let on_spine = towards_end
            .iter()
            .take_while(|p| (p.x - at.x).abs() < EPS)
            .count();
        let end = towards_end[on_spine - 1];
        let beyond = towards_end.get(on_spine).unwrap_or(&end);
        let trunk = Trunk {
            x: at.x,
            elbows: vec![elbow],
            end_y: end.y,
            entry_x: beyond.x,
            out,
        };
        trunks.set(key, trunk);
    }
    let entries = trunks.into_entries().into_iter();
    entries.map(|(_, trunk)| trunk).collect()
}

/// The side of its shared end a spine runs to.
#[derive(Clone, Copy, PartialEq)]
enum Arm {
    Above,
    Below,
}

impl Trunk {
    fn arm_of(&self, y: f64) -> Option<Arm> {
        if y > self.end_y + EPS {
            Some(Arm::Below)
        } else if y < self.end_y - EPS {
            Some(Arm::Above)
        } else {
            None
        }
    }

    /// How far `y` is from the shared end.
    fn reach(&self, y: f64) -> f64 {
        (y - self.end_y).abs()
    }

    /// The edges whose stretch between elbow and shared end contains `y`.
    fn carried_at(&self, y: f64) -> Vec<usize> {
        let end = self.end_y;
        let on_stretch = |elbow: &&Elbow| elbow.y.min(end) < y && y < elbow.y.max(end);
        let carried = self.elbows.iter().filter(on_stretch);
        carried.map(|elbow| elbow.edge).collect()
    }

    /// The heights the spine lies between.
    fn extent(&self) -> (f64, f64) {
        let ys = || self.elbows.iter().map(|elbow| elbow.y);
        (
            ys().fold(self.end_y, f64::min),
            ys().fold(self.end_y, f64::max),
        )
    }
}

/// A count at each elbow the spine goes on past. The farthest elbow on an arm is
/// a corner and gets one only when two edges meet there.
fn junctions_of(trunks: &[Trunk]) -> Vec<JunctionMark> {
    let mut seen = HashSet::new();
    let mut junctions = Vec::new();
    for trunk in trunks {
        for elbow in &trunk.elbows {
            let Some(arm) = trunk.arm_of(elbow.y) else {
                continue;
            };
            let reaches = || {
                let on_arm = trunk.elbows.iter().map(|e| e.y);
                on_arm
                    .filter(|&y| trunk.arm_of(y) == Some(arm))
                    .map(|y| trunk.reach(y))
            };
            let head = reaches().fold(0.0, f64::max);
            let at_head = reaches().filter(|reach| (reach - head).abs() < EPS).count();
            let joins = trunk.reach(elbow.y) < head - EPS || at_head >= 2;
            if !joins || !seen.insert((value_key(trunk.x), value_key(elbow.y))) {
                continue;
            }
            // Just past the elbow, on the side of the shared end.
            let past = match arm {
                Arm::Below => elbow.y - EPS * 10.0,
                Arm::Above => elbow.y + EPS * 10.0,
            };
            let edges = trunk.carried_at(past);
            junctions.push(JunctionMark {
                x: trunk.x,
                y: elbow.y,
                edge: elbow.edge,
                count: edges.len(),
                edges,
            });
        }
    }
    junctions.sort_by(|a, b| by_value(a.y, b.y).then(by_value(a.x, b.x)));
    junctions
}

// Bands

/// A band per stretch of the spine that carries the same two or more edges. The
/// run from the shared end to its node belongs to the last stretch, or is a band
/// of its own where the spine reaches the end from both sides.
fn bands_of(trunk: &Trunk) -> Vec<TrunkBand> {
    let &Trunk {
        x, end_y, entry_x, ..
    } = trunk;
    let band = |mut points: Vec<Point>, edges: Vec<usize>| {
        // Drawn the way the edges travel.
        if trunk.out {
            points.reverse();
        }
        TrunkBand {
            points,
            count: edges.len(),
            edge: edges[0],
            edges,
        }
    };
    let run_end = Point {
        x: entry_x,
        y: end_y,
    };
    let has_run = (entry_x - x).abs() > EPS;
    let both_ways = trunk.elbows.iter().any(|elbow| elbow.y < end_y)
        && trunk.elbows.iter().any(|elbow| elbow.y > end_y);

    let mut cuts: Vec<f64> = trunk.elbows.iter().map(|elbow| elbow.y).collect();
    cuts.push(end_y);
    cuts.sort_by(|&a, &b| by_value(a, b));
    let mut bands = Vec::new();
    for ends in cuts.windows(2) {
        let (y0, y1) = (ends[0], ends[1]);
        if y1 - y0 < EPS {
            continue;
        }
        let edges = trunk.carried_at((y0 + y1) / 2.0);
        if edges.len() < 2 {
            continue;
        }
        let (from, to) = if trunk.reach(y0) > trunk.reach(y1) {
            (y0, y1)
        } else {
            (y1, y0)
        };
        let mut points = vec![Point { x, y: from }, Point { x, y: to }];
        if trunk.reach(to) < EPS && has_run && !both_ways {
            points.push(run_end);
        }
        bands.push(band(points, edges));
    }
    if has_run && both_ways {
        let edges = trunk.elbows.iter().map(|elbow| elbow.edge).collect();
        bands.push(band(vec![Point { x, y: end_y }, run_end], edges));
    }
    bands
}

/// Half the width of the band that carries `count` edges.
pub fn band_half_width(count: usize) -> f64 {
    let steps = count.saturating_sub(1).min(TRUNK_BAND_MAX_STEPS);
    (TRUNK_BAND_BASE + steps as f64 * TRUNK_BAND_PITCH) / 2.0
}

/// Whether the hop lies on the band, which is `half` px wide either side.
fn on_band(hop: &HopMark, band: &TrunkBand, half: f64) -> bool {
    point_pairs(&band.points).any(|(a, b)| {
        let within = |at: f64, p: f64, q: f64| at > p.min(q) - EPS && at < p.max(q) + EPS;
        if (a.x - b.x).abs() < EPS {
            (hop.x - a.x).abs() <= half + BAND_MARGIN && within(hop.y, a.y, b.y)
        } else {
            (hop.y - a.y).abs() <= half + BAND_MARGIN && within(hop.x, a.x, b.x)
        }
    })
}

// Keeping the marks readable over the bands

/// Widens the hops that lie on a band so they rise out of it, then moves the
/// counts that cover a hop.
fn clear_marks_of_bands(
    hops: &mut [HopMark],
    junctions: &mut [JunctionMark],
    bands: &[TrunkBand],
    trunks: &[Trunk],
) {
    if hops.is_empty() {
        return;
    }
    let mut grid = hop_grid(hops);
    // Per hop, half the width of the widest band it lies on.
    let mut widest = vec![0.0; hops.len()];
    for band in bands {
        let half = band_half_width(band.count);
        let reach = half + BAND_MARGIN + EPS;
        let around = Bounds::around(band.points.iter().copied());
        for i in grid.query(&around.grown(reach, reach)) {
            if half > widest[i] && on_band(&hops[i], band, half) {
                widest[i] = half;
            }
        }
    }
    for (hop, half) in hops.iter_mut().zip(widest) {
        if half > 0.0 {
            hop.half_width = hop.half_width.max(half + BAND_CLEARANCE);
            hop.ry = Some(HOP_RADIUS.max(half + BAND_CLEARANCE));
        }
    }

    // A count covers no hop farther away than this.
    let (reach_x, reach_y) = hops.iter().fold((0.0_f64, 0.0_f64), |(x, y), hop| {
        let (cover_x, cover_y) = cover_reach(hop);
        (x.max(cover_x), y.max(cover_y))
    });
    let slide = JUNCTION_SLIDE * JUNCTION_SLIDE_STEPS as f64;
    for i in 0..junctions.len() {
        let mark = &junctions[i];
        let spine = spine_of(mark, trunks);
        let (low, high) = spine.unwrap_or((mark.y, mark.y));
        let tried = Bounds {
            min_x: mark.x,
            min_y: low.min(mark.y - slide),
            max_x: mark.x,
            max_y: high.max(mark.y + slide),
        };
        let mut near = grid.query(&tried.grown(reach_x, reach_y));
        near.sort_unstable();
        let near: Vec<&HopMark> = near.into_iter().map(|i| &hops[i]).collect();
        if let Some(y) = place_off_crossings(i, &near, junctions, spine) {
            junctions[i].y = y;
        }
    }
}

/// The hops' centres.
fn hop_grid(hops: &[HopMark]) -> BoxGrid {
    let center = |hop: &HopMark| Bounds::around([Point { x: hop.x, y: hop.y }]);
    let extent = Bounds::around(hops.iter().flat_map(|hop| center(hop).corners()));
    let widths = hops.iter().map(|hop| hop.half_width * 2.0).collect();
    let mut grid = BoxGrid::new(choose_cell_size(widths, &extent), &extent);
    for (id, hop) in hops.iter().enumerate() {
        grid.insert(id, &center(hop));
    }
    grid
}

/// How near the centre of a count has to be to cover the hop's arc.
fn cover_reach(hop: &HopMark) -> (f64, f64) {
    (
        JUNCTION_CHIP_RADIUS + hop.half_width,
        JUNCTION_CHIP_RADIUS + hop.ry.unwrap_or(HOP_RADIUS) + 2.0,
    )
}

/// The heights the count may move between: those of the trunk it was made for.
fn spine_of(mark: &JunctionMark, trunks: &[Trunk]) -> Option<(f64, f64)> {
    let own = |trunk: &&Trunk| {
        (trunk.x - mark.x).abs() <= EPS && trunk.elbows.iter().any(|elbow| elbow.edge == mark.edge)
    };
    trunks.iter().find(own).map(Trunk::extent)
}

/// Where count `index` moves to when it covers a crossing: the nearest place on
/// its spine that is off every crossing, and off the other counts if there is
/// one, away from the crossing before towards it. `None` where it stays.
fn place_off_crossings(
    index: usize,
    hops: &[&HopMark],
    junctions: &[JunctionMark],
    spine: Option<(f64, f64)>,
) -> Option<f64> {
    let mark = &junctions[index];
    let covered_by = |y: f64| {
        hops.iter().find(|hop| {
            let (reach_x, reach_y) = cover_reach(hop);
            (hop.x - mark.x).abs() < reach_x && (hop.y - y).abs() < reach_y
        })
    };
    let clash = covered_by(mark.y)?;
    let away = if clash.y >= mark.y { -1.0 } else { 1.0 };
    let mut places: Vec<f64> = Vec::new();
    for step in 1..=JUNCTION_SLIDE_STEPS {
        for direction in [away, -away] {
            let y = mark.y + direction * step as f64 * JUNCTION_SLIDE;
            let y = spine.map_or(y, |(low, high)| y.max(low).min(high));
            if (y - mark.y).abs() > EPS && !places.iter().any(|place| (place - y).abs() < EPS) {
                places.push(y);
            }
        }
    }
    places.retain(|&y| covered_by(y).is_none());
    let off_counts = |y: &f64| {
        junctions.iter().enumerate().all(|(i, other)| {
            i == index
                || (other.x - mark.x).abs() >= JUNCTION_CHIP_RADIUS * 2.0
                || (other.y - y).abs() >= JUNCTION_CHIP_RADIUS * 2.0
        })
    };
    let best = places.iter().copied().find(off_counts);
    best.or(places.first().copied())
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use crate::answers::crossing_marks;

    fn marks(edges: Value) -> Value {
        serde_json::to_value(crossing_marks(&edges.to_string()).unwrap()).unwrap()
    }

    fn line(x0: f64, y0: f64, x1: f64, y1: f64) -> Value {
        json!({ "fromPoint": { "x": x0, "y": y0 }, "toPoint": { "x": x1, "y": y1 } })
    }

    /// From (0, `y`) over a spine at x = 100 to (200, 300).
    fn stub(y: f64) -> Value {
        let mut edge = line(0.0, y, 200.0, 300.0);
        edge["waypoints"] = json!([{ "x": 100, "y": y }, { "x": 100, "y": 300 }]);
        edge["trunkId"] = json!("t");
        edge
    }

    #[test]
    fn puts_one_hop_on_the_horizontal_edge_for_crossings_close_together() {
        let vertical = |x| line(x, 0.0, x, 100.0);
        let found = marks(json!([
            vertical(20.0),
            vertical(30.0),
            vertical(60.0),
            line(0.0, 50.0, 100.0, 50.0),
        ]));
        assert_eq!(
            found["hops"],
            json!([
                { "x": 25.0, "y": 50.0, "halfWidth": 11.0, "angle": 0.0, "edge": 3 },
                { "x": 60.0, "y": 50.0, "halfWidth": 6.0, "angle": 0.0, "edge": 3 },
            ])
        );
    }

    #[test]
    fn counts_the_edges_where_they_join_a_spine() {
        let found = marks(json!([stub(0.0), stub(100.0), stub(200.0)]));
        assert_eq!(found["hops"], json!([]));
        assert_eq!(
            found["junctions"],
            json!([
                { "x": 100.0, "y": 100.0, "edge": 1, "count": 2, "edges": [0, 1] },
                { "x": 100.0, "y": 200.0, "edge": 2, "count": 3, "edges": [0, 1, 2] },
            ])
        );
        let last = json!([{ "x": 100.0, "y": 200.0 }, { "x": 100.0, "y": 300.0 }, { "x": 200.0, "y": 300.0 }]);
        assert_eq!(found["bands"].as_array().unwrap().len(), 2);
        assert_eq!(found["bands"][1]["points"], last);
    }

    #[test]
    fn raises_a_hop_out_of_a_band_and_moves_the_count_off_it() {
        let crossing = line(50.0, 105.0, 150.0, 105.0);
        let found = marks(json!([stub(0.0), stub(100.0), stub(200.0), crossing]));
        // Two edges: a band 2.5 px either side, 3 px clearance; the arc is higher anyway.
        assert_eq!(found["hops"][0]["ry"], json!(6.0));
        // Up, away from the crossing: the first step is 19 px.
        assert_eq!(found["junctions"][0]["y"], json!(81.0));
    }

    #[test]
    fn leaves_out_cyclic_edges_and_ghosts_outside_the_band() {
        let flat = line(0.0, 50.0, 100.0, 50.0);
        for (fields, hops) in [
            (json!({}), 1),
            (json!({ "cyclic": true }), 0),
            (json!({ "ghost": true }), 0),
            (json!({ "ghost": true, "band": true }), 1),
        ] {
            let mut edge = line(50.0, 0.0, 50.0, 100.0);
            let given = fields.as_object().unwrap().clone();
            edge.as_object_mut().unwrap().extend(given);
            let found = marks(json!([flat, edge]));
            assert_eq!(found["hops"].as_array().unwrap().len(), hops, "{fields}");
        }
    }

    #[test]
    fn answers_nothing_for_what_is_no_list_of_edges() {
        assert!(crossing_marks("{}").is_err());
        assert_eq!(marks(json!([]))["hops"], json!([]));
    }
}
