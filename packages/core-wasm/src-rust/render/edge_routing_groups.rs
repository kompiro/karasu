//! Routes the edges whose straight line is blocked: between two columns, round
//! their row, or through a gutter beside the content. Then bundles the ones that
//! share an end and spreads their ports (`edge-routing-groups.ts`).
//!
//! No route is applied that crosses a card or a foreign frame: an edge without a
//! clear one stays as it is.

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};

use super::band_routing::{RoutingCanvas, RoutingPhase, is_peripheral_edge};
use super::edge_routing_lanes::ChannelLimits;
use super::first_in_order::first_in_order;
use super::frame_geometry::frame_pieces;
use super::geometry::{
    Axis, EPS, Point, Rect, Stretch, by_value, count_polyline_crossings, point_pairs,
};
use super::layout_types::{End, LayoutEdge, LayoutNode, by_id, path_through};
use super::obstacle_index::ObstacleQuery;
use super::port_frame::{Side, attachable_spans, map_to_spans};
use crate::ordered_map::OrderedMap;

/// The gap between the outermost card or frame and a gutter.
pub const GUTTER_GAP: f64 = 28.0;
const HALF_GAP: f64 = GUTTER_GAP / 2.0;
/// The distance between two lanes of a gutter, or of a gap between two cards.
pub const TRUNK_LANE_GAP: f64 = 24.0;
/// How many of the nearest corridors an edge tries.
const MAX_CORRIDOR_TRIES: usize = 8;

/// What an edge can end on: a card, or the frame of an expanded container.
#[derive(Clone, Copy)]
struct EdgeBox<'a> {
    id: &'a str,
    rect: Rect,
}

fn box_of<'a>(canvas: &RoutingCanvas<'a>, id: &str) -> Option<EdgeBox<'a>> {
    let node = canvas.nodes.get(id).map(|n| (&n.id, n.rect));
    let expanded = || canvas.expanded_frames?.get(id).map(|f| (&f.id, f.rect));
    let (id, rect) = node.or_else(expanded)?;
    Some(EdgeBox { id, rect })
}

fn ends_of<'a>(canvas: &RoutingCanvas<'a>, edge: &LayoutEdge) -> Option<[EdgeBox<'a>; 2]> {
    Some([box_of(canvas, &edge.from)?, box_of(canvas, &edge.to)?])
}

fn right_port(rect: &Rect) -> Point {
    Point {
        x: rect.right(),
        y: rect.centre().y,
    }
}

pub fn cmp_edge_id(a: &LayoutEdge, b: &LayoutEdge) -> Ordering {
    by_id(&a.from, &b.from).then_with(|| by_id(&a.to, &b.to))
}

/// The leftmost and rightmost x of the content, which every gutter lane is
/// measured from.
pub struct ContentBounds {
    pub min_left: f64,
    pub max_right: f64,
}

pub fn content_bounds(canvas: &RoutingCanvas) -> ContentBounds {
    let cards = canvas.nodes.values().map(|node| &node.rect);
    // A ghost beside the enclosing frame must not push the gutters out of it.
    let cards = cards.filter(|rect| inside_limits(rect, &canvas.limits));
    let pieces = canvas.frames.iter().flat_map(|frame| frame_pieces(frame));
    let nothing = ContentBounds {
        min_left: f64::INFINITY,
        max_right: f64::NEG_INFINITY,
    };
    cards
        .chain(pieces)
        .fold(nothing, |bounds, r| ContentBounds {
            min_left: bounds.min_left.min(r.x),
            max_right: bounds.max_right.max(r.right()),
        })
}

fn inside_limits(rect: &Rect, limits: &ChannelLimits) -> bool {
    rect.x >= limits.left
        && rect.right() <= limits.right
        && rect.y >= limits.ceiling
        && rect.bottom() <= limits.floor
}

/// A vertical line to route along, and the side of a card that faces it.
#[derive(Clone, Copy)]
struct Gutter {
    x: f64,
    side: Side,
}

/// A candidate between two columns, and the cards that stand on it.
struct Corridor {
    x: f64,
    blockers: Vec<Rect>,
}

impl Corridor {
    /// Whether no card stands on it between `top` and `bottom`.
    fn may_clear(&self, top: f64, bottom: f64) -> bool {
        let blocks = |card: &Rect| card.y < bottom - EPS && card.bottom() > top + EPS;
        !self.blockers.iter().any(blocks)
    }
}

/// Routes every blocked edge the phase may move. `mark_backward` flags the edges
/// that run against the order of the groups, which only a grouped canvas has.
pub fn route_grouped_edges(
    canvas: &RoutingCanvas,
    edges: &mut [LayoutEdge],
    which: &[usize],
    mark_backward: bool,
) {
    if canvas.nodes.is_empty() {
        return;
    }
    let mut router = Router::new(canvas);

    // What is routed already, or held, occupies its columns too.
    for &at in which {
        let edge = &edges[at];
        let held = canvas.phase == RoutingPhase::Band && !canvas.phase.routes(edge);
        if is_peripheral_edge(edge) || !(edge.is_routed() || held) {
            continue;
        }
        if let Some(ends) = ends_of(canvas, edge) {
            router.claim(&edge.path(), &ends);
        }
    }

    for at in in_geometric_order(canvas, edges, which) {
        if !canvas.phase.routes(&edges[at]) || edges[at].is_routed() {
            continue;
        }
        let Some(ends) = ends_of(canvas, &edges[at]) else {
            continue;
        };
        let [from, to] = &ends;
        if mark_backward && to.rect.bottom() <= from.rect.y {
            edges[at].group_backward = Some(true);
        }
        let edge = &edges[at];
        let obstacles = canvas.obstacles.for_edge(edge);
        if !obstacles.segment_crosses(edge.from_point, edge.to_point) {
            router.claim(&[edge.from_point, edge.to_point], &ends);
            continue;
        }
        let task = Task {
            at,
            ends,
            obstacles,
        };
        if let Some(path) = router.route(&task, edges, which) {
            router.claim(&path, &task.ends);
            edges[at].set_path(&path);
        }
    }
}

/// The edges by where their cards are, then by id and kind, so that who gets
/// which corridor does not depend on the order of the source. The band's last.
fn in_geometric_order(canvas: &RoutingCanvas, edges: &[LayoutEdge], which: &[usize]) -> Vec<usize> {
    let key = |at: usize| match ends_of(canvas, &edges[at]) {
        Some([EdgeBox { rect: a, .. }, EdgeBox { rect: b, .. }]) => {
            [a.y.min(b.y), a.y.max(b.y), a.x.min(b.x), a.x.max(b.x)]
        }
        None => [f64::INFINITY, 0.0, 0.0, 0.0],
    };
    let mut keyed: Vec<([f64; 4], usize)> = which.iter().map(|&at| (key(at), at)).collect();
    keyed.sort_by(|(key_a, a), (key_b, b)| {
        let (a, b) = (&edges[*a], &edges[*b]);
        let mut coordinates = key_a.iter().zip(key_b).map(|(&x, &y)| by_value(x, y));
        a.band
            .cmp(&b.band)
            .then_with(|| coordinates.find(|o| o.is_ne()).unwrap_or(Ordering::Equal))
            .then_with(|| cmp_edge_id(a, b))
            .then_with(|| a.kind.cmp(&b.kind))
    });
    keyed.into_iter().map(|(_, at)| at).collect()
}

/// An edge to route.
struct Task<'a> {
    at: usize,
    ends: [EdgeBox<'a>; 2],
    obstacles: ObstacleQuery<'a>,
}

impl Task<'_> {
    /// The middle between the centres of the two boxes.
    fn mid_x(&self) -> f64 {
        let [from, to] = [self.ends[0].rect, self.ends[1].rect];
        (from.centre().x + to.x + to.width / 2.0) / 2.0
    }

    fn is_forward(&self) -> bool {
        self.ends[1].rect.y >= self.ends[0].rect.bottom()
    }

    fn is_backward(&self) -> bool {
        self.ends[0].rect.y >= self.ends[1].rect.bottom()
    }
}

/// The cards the channel at one end of a route is measured from.
#[derive(Clone, Copy, PartialEq)]
enum ChannelBasis {
    All,
    /// Only those the run from the card to the corridor passes.
    UnderRun,
}

/// How far from the middle of a card's side a stub may start.
#[derive(Clone, Copy, PartialEq)]
enum StubSeats {
    NearCentre,
    WholeSide,
}

/// One end of a route: from the port straight to the corridor, or through a
/// channel above or below the card.
#[derive(Clone, Copy)]
struct MixedEnd {
    port: Point,
    /// Whether the port is on the top or bottom, with a stub into the channel.
    through_channel: bool,
    /// Where this end meets the corridor.
    y: f64,
}

/// A stretch of y.
#[derive(Clone, Copy, Debug, PartialEq)]
struct YRange {
    lo: f64,
    hi: f64,
}

/// A gutter route, the gutter it is in and its corridor there, if it has one.
struct GutterRoute {
    path: Vec<Point>,
    gutter: usize,
    corridor: Option<YRange>,
}

struct Router<'a> {
    canvas: &'a RoutingCanvas<'a>,
    nodes: Vec<&'a LayoutNode>,
    corridors: Vec<Corridor>,
    /// The right gutter and the left one, and the corridors given out in each.
    gutters: [Gutter; 2],
    occupancy: [Vec<YRange>; 2],
    /// The channels between the rows.
    bands: Vec<YRange>,
    grid: RowGrid,
    claimed: ClaimRegister<'a>,
}

impl<'a> Router<'a> {
    fn new(canvas: &'a RoutingCanvas<'a>) -> Self {
        let nodes: Vec<&LayoutNode> = canvas.nodes.values().collect();
        let content = content_bounds(canvas);
        // Between columns only where no group's frame is: a lane there is not
        // clear by construction.
        let open = match canvas.phase {
            RoutingPhase::Canvas => canvas.frames.is_empty(),
            RoutingPhase::Band => !canvas.frames.iter().any(|frame| frame.group),
        };
        let xs = if open {
            corridor_candidates(&nodes)
        } else {
            Vec::new()
        };
        let row_cards = row_cards(&nodes, canvas.phase);
        let corridor = |x| Corridor {
            x,
            blockers: row_cards
                .iter()
                .copied()
                .filter(|card| x > card.x && x < card.right())
                .collect(),
        };
        Self {
            canvas,
            corridors: xs.into_iter().map(corridor).collect(),
            gutters: [
                Gutter {
                    x: content.max_right + GUTTER_GAP,
                    side: Side::Right,
                },
                Gutter {
                    x: content.min_left - GUTTER_GAP,
                    side: Side::Left,
                },
            ],
            occupancy: [Vec::new(), Vec::new()],
            bands: channel_bands_of(&row_cards),
            grid: RowGrid::new(&row_cards),
            claimed: ClaimRegister::default(),
            nodes,
        }
    }

    fn claim(&mut self, path: &[Point], ends: &[EdgeBox<'a>; 2]) {
        let segments = claimed_segments_of(path, ends, &self.bands);
        self.claimed.add(segments);
    }

    /// Whether no segment of the path lies on a claimed one.
    fn is_unclaimed(&self, path: &[Point], ends: &[EdgeBox<'a>; 2]) -> bool {
        let segments = claimed_segments_of(path, ends, &self.bands);
        !segments
            .iter()
            .any(|segment| self.claimed.conflicts(segment))
    }

    /// The first clear route: through the nearest corridors, beside the row,
    /// down a staircase, then through the cheaper gutter.
    fn route(
        &mut self,
        task: &Task<'a>,
        edges: &[LayoutEdge],
        which: &[usize],
    ) -> Option<Vec<Point>> {
        let ungrouped = self.canvas.frames.is_empty();
        let [from, to] = [task.ends[0].rect, task.ends[1].rect];
        let (mid, target) = (task.mid_x(), to.centre().x);
        let nearer = |a: f64, b: f64| {
            by_value((a - mid).abs(), (b - mid).abs())
                .then(by_value((a - target).abs(), (b - target).abs()))
                .then(by_value(a, b))
        };
        // Between the facing edges of the two cards; upside down for one row.
        let top = from.bottom().min(to.bottom());
        let bottom = from.y.max(to.y);

        // Those that cannot be clear count as tries too.
        let nearest = first_in_order(&self.corridors, MAX_CORRIDOR_TRIES, |a, b| nearer(a.x, b.x));
        let interior = nearest
            .into_iter()
            .filter(|corridor| corridor.may_clear(top, bottom))
            .find_map(|corridor| self.try_corridor_route(task, corridor.x, ChannelBasis::All));
        if interior.is_some() {
            return interior;
        }
        let settled = || settled_routes(self.canvas, edges, which, task.at);
        if ungrouped {
            let beside = (bottom < top)
                .then(|| self.try_same_row_channel_route(task, settled, StubSeats::NearCentre));
            let found = beside
                .flatten()
                .or_else(|| self.try_staircase_route(task, &edges[task.at]));
            if found.is_some() {
                return found;
            }
        }
        let gutter = self
            .cheapest_side(|gutter| plan_gutter_route(task, gutter))
            .or_else(|| self.cheapest_side(|gutter| self.plan_mixed_route(task, gutter)));
        if let Some(route) = gutter {
            self.occupancy[route.gutter].extend(route.corridor);
            return Some(route.path);
        }
        // The last resort before the line is left across a card.
        if ungrouped && bottom < top {
            self.try_same_row_channel_route(task, settled, StubSeats::WholeSide)
        } else if ungrouped && top < bottom {
            let mut lanes =
                free_column_lanes(&row_cards(&self.nodes, self.canvas.phase), top, bottom);
            lanes.sort_by(|&a, &b| nearer(a, b));
            lanes
                .into_iter()
                .find_map(|x| self.try_corridor_route(task, x, ChannelBasis::UnderRun))
        } else {
            None
        }
    }

    /// The shorter of the routes through the two gutters, each corridor already
    /// there that overlaps the new one counted as a lane further out. The right
    /// gutter wins a tie.
    fn cheapest_side(&self, plan: impl Fn(Gutter) -> Option<Vec<Point>>) -> Option<GutterRoute> {
        let mut best: Option<(f64, GutterRoute)> = None;
        for (gutter, occupied) in self.occupancy.iter().enumerate() {
            let Some(path) = plan(self.gutters[gutter]) else {
                continue;
            };
            let corridor = corridor_of_path(&path);
            let lanes = corridor.map_or(0, |own| {
                let overlaps = |r: &&YRange| r.hi.min(own.hi) - r.lo.max(own.lo) > EPS;
                occupied.iter().filter(overlaps).count()
            });
            let cost = path_length(&path) + 2.0 * lanes as f64 * TRUNK_LANE_GAP;
            if best.as_ref().is_none_or(|(least, _)| cost < least - 1e-9) {
                let route = GutterRoute {
                    path,
                    gutter,
                    corridor,
                };
                best = Some((cost, route));
            }
        }
        best.map(|(_, route)| route)
    }

    /// The middle of the channel below the box, or above it: between the box, or
    /// what stands beside it within `span`, and the nearest card or limit.
    fn channel_beside(&self, own: &EdgeBox, downward: bool, span: Option<[f64; 2]>) -> f64 {
        // Upwards is downwards with every y negated.
        let sign = if downward { 1.0 } else { -1.0 };
        let near_and_far = |rect: &Rect| {
            if downward {
                (rect.y, rect.bottom())
            } else {
                (-rect.bottom(), -rect.y)
            }
        };
        let in_span = |rect: &Rect| span.is_none_or(|[l, r]| rect.x < r && rect.right() > l);
        let cards: Vec<(f64, f64)> = self
            .nodes
            .iter()
            .filter(|node| node.id != own.id && in_span(&node.rect))
            .map(|node| near_and_far(&node.rect))
            .collect();
        let mut row_end = near_and_far(&own.rect).1;
        if span.is_some() {
            let reaches = |end: f64| {
                let mut beside = cards.iter();
                beside.find(|&&(near, far)| near < end - EPS && far > end + EPS)
            };
            while let Some(&(_, far)) = reaches(row_end) {
                row_end = far;
            }
        }
        let limits = &self.canvas.limits;
        let limit = if downward {
            limits.floor
        } else {
            -limits.ceiling
        };
        let nearest = cards
            .iter()
            .map(|&(near, _)| near)
            .chain([limit])
            .filter(|&near| near >= row_end - EPS)
            .fold(f64::INFINITY, f64::min);
        sign * if nearest == f64::INFINITY {
            row_end + GUTTER_GAP
        } else {
            (row_end + nearest) / 2.0
        }
    }

    /// One end of a route along `gutter`: straight out where that is clear, else
    /// through the channel towards the other end.
    fn mixed_end(
        &self,
        task: &Task<'a>,
        end: End,
        gutter: Gutter,
        basis: ChannelBasis,
    ) -> MixedEnd {
        if let Some(stub) = side_stub(task, end, gutter) {
            return stub;
        }
        let own = &task.ends[end as usize];
        let downward = (end == End::From) == task.is_forward();
        let span = (basis == ChannelBasis::UnderRun)
            .then(|| [own.rect.x.min(gutter.x), own.rect.right().max(gutter.x)]);
        let channel_y = self.channel_beside(own, downward, span);
        self.channel_stub(own, downward, channel_y, StubSeats::NearCentre)
    }

    /// A port on the top or bottom, at the middle or the nearest lane beside it
    /// whose way into the channel nobody claimed.
    fn channel_stub(
        &self,
        own: &EdgeBox,
        downward: bool,
        channel_y: f64,
        seats: StubSeats,
    ) -> MixedEnd {
        let rect = own.rect;
        let port_y = if downward { rect.bottom() } else { rect.y };
        let centre = rect.centre().x;
        let steps = match seats {
            StubSeats::WholeSide => (rect.width / 2.0 / TRUNK_LANE_GAP).ceil() as usize,
            StubSeats::NearCentre => 3,
        };
        let beside = (1..steps)
            .map(|k| k as f64 * TRUNK_LANE_GAP)
            .flat_map(|shift| [centre - shift, centre + shift]);
        let is_free = |&x: &f64| {
            let claim = vertical_claim(x, port_y, channel_y, &self.bands, None);
            x > rect.x && x < rect.right() && !self.claimed.conflicts(&claim)
        };
        let x = [centre].into_iter().chain(beside).find(is_free);
        MixedEnd {
            port: Point {
                x: x.unwrap_or(centre),
                y: port_y,
            },
            through_channel: true,
            y: channel_y,
        }
    }

    /// For two cards of one row: out of one's top or bottom, along the channel
    /// beside the row, and into the other. Of the two sides the one that crosses
    /// fewer of the routes that stay; on a tie the one that goes clockwise.
    fn try_same_row_channel_route(
        &self,
        task: &Task<'a>,
        settled: impl Fn() -> Vec<Vec<Point>>,
        seats: StubSeats,
    ) -> Option<Vec<Point>> {
        let [from, to] = &task.ends;
        let centres = [from.rect.centre().x, to.rect.centre().x];
        let left = centres[0].min(centres[1]);
        let right = centres[0].max(centres[1]);
        // The row as high as every card the route passes.
        let mut top = from.rect.y.min(to.rect.y);
        let mut bottom = from.rect.bottom().max(to.rect.bottom());
        let mut grew = true;
        while grew {
            grew = false;
            for Rect {
                y,
                height,
                x,
                width,
            } in self.nodes.iter().map(|node| node.rect)
            {
                let is_passed = x < right && x + width > left;
                let is_beside = y < bottom - EPS && y + height > top + EPS;
                if is_passed && is_beside && (y < top || y + height > bottom) {
                    top = top.min(y);
                    bottom = bottom.max(y + height);
                    grew = true;
                }
            }
        }
        let row = EdgeBox {
            id: "",
            rect: Rect {
                x: 0.0,
                y: top,
                width: 0.0,
                height: bottom - top,
            },
        };
        let leftward = centres[1] < centres[0];
        let mut clear = [leftward, !leftward].into_iter().filter_map(|downward| {
            let y = self.channel_beside(&row, downward, None);
            let stub = |own| self.channel_stub(own, downward, y, seats);
            let path = join_in_channel(stub(from), stub(to), y);
            (self.is_unclaimed(&path, &task.ends) && task.obstacles.polyline_clear(&path))
                .then_some(path)
        });
        let first = clear.next()?;
        let Some(second) = clear.next() else {
            return Some(first);
        };
        let settled = settled();
        let settled: Vec<&[Point]> = settled.iter().map(Vec::as_slice).collect();
        let crossed = |path: &[Point]| count_polyline_crossings(path, &settled);
        Some(if crossed(&second) < crossed(&first) {
            second
        } else {
            first
        })
    }

    /// A route through a gutter whose ends may go through a channel. Two cards of
    /// one row have no channel between them.
    fn plan_mixed_route(&self, task: &Task<'a>, gutter: Gutter) -> Option<Vec<Point>> {
        if !task.is_forward() && !task.is_backward() {
            return None;
        }
        let end = |end| self.mixed_end(task, end, gutter, ChannelBasis::All);
        let path = self.join_ends(end(End::From), gutter.x, end(End::To));
        task.obstacles.polyline_clear(&path).then_some(path)
    }

    /// The path from one end along the vertical at `x` to the other. Two ends in
    /// one channel meet there instead.
    fn join_ends(&self, from: MixedEnd, x: f64, to: MixedEnd) -> Vec<Point> {
        if let Some(y) = self.shared_channel_y(from, to) {
            return join_in_channel(from, to, y);
        }
        let elbow = |end: MixedEnd| {
            end.through_channel.then_some(Point {
                y: end.y,
                ..end.port
            })
        };
        let mut path = vec![from.port];
        path.extend(elbow(from));
        path.extend([Point { x, y: from.y }, Point { x, y: to.y }]);
        path.extend(elbow(to));
        path.push(to.port);
        path
    }

    fn shared_channel_y(&self, from: MixedEnd, to: MixedEnd) -> Option<f64> {
        if !from.through_channel || !to.through_channel {
            return None;
        }
        if (from.y - to.y).abs() < EPS {
            return Some(from.y);
        }
        let holds_both =
            |band: &&YRange| [from.y, to.y].iter().all(|&y| y > band.lo && y < band.hi);
        let band = self.bands.iter().find(holds_both)?;
        Some((band.lo + band.hi) / 2.0)
    }

    /// A route through the vertical at `x`, each end on the side that faces it. A
    /// card that stands across it has no such side.
    fn try_corridor_route(
        &self,
        task: &Task<'a>,
        x: f64,
        basis: ChannelBasis,
    ) -> Option<Vec<Point>> {
        let facing = |own: &EdgeBox| {
            let side = if x >= own.rect.right() {
                Side::Right
            } else if x <= own.rect.x {
                Side::Left
            } else {
                return None;
            };
            Some(Gutter { x, side })
        };
        let sides = [facing(&task.ends[0])?, facing(&task.ends[1])?];
        let has_channel = task.is_forward() || task.is_backward();
        let end = |end: End| {
            let gutter = sides[end as usize];
            side_stub(task, end, gutter)
                .or_else(|| has_channel.then(|| self.mixed_end(task, end, gutter, basis)))
        };
        let path = self.join_ends(end(End::From)?, x, end(End::To)?);
        (self.is_unclaimed(&path, &task.ends) && task.obstacles.polyline_clear(&path))
            .then_some(path)
    }

    /// For cards two or more rows apart: through one gap of every row between
    /// them, changing x in the channels.
    fn try_staircase_route(&self, task: &Task<'a>, edge: &LayoutEdge) -> Option<Vec<Point>> {
        let rows = &self.grid.rows;
        let [from, to] = [task.ends[0].rect, task.ends[1].rect];
        let row_of = |rect: Rect| rows.iter().position(|row| (row.y - rect.y).abs() < 0.5);
        let (first, last) = (row_of(from)?, row_of(to)?);
        if first.abs_diff(last) < 2 {
            return None;
        }
        let down = last > first;
        // The port the edge has, if it is on the side the route needs.
        let port = |point: Point, rect: Rect, at_bottom: bool| {
            let y = if at_bottom { rect.bottom() } else { rect.y };
            if (point.y - y).abs() < 0.5 {
                point
            } else {
                Point {
                    x: rect.centre().x,
                    y,
                }
            }
        };
        let source = port(edge.from_point, from, down);
        let target = port(edge.to_point, to, !down);

        let ideal = task.mid_x();
        // The channel below the row `upper`.
        let channel_below = |upper: usize| (rows[upper].bottom + rows[upper + 1].y) / 2.0;
        let mut x = source.x;
        let mut y = channel_below(if down { first } else { first - 1 });
        let mut path = vec![source, Point { x, y }];
        let mut between: Vec<usize> = (first.min(last) + 1..first.max(last)).collect();
        if !down {
            between.reverse();
        }
        for row in between {
            let next_y = channel_below(if down { row } else { row - 1 });
            let is_taken = |lane| {
                let claim = vertical_claim(lane, y, next_y, &self.bands, None);
                self.claimed.conflicts(&claim)
            };
            let lane = nearest_free_lane(&self.grid.lanes_by_row[row], x, ideal, is_taken)?;
            path.extend([Point { x: lane, y }, Point { x: lane, y: next_y }]);
            (x, y) = (lane, next_y);
        }
        path.extend([Point { x: target.x, y }, target]);
        // A step to the same x left a point twice.
        let same = |a: Point, b: Point| (a.x - b.x).abs() <= EPS && (a.y - b.y).abs() <= EPS;
        let distinct = |i: &usize| *i == 0 || !same(path[*i], path[*i - 1]);
        let path: Vec<Point> = (0..path.len()).filter(distinct).map(|i| path[i]).collect();
        (self.is_unclaimed(&path, &task.ends) && task.obstacles.polyline_clear(&path))
            .then_some(path)
    }
}

/// The way straight out of a card's side to the vertical, where it is clear.
fn side_stub(task: &Task, end: End, gutter: Gutter) -> Option<MixedEnd> {
    let rect = task.ends[end as usize].rect;
    let port = Point {
        x: gutter.side.border(&rect),
        y: rect.centre().y,
    };
    let exit = Point {
        x: gutter.x,
        ..port
    };
    (!task.obstacles.segment_crosses(port, exit)).then_some(MixedEnd {
        port,
        through_channel: false,
        y: port.y,
    })
}

/// Straight out to the gutter, along it, and straight in.
fn plan_gutter_route(task: &Task, gutter: Gutter) -> Option<Vec<Point>> {
    let port = |own: &EdgeBox| Point {
        x: gutter.side.border(&own.rect),
        y: own.rect.centre().y,
    };
    let [from, to] = [port(&task.ends[0]), port(&task.ends[1])];
    let x = gutter.x;
    let path = vec![from, Point { x, ..from }, Point { x, ..to }, to];
    task.obstacles.polyline_clear(&path).then_some(path)
}

/// Two stubs joined by one run at `y`; a straight drop keeps one bend.
fn join_in_channel(from: MixedEnd, to: MixedEnd, y: f64) -> Vec<Point> {
    let (a, b) = (Point { y, ..from.port }, Point { y, ..to.port });
    if (a.x - b.x).abs() < EPS {
        vec![from.port, a, to.port]
    } else {
        vec![from.port, a, b, to.port]
    }
}

/// The first two inner points of a path that share an x.
fn corridor_of_path(path: &[Point]) -> Option<YRange> {
    let inner = path.get(1..path.len().saturating_sub(1))?;
    let (a, b) = point_pairs(inner).find(|(a, b)| a.x == b.x)?;
    Some(YRange {
        lo: a.y.min(b.y),
        hi: a.y.max(b.y),
    })
}

fn path_length(path: &[Point]) -> f64 {
    point_pairs(path)
        .map(|(a, b)| (b.x - a.x).abs() + (b.y - a.y).abs())
        .sum()
}

/// The routes of the other edges that will not move again: those that have one,
/// and the straight lines that cross nothing.
fn settled_routes(
    canvas: &RoutingCanvas,
    edges: &[LayoutEdge],
    which: &[usize],
    own: usize,
) -> Vec<Vec<Point>> {
    let others = which.iter().filter(|&&at| at != own).map(|&at| &edges[at]);
    let is_settled = |edge: &&LayoutEdge| {
        let blocked = || {
            let obstacles = canvas.obstacles.for_edge(edge);
            obstacles.segment_crosses(edge.from_point, edge.to_point)
        };
        !is_peripheral_edge(edge) && (edge.is_routed() || !blocked())
    };
    others.filter(is_settled).map(LayoutEdge::path).collect()
}

/// The x of a lane just outside each side of every card, and in the middle of
/// each gap between two cards of a row.
fn corridor_candidates(nodes: &[&LayoutNode]) -> Vec<f64> {
    let cards: Vec<Rect> = nodes.iter().map(|node| node.rect).collect();
    let mut xs: Vec<f64> = cards
        .iter()
        .flat_map(|card| [card.x - HALF_GAP, card.right() + HALF_GAP])
        .collect();
    for row in rows_of(&cards) {
        xs.extend(row.gaps.iter().map(|[left, right]| (left + right) / 2.0));
    }
    xs.sort_by(|&a, &b| by_value(a, b));
    xs.dedup();
    xs
}

/// A y in half pixels, the grid the cards of one row agree on.
fn half_steps(y: f64) -> i64 {
    (y * 2.0).round() as i64
}

/// The gaps between neighbouring cards that have room for a lane.
fn gaps_of(row: &[Rect]) -> impl Iterator<Item = [f64; 2]> {
    row.windows(2)
        .map(|pair| [pair[0].right(), pair[1].x])
        .filter(|[left, right]| right - left >= GUTTER_GAP)
}

struct Row {
    y: f64,
    bottom: f64,
    left: f64,
    right: f64,
    gaps: Vec<[f64; 2]>,
}

fn row_cards(nodes: &[&LayoutNode], phase: RoutingPhase) -> Vec<Rect> {
    let cards = nodes.iter().filter(|node| phase.row_card(node));
    cards.map(|node| node.rect).collect()
}

/// The rows of cards from top to bottom.
fn rows_of(cards: &[Rect]) -> Vec<Row> {
    let mut rows: BTreeMap<i64, Vec<Rect>> = BTreeMap::new();
    for &card in cards {
        rows.entry(half_steps(card.y)).or_default().push(card);
    }
    let row = |(y, mut cards): (i64, Vec<Rect>)| {
        cards.sort_by(|a, b| by_value(a.x, b.x));
        let bottoms = cards.iter().map(Rect::bottom);
        Row {
            y: y as f64 / 2.0,
            bottom: bottoms.fold(f64::NEG_INFINITY, f64::max),
            left: cards[0].x,
            right: cards[cards.len() - 1].right(),
            gaps: gaps_of(&cards).collect(),
        }
    };
    rows.into_iter().map(row).collect()
}

/// The empty bands between the rows.
fn channel_bands_of(cards: &[Rect]) -> Vec<YRange> {
    rows_of(cards)
        .windows(2)
        .map(|pair| YRange {
            lo: pair[0].bottom,
            hi: pair[1].y,
        })
        .filter(|band| band.hi > band.lo)
        .collect()
}

/// The rows and the lanes each has for a vertical: in its gaps, and beside it as
/// far as the content reaches.
struct RowGrid {
    rows: Vec<Row>,
    /// Ascending x.
    lanes_by_row: Vec<Vec<f64>>,
}

impl RowGrid {
    fn new(cards: &[Rect]) -> Self {
        let rows = rows_of(cards);
        let content_left = left_of(cards);
        let content_right = right_of(cards);
        let lanes_by_row = rows
            .iter()
            .map(|row| {
                let gaps = row.gaps.iter();
                let mut lanes: Vec<f64> = gaps.flat_map(|&[l, r]| lanes_across(l, r)).collect();
                let mut x = row.left - HALF_GAP;
                while x >= content_left + HALF_GAP {
                    lanes.push(x);
                    x -= TRUNK_LANE_GAP;
                }
                let mut x = row.right + HALF_GAP;
                while x <= content_right - HALF_GAP {
                    lanes.push(x);
                    x += TRUNK_LANE_GAP;
                }
                lanes.sort_by(|&a, &b| by_value(a, b));
                lanes
            })
            .collect();
        Self { rows, lanes_by_row }
    }
}

fn left_of(cards: &[Rect]) -> f64 {
    cards
        .iter()
        .map(|card| card.x)
        .fold(f64::INFINITY, f64::min)
}

fn right_of(cards: &[Rect]) -> f64 {
    let rights = cards.iter().map(Rect::right);
    rights.fold(f64::NEG_INFINITY, f64::max)
}

/// The lanes of a gap, centred in it; one at least.
fn lanes_across(left: f64, right: f64) -> impl Iterator<Item = f64> {
    let more = ((right - left - GUTTER_GAP) / TRUNK_LANE_GAP)
        .floor()
        .max(0.0);
    let centre = (left + right) / 2.0;
    (0..=more as usize).map(move |k| centre + (k as f64 - more / 2.0) * TRUNK_LANE_GAP)
}

/// The lanes of every column inside the content on which no card stands between
/// `top` and `bottom`.
fn free_column_lanes(cards: &[Rect], top: f64, bottom: f64) -> Vec<f64> {
    let mut spans: Vec<[f64; 2]> = cards
        .iter()
        .filter(|card| card.y < bottom - EPS && card.bottom() > top + EPS)
        .map(|card| [card.x, card.right()])
        .collect();
    spans.sort_by(|a, b| by_value(a[0], b[0]));
    spans.push([right_of(cards); 2]);
    let mut lanes = Vec::new();
    let mut covered = left_of(cards);
    for [left, right] in spans {
        if left - covered >= GUTTER_GAP {
            lanes.extend(lanes_across(covered, left));
        }
        covered = covered.max(right);
    }
    lanes
}

/// The free lane nearest to `x`; of two as near, the one nearer to `ideal`.
fn nearest_free_lane(
    lanes: &[f64],
    x: f64,
    ideal: f64,
    is_taken: impl Fn(f64) -> bool,
) -> Option<f64> {
    let (left, right) = lanes.split_at(lanes.partition_point(|&lane| lane < x));
    let mut left = left.iter().rev().copied().peekable();
    let mut right = right.iter().copied().peekable();
    loop {
        let takes_left = match (left.peek(), right.peek()) {
            (Some(l), Some(r)) => by_value((l - x).abs(), (r - x).abs())
                .then(by_value((l - ideal).abs(), (r - ideal).abs()))
                .is_le(),
            (l, _) => l.is_some(),
        };
        let lane = if takes_left {
            left.next()
        } else {
            right.next()
        }?;
        if !is_taken(lane) {
            return Some(lane);
        }
    }
}

/// A stretch that a route holds. Two that leave the same card, the `owner`, are
/// no conflict: [`fan_out_gutter_ports`] spreads those.
#[derive(Clone, Debug)]
struct ClaimedSegment<'a> {
    run: Stretch,
    owner: Option<&'a str>,
}

/// What a route claims: its verticals, and the horizontal stubs at its ends. The
/// runs in the channels get lanes later.
fn claimed_segments_of<'a>(
    path: &[Point],
    ends: &[EdgeBox<'a>; 2],
    bands: &[YRange],
) -> Vec<ClaimedSegment<'a>> {
    let last = path.len().saturating_sub(2);
    let claim = |(i, (a, b)): (usize, (Point, Point))| {
        let owner = if i == 0 {
            Some(ends[0].id)
        } else if i == last {
            Some(ends[1].id)
        } else {
            None
        };
        let run = Stretch::with_length(a, b)?;
        match run.fixed {
            Axis::X => Some(vertical_claim(run.at, run.lo, run.hi, bands, owner)),
            Axis::Y => owner.is_some().then_some(ClaimedSegment { run, owner }),
        }
    };
    point_pairs(path).enumerate().filter_map(claim).collect()
}

/// A vertical, with the whole of a channel it ends in: the run it turns into
/// there can still move to any lane of the channel.
fn vertical_claim<'a>(
    x: f64,
    y0: f64,
    y1: f64,
    bands: &[YRange],
    owner: Option<&'a str>,
) -> ClaimedSegment<'a> {
    let mut lo = y0.min(y1);
    let mut hi = y0.max(y1);
    for band in bands {
        if lo > band.lo && lo < band.hi {
            lo = band.lo;
        }
        if hi > band.lo && hi < band.hi {
            hi = band.hi;
        }
    }
    let run = Stretch {
        fixed: Axis::X,
        at: x,
        lo,
        hi,
    };
    ClaimedSegment { run, owner }
}

/// The key of the bucket `offset` buckets beside the one for `at`.
fn bucket(fixed: Axis, at: f64, offset: i64) -> (Axis, i64) {
    (fixed, (at.round() as i64).saturating_add(offset))
}

/// The claimed stretches by the coordinate they keep. A search reads the buckets
/// beside its own too, for a coordinate that rounds the other way.
#[derive(Default)]
struct ClaimRegister<'a> {
    buckets: HashMap<(Axis, i64), Vec<ClaimedSegment<'a>>>,
}

impl<'a> ClaimRegister<'a> {
    fn add(&mut self, segments: Vec<ClaimedSegment<'a>>) {
        for segment in segments {
            let key = bucket(segment.run.fixed, segment.run.at, 0);
            self.buckets.entry(key).or_default().push(segment);
        }
    }

    fn conflicts(&self, claim: &ClaimedSegment) -> bool {
        let ClaimedSegment { run, owner } = claim;
        [-1, 0, 1]
            .into_iter()
            .filter_map(|offset| self.buckets.get(&bucket(run.fixed, run.at, offset)))
            .flatten()
            .any(|held| held.run.runs_along(run) && (held.owner.is_none() || held.owner != *owner))
    }
}

/// Gives each card that several gutter routes lead to one lane of its own, on
/// which they arrive together.
pub fn aggregate_group_trunks(canvas: &RoutingCanvas, edges: &mut [LayoutEdge], which: &[usize]) {
    if canvas.nodes.is_empty() {
        return;
    }
    let base = content_bounds(canvas).max_right + GUTTER_GAP;
    let mut eligible = shared_ends(canvas, edges, which, End::To, base);
    eligible.sort_by(|(a, _), (b, _)| by_value(a.rect.y, b.rect.y).then_with(|| by_id(a.id, b.id)));
    for (lane, (target, members)) in eligible.into_iter().enumerate() {
        // The gutter's own x stays free for the routes without a trunk.
        let x = base + (lane + 1) as f64 * TRUNK_LANE_GAP;
        for at in members {
            join_trunk(canvas, &mut edges[at], x);
            edges[at].trunk_id = Some(target.id.to_string());
        }
    }
}

/// The mirror of [`aggregate_group_trunks`], for the cards that several of the
/// remaining gutter routes leave. The shortest spine is the innermost, so that
/// the branches cross as few spines as possible.
pub fn aggregate_group_source_trunks(
    canvas: &RoutingCanvas,
    edges: &mut [LayoutEdge],
    which: &[usize],
) {
    if canvas.nodes.is_empty() {
        return;
    }
    let base = content_bounds(canvas).max_right + GUTTER_GAP;
    let extent = |(source, members): &(EdgeBox, Vec<usize>)| {
        let targets = members
            .iter()
            .filter_map(|&at| box_of(canvas, &edges[at].to));
        let ys = targets.chain([*source]).map(|end| end.rect.centre().y);
        let lo = ys.clone().fold(f64::INFINITY, f64::min);
        ys.fold(f64::NEG_INFINITY, f64::max) - lo
    };
    let mut eligible: Vec<_> = shared_ends(canvas, edges, which, End::From, base)
        .into_iter()
        .map(|shared| (extent(&shared), shared))
        .collect();
    eligible.sort_by(|(extent_a, (a, _)), (extent_b, (b, _))| {
        by_value(*extent_a, *extent_b)
            .then(by_value(a.rect.y, b.rect.y))
            .then_with(|| by_id(a.id, b.id))
    });
    let base = base.max(max_trunk_x_of(edges, which));
    for (lane, (_, (source, members))) in eligible.into_iter().enumerate() {
        let x = base + (lane + 1) as f64 * TRUNK_LANE_GAP;
        for at in members {
            join_trunk(canvas, &mut edges[at], x);
            edges[at].out_trunk_id = Some(source.id.to_string());
        }
    }
}

/// The cards at the `end` of two or more gutter routes that would be clear on a
/// spine at `x`, with those routes.
fn shared_ends<'a>(
    canvas: &RoutingCanvas<'a>,
    edges: &[LayoutEdge],
    which: &[usize],
    end: End,
    x: f64,
) -> Vec<(EdgeBox<'a>, Vec<usize>)> {
    let mut by_end: OrderedMap<&str, Vec<usize>> = OrderedMap::default();
    for &at in which {
        let edge = &edges[at];
        let is_free = !edge.ghost && !edge.cyclic && (end == End::To || edge.trunk_id.is_none());
        if is_free && is_vertical_gutter_route(edge) {
            by_end.or_default(edge.id(end)).push(at);
        }
    }
    let is_clear = |&at: &usize| {
        trunk_path(canvas, &edges[at], x)
            .is_some_and(|path| canvas.obstacles.for_edge(&edges[at]).polyline_clear(&path))
    };
    by_end
        .into_entries()
        .into_iter()
        .filter_map(|(id, members)| {
            let members: Vec<usize> = members.into_iter().filter(is_clear).collect();
            (members.len() >= 2).then_some((box_of(canvas, id)?, members))
        })
        .collect()
}

/// Routes the edge along the spine at `x`. The dashes of an edge against the
/// flow would show on a spine it shares with others.
fn join_trunk(canvas: &RoutingCanvas, edge: &mut LayoutEdge, x: f64) {
    if let Some(path) = trunk_path(canvas, edge, x) {
        edge.set_path(&path);
        edge.group_backward = Some(false);
    }
}

fn trunk_path(canvas: &RoutingCanvas, edge: &LayoutEdge, x: f64) -> Option<[Point; 4]> {
    let [from, to] = ends_of(canvas, edge)?.map(|end| right_port(&end.rect));
    Some([from, Point { x, ..from }, Point { x, ..to }, to])
}

fn is_vertical_gutter_route(edge: &LayoutEdge) -> bool {
    matches!(edge.bends(), [a, b] if a.x == b.x)
}

/// The x of the rightmost spine; minus infinity without one.
pub fn max_trunk_x_of(edges: &[LayoutEdge], which: &[usize]) -> f64 {
    which
        .iter()
        .map(|&at| &edges[at])
        .filter(|edge| edge.bundle().is_some() && edge.bends().len() == 2)
        .map(|edge| edge.bends()[0].x)
        .fold(f64::NEG_INFINITY, f64::max)
}

/// What takes one port on a side: the end of an edge, or the shared end of a
/// bundle.
struct GutterAttach {
    edges: Vec<usize>,
    end: End,
    /// Where the route goes next, along the side: orders the ports.
    sort_key: f64,
}

/// The order the sides of a card are worked through in.
const NODE_SIDES: [Side; 4] = [Side::Left, Side::Right, Side::Top, Side::Bottom];

/// Spreads the ends on each side of each card over the side. A port moves only
/// where its routes stay clear of cards and, if possible, off the other edges.
pub fn fan_out_gutter_ports(canvas: &RoutingCanvas, edges: &mut [LayoutEdge], which: &[usize]) {
    if canvas.nodes.is_empty() {
        return;
    }
    let by_side = attachments(canvas, edges, which);
    let nodes: Vec<&LayoutNode> = canvas.nodes.values().collect();
    let bands = channel_bands_of(&row_cards(&nodes, RoutingPhase::Canvas));
    let mut occupancy = SegmentIndex::new(edges, which, bands);

    for (key, sides) in by_side.into_entries() {
        let Some(own) = box_of(canvas, &key) else {
            continue;
        };
        // An expanded frame has no outline and no chrome of its own.
        let is_card = canvas.nodes.get(&key).is_some_and(|node| node.id == key);
        let ports = canvas.ports.filter(|_| is_card).and_then(|p| p.get(&key));
        for (side, mut attaches) in NODE_SIDES.into_iter().zip(sides) {
            if attaches.len() < 2 {
                continue;
            }
            attaches.sort_by(|a, b| {
                by_value(a.sort_key, b.sort_key)
                    .then_with(|| cmp_edge_id(&edges[a.edges[0]], &edges[b.edges[0]]))
            });
            let frame = ports.and_then(|ports| ports.frame.as_ref());
            let keep_outs = ports.map_or(&[][..], |ports| &ports.keep_outs);
            let spans = attachable_spans(&own.rect, side, frame, keep_outs);
            let slot = 1.0 / (attaches.len() + 1) as f64;
            for (i, attach) in attaches.iter().enumerate() {
                let own_edges: HashSet<usize> = attach.edges.iter().copied().collect();
                let place = |shift: f64| {
                    let along = map_to_spans(&spans, ((i + 1) as f64 + shift) * slot);
                    restub(attach, edges, &own.rect, side, along)
                };
                let is_clear = |moved: &Vec<Vec<Point>>| {
                    let mut paths = attach.edges.iter().zip(moved);
                    paths.all(|(&at, path)| {
                        canvas.obstacles.for_edge(&edges[at]).polyline_clear(path)
                    })
                };
                // Its own place first, then up to two fifths of a slot beside it.
                let moved = [0.0, 0.2, -0.2, 0.4, -0.4]
                    .into_iter()
                    .map(place)
                    .find(|moved| {
                        is_clear(moved) && occupancy.is_free(attach, &own_edges, edges, moved)
                    })
                    .or_else(|| Some(place(0.0)).filter(is_clear));
                for (&at, path) in attach.edges.iter().zip(moved.iter().flatten()) {
                    occupancy.replace(at, &edges[at].path(), path);
                    for (index, &point) in path.iter().enumerate() {
                        edges[at].set_path_point(index, point);
                    }
                }
            }
        }
    }
}

/// The ends of edges by the key of their card, then by [`NODE_SIDES`].
fn attachments(
    canvas: &RoutingCanvas,
    edges: &[LayoutEdge],
    which: &[usize],
) -> OrderedMap<String, [Vec<GutterAttach>; 4]> {
    let mut by_side: OrderedMap<String, [Vec<GutterAttach>; 4]> = OrderedMap::default();
    // Where the shared end of each bundle is: the card, the side and the place.
    let mut slots: [HashMap<&str, (&str, usize, usize)>; 2] = Default::default();
    for &at in which {
        let edge = &edges[at];
        if is_peripheral_edge(edge) {
            continue;
        }
        let Some(ends) = ends_of(canvas, edge) else {
            continue;
        };
        for end in [End::From, End::To] {
            let rect = &ends[end as usize].rect;
            let Some(side) = node_side_of(rect, edge.point(end)) else {
                continue;
            };
            let bundle = match end {
                End::From => edge.out_trunk_id.as_deref(),
                End::To => edge.trunk_id.as_deref().filter(|id| !id.is_empty()),
            };
            let slots = &mut slots[end as usize];
            if let Some((key, side, place)) = bundle.and_then(|id| slots.get(id)) {
                let sides = by_side.or_default(key.to_string());
                sides[*side][*place].edges.push(at);
                continue;
            }
            let mut path = edge.path();
            if end == End::To {
                path.reverse();
            }
            let side_index = NODE_SIDES.iter().position(|&s| s == side).unwrap_or(0);
            let attaches = &mut by_side.or_default(edge.id(end).to_string())[side_index];
            if let Some(id) = bundle {
                slots.insert(id, (edge.id(end), side_index, attaches.len()));
            }
            attaches.push(GutterAttach {
                edges: vec![at],
                end,
                sort_key: bend_key(&path, side.axis()),
            });
        }
    }
    by_side
}

/// The paths of the attached edges with their port at `along` of the side. The
/// bends in line with the port move with it, so that the stub stays square.
fn restub(
    attach: &GutterAttach,
    edges: &[LayoutEdge],
    rect: &Rect,
    side: Side,
    along: f64,
) -> Vec<Vec<Point>> {
    let axis = side.axis();
    let to = rect.start(axis) + rect.length(axis) * along;
    let anchor = Point { x: 0.0, y: 0.0 }
        .with(axis, to)
        .with(axis.other(), side.border(rect));
    let restubbed = |&at: &usize| {
        let edge = &edges[at];
        let port = edge.point(attach.end);
        let mut bends = edge.bends().to_vec();
        let in_line = |bend: &&mut Point| (bend.on(axis) - port.on(axis)).abs() <= EPS;
        let slide = |bend: &mut Point| *bend = bend.with(axis, to);
        match attach.end {
            End::From => {
                bends.iter_mut().take_while(in_line).for_each(slide);
                path_through(anchor, &bends, edge.to_point)
            }
            End::To => {
                bends.iter_mut().rev().take_while(in_line).for_each(slide);
                path_through(edge.from_point, &bends, anchor)
            }
        }
    };
    attach.edges.iter().map(restubbed).collect()
}

/// The stretches the edges run along, by the coordinate they keep.
struct SegmentIndex {
    buckets: HashMap<(Axis, i64), Vec<(usize, Stretch)>>,
    bands: Vec<YRange>,
}

impl SegmentIndex {
    fn new(edges: &[LayoutEdge], which: &[usize], bands: Vec<YRange>) -> Self {
        let mut index = Self {
            buckets: HashMap::new(),
            bands,
        };
        for &at in which {
            if !is_peripheral_edge(&edges[at]) {
                index.add(at, &edges[at].path());
            }
        }
        index
    }

    /// Ports are at fractions of a side, so the buckets are half pixels.
    fn bucket(run: &Stretch, offset: i64) -> (Axis, i64) {
        bucket(run.fixed, run.at * 2.0, offset)
    }

    /// A segment as it is held: a vertical with the channels it ends in.
    fn held(&self, a: Point, b: Point) -> Option<Stretch> {
        let run = Stretch::with_length(a, b)?;
        Some(match run.fixed {
            Axis::X => vertical_claim(run.at, run.lo, run.hi, &self.bands, None).run,
            Axis::Y => run,
        })
    }

    fn add(&mut self, at: usize, path: &[Point]) {
        for (a, b) in point_pairs(path) {
            if let Some(run) = self.held(a, b) {
                let bucket = self.buckets.entry(Self::bucket(&run, 0)).or_default();
                bucket.push((at, run));
            }
        }
    }

    fn replace(&mut self, at: usize, before: &[Point], after: &[Point]) {
        for (a, b) in point_pairs(before) {
            let Some(run) = self.held(a, b) else { continue };
            let Some(bucket) = self.buckets.get_mut(&Self::bucket(&run, 0)) else {
                continue;
            };
            let is_same = |held: &Stretch| {
                (held.at - run.at).abs() < EPS
                    && (held.lo - run.lo).abs() < EPS
                    && (held.hi - run.hi).abs() < EPS
            };
            if let Some(place) = bucket.iter().position(|(e, r)| *e == at && is_same(r)) {
                bucket.remove(place);
            }
        }
        self.add(at, after);
    }

    /// Whether no vertical that `moved` changes lies on one of another edge. The
    /// horizontal runs get their lanes later. `own_edges` are the edges of `attach`.
    fn is_free(
        &self,
        attach: &GutterAttach,
        own_edges: &HashSet<usize>,
        edges: &[LayoutEdge],
        moved: &[Vec<Point>],
    ) -> bool {
        let same = |a: Point, b: Point| (a.x - b.x).abs() < EPS && (a.y - b.y).abs() < EPS;
        let is_taken = |run: Stretch| {
            [-1, 0, 1]
                .into_iter()
                .filter_map(|offset| self.buckets.get(&Self::bucket(&run, offset)))
                .flatten()
                .any(|(edge, held)| !own_edges.contains(edge) && held.runs_along(&run))
        };
        attach.edges.iter().zip(moved).all(|(&at, after)| {
            let before = edges[at].path();
            let changed = point_pairs(&before)
                .zip(point_pairs(after))
                .filter(|((a, b), (c, d))| !(same(*a, *c) && same(*b, *d)))
                .filter_map(|(_, (c, d))| self.held(c, d));
            !changed.filter(|run| run.fixed == Axis::X).any(is_taken)
        })
    }
}

/// The side a port is on; the left or the right for a corner.
fn node_side_of(rect: &Rect, port: Point) -> Option<Side> {
    NODE_SIDES.into_iter().find(|side| {
        let axis = side.axis();
        (port.on(axis.other()) - side.border(rect)).abs() < 0.5
            && port.on(axis) >= rect.start(axis) - 0.5
            && port.on(axis) <= rect.end(axis) + 0.5
    })
}

/// The first coordinate on `axis` that differs from where the path starts.
fn bend_key(path: &[Point], axis: Axis) -> f64 {
    let start = path[0].on(axis);
    let mut coordinates = path.iter().map(|p| p.on(axis));
    coordinates
        .find(|c| (c - start).abs() > EPS)
        .unwrap_or(path[path.len() - 1].on(axis))
}

#[cfg(test)]
mod tests {
    use super::super::edge_routing_lanes::NO_CHANNEL_LIMITS;
    use super::super::layout_types::samples::{edge, frame, nodes, p, rect};
    use super::super::layout_types::{ContainerRect, ExpandedFrames};
    use super::super::obstacle_index::ObstacleIndex;
    use super::*;

    fn with_canvas(
        cards: &[(&str, Rect)],
        frames: &[&ContainerRect],
        run: impl FnOnce(&RoutingCanvas),
    ) {
        let nodes = nodes(cards);
        run(&RoutingCanvas {
            nodes: &nodes,
            expanded_frames: None,
            frames,
            obstacles: &ObstacleIndex::build(&nodes, frames, None),
            ports: None,
            limits: NO_CHANNEL_LIMITS,
            phase: RoutingPhase::Canvas,
        });
    }

    #[test]
    fn goes_between_columns_without_frames_and_round_them_with() {
        let cards = [
            ("a", rect(0.0, 0.0, 100.0, 40.0)),
            ("mid", rect(0.0, 100.0, 100.0, 40.0)),
            ("far", rect(400.0, 100.0, 100.0, 40.0)),
            ("b", rect(0.0, 200.0, 100.0, 40.0)),
        ];
        let line = edge("a", "b", &[p(50.0, 40.0), p(50.0, 200.0)]);
        with_canvas(&cards, &[], |canvas| {
            let mut edges = [line.clone()];
            route_grouped_edges(canvas, &mut edges, &[0], false);
            assert_eq!(edges[0].bends(), [p(-14.0, 20.0), p(-14.0, 220.0)]);
        });
        let team = frame("team", rect(-10.0, 90.0, 520.0, 60.0));
        with_canvas(&cards, &[&team], |canvas| {
            let mut edges = [line.clone()];
            route_grouped_edges(canvas, &mut edges, &[0], true);
            assert_eq!(edges[0].bends(), [p(-38.0, 20.0), p(-38.0, 220.0)]);
            assert_eq!(edges[0].group_backward, None);
        });
    }

    #[test]
    fn a_canvas_of_expanded_containers_only_gets_no_trunks() {
        let names = ["a", "b", "c"];
        let container = |i: usize| frame(names[i], rect(0.0, i as f64 * 100.0, 100.0, 40.0));
        let expanded = (0..3).map(|i| (names[i].to_string(), container(i)));
        let expanded: ExpandedFrames = expanded.collect();
        let nodes = nodes(&[]);
        let canvas = RoutingCanvas {
            nodes: &nodes,
            expanded_frames: Some(&expanded),
            frames: &[],
            obstacles: &ObstacleIndex::build(&nodes, &[], Some(&expanded)),
            ports: None,
            limits: NO_CHANNEL_LIMITS,
            phase: RoutingPhase::Canvas,
        };
        let gutter = |from: usize, to: usize| {
            let [y1, y2] = [from, to].map(|i| i as f64 * 100.0 + 20.0);
            let path = [p(100.0, y1), p(128.0, y1), p(128.0, y2), p(100.0, y2)];
            edge(names[from], names[to], &path)
        };
        let mut edges = [gutter(1, 0), gutter(2, 0), gutter(0, 1), gutter(0, 2)];
        let before = edges.clone().map(|edge| edge.path());
        aggregate_group_trunks(&canvas, &mut edges, &[0, 1, 2, 3]);
        aggregate_group_source_trunks(&canvas, &mut edges, &[0, 1, 2, 3]);
        assert_eq!(edges.clone().map(|edge| edge.path()), before);
        assert!(edges.iter().all(|edge| edge.bundle().is_none()));
    }

    #[test]
    fn two_cards_of_a_row_are_joined_beside_it() {
        let cards = [
            ("a", rect(0.0, 0.0, 100.0, 40.0)),
            ("mid", rect(150.0, 0.0, 100.0, 60.0)),
            ("b", rect(300.0, 0.0, 100.0, 40.0)),
        ];
        with_canvas(&cards, &[], |canvas| {
            let mut edges = [
                edge("a", "b", &[p(100.0, 20.0), p(300.0, 20.0)]),
                edge("b", "a", &[p(300.0, 20.0), p(100.0, 20.0)]),
            ];
            route_grouped_edges(canvas, &mut edges, &[0, 1], false);
            // One above the row, the other below its tallest card.
            assert_eq!(edges[0].bends(), [p(50.0, -28.0), p(350.0, -28.0)]);
            assert_eq!(edges[1].bends(), [p(350.0, 88.0), p(50.0, 88.0)]);
        });
    }

    #[test]
    fn gutter_routes_into_one_card_share_a_spine() {
        let cards = [
            ("a", rect(0.0, 0.0, 100.0, 40.0)),
            ("b", rect(0.0, 100.0, 100.0, 40.0)),
            ("t", rect(0.0, 200.0, 100.0, 40.0)),
        ];
        let gutter = |from: &str, y: f64| {
            let path = [p(100.0, y), p(128.0, y), p(128.0, 220.0), p(100.0, 220.0)];
            edge(from, "t", &path)
        };
        with_canvas(&cards, &[], |canvas| {
            let mut edges = [gutter("a", 20.0), gutter("b", 120.0)];
            aggregate_group_trunks(canvas, &mut edges, &[0, 1]);
            for edge in &edges {
                assert_eq!(edge.trunk_id.as_deref(), Some("t"));
                assert_eq!(edge.bends()[0].x, 152.0);
            }
            assert_eq!(max_trunk_x_of(&edges, &[0, 1]), 152.0);
            let before = edges.clone().map(|edge| edge.path());
            fan_out_gutter_ports(canvas, &mut edges, &[0, 1]);
            assert_eq!(edges.map(|edge| edge.path()), before, "one shared port");
        });
    }

    #[test]
    fn ports_on_one_side_are_spread_with_their_stubs() {
        let cards = [("a", rect(0.0, 0.0, 100.0, 30.0))];
        with_canvas(&cards, &[], |canvas| {
            let route = |y| [p(100.0, 15.0), p(128.0, 15.0), p(128.0, y), p(300.0, y)];
            let mut nodes_edges = [edge("a", "a", &route(200.0)), edge("a", "a", &route(100.0))];
            fan_out_gutter_ports(canvas, &mut nodes_edges, &[0, 1]);
            let ys = nodes_edges.map(|edge| (edge.from_point.y, edge.bends()[0].y));
            assert_eq!(ys, [(20.0, 20.0), (10.0, 10.0)]);
        });
    }

    #[test]
    fn takes_the_nearest_free_lane() {
        let lanes = [0.0, 24.0, 48.0, 72.0];
        let free = |x, ideal| nearest_free_lane(&lanes, x, ideal, |lane| lane == 24.0);
        assert_eq!(free(24.0, 100.0), Some(48.0));
        assert_eq!(free(24.0, 0.0), Some(0.0));
        assert_eq!(nearest_free_lane(&lanes, 24.0, 0.0, |_| true), None);
    }

    #[test]
    fn claims_of_one_card_do_not_conflict() {
        let bands = [YRange {
            lo: 40.0,
            hi: 100.0,
        }];
        let mut register = ClaimRegister::default();
        register.add(vec![vertical_claim(10.4, 20.0, 60.0, &bands, Some("a"))]);
        let conflicts =
            |lo, owner| register.conflicts(&vertical_claim(10.4, lo, 200.0, &bands, owner));
        // The first holds its x down to the end of the channel.
        assert!(conflicts(70.0, None) && conflicts(70.0, Some("b")));
        assert!(!conflicts(70.0, Some("a")) && !conflicts(100.0, None));
    }
}
