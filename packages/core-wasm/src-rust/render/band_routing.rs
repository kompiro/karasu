//! What the routing does with ghosts (`band-routing.ts`): which edges and cards
//! each phase of the chain works on, and the passes over the ghost band's edges.

use std::collections::{HashMap, HashSet};

use serde::Deserialize;

use super::edge_routing_lanes::{ChannelLimits, LANE_PITCH};
use super::geometry::{
    Axis, Bounds, EPS, Point, Rect, Stretch, by_value, point_pairs, segment_crosses_rect,
};
use super::layout_types::{ContainerRect, End, ExpandedFrames, LayoutEdge, LayoutNode, Nodes};
use super::obstacle_index::ObstacleIndex;
use super::port_frame::{Ports, Side, side_of};
use super::text_measure::{CHAR_WIDTH, estimate_text_width};

/// Whether the routing leaves this edge as drawn: a ghost outside the band, or
/// an edge of a cycle.
pub fn is_peripheral_edge(edge: &LayoutEdge) -> bool {
    edge.cyclic || (edge.ghost && !edge.band)
}

/// The chain runs twice on a canvas with a ghost band.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RoutingPhase {
    /// Every edge but the band's, as on a canvas without one.
    Canvas,
    /// The band's edges only, around what the canvas's edges hold.
    Band,
}

impl RoutingPhase {
    /// Whether the phase may change the edge's route.
    pub fn routes(self, edge: &LayoutEdge) -> bool {
        match self {
            Self::Canvas => !is_peripheral_edge(edge),
            Self::Band => edge.band && !edge.cyclic,
        }
    }

    /// Whether the card bounds a row and the channels next to it.
    pub fn row_card(self, node: &LayoutNode) -> bool {
        !node.ghost || (self == Self::Band && node.ghost_band.is_some())
    }
}

/// What the passes of one phase read and none of them changes.
#[derive(Clone, Copy)]
pub struct RoutingCanvas<'a> {
    pub nodes: &'a Nodes,
    pub expanded_frames: Option<&'a ExpandedFrames>,
    /// The frames the gutters run outside of.
    pub frames: &'a [&'a ContainerRect],
    pub obstacles: &'a ObstacleIndex,
    /// `None` where the outline of every card is its box.
    pub ports: Option<&'a Ports>,
    pub limits: ChannelLimits,
    pub phase: RoutingPhase,
}

/// How near two ports on one side may be before the band's moves away.
const PORT_CLEARANCE: f64 = 12.0;

/// Whether the route of the edge at an index is still sound.
pub type Accept<'a> = &'a dyn Fn(&[LayoutEdge], usize) -> bool;

/// Moves each band edge's port off the ports `held` edges use on the same side
/// of a card, to the middle of the widest free part of it that `accept` allows.
/// The bend next to the port moves with it.
pub fn clear_held_ports(
    nodes: &Nodes,
    edges: &mut [LayoutEdge],
    band: &[usize],
    held: &[usize],
    accept: Accept,
) {
    // The ports in use on each side that a held edge uses.
    let mut used: HashMap<(String, Side), Vec<f64>> = HashMap::new();
    for &at in held {
        for end in [End::From, End::To] {
            let (id, point) = (edges[at].id(end), edges[at].point(end));
            if let Some(side) = nodes.get(id).and_then(|n| side_of(point, &n.rect)) {
                let taken = used.entry((id.to_string(), side)).or_default();
                taken.push(point.on(side.axis()));
            }
        }
    }
    for &at in band {
        for end in [End::From, End::To] {
            let id = edges[at].id(end).to_string();
            let point = edges[at].point(end);
            let Some(rect) = nodes.get(&id).map(|node| node.rect) else {
                continue;
            };
            let Some(side) = side_of(point, &rect) else {
                continue;
            };
            let Some(taken) = used.get_mut(&(id, side)) else {
                continue;
            };
            let axis = side.axis();
            let own = point.on(axis);
            if !taken.iter().any(|t| (t - own).abs() < PORT_CLEARANCE) {
                taken.push(own);
                continue;
            }
            let before = edges[at].clone();
            let settled = free_middles(taken, rect.start(axis), rect.end(axis))
                .into_iter()
                .find(|&middle| {
                    slide_port(&mut edges[at], end, axis, middle);
                    let sound = accept(edges, at);
                    if !sound {
                        edges[at].clone_from(&before);
                    }
                    sound
                });
            taken.push(settled.unwrap_or(own));
        }
    }
}

/// The middles of the free parts between `lo` and `hi`, the widest first.
fn free_middles(taken: &[f64], lo: f64, hi: f64) -> Vec<f64> {
    let mut stops = taken.to_vec();
    stops.sort_by(|&a, &b| by_value(a, b));
    stops.insert(0, lo);
    stops.push(hi);
    let mut gaps: Vec<(f64, f64)> = stops
        .windows(2)
        .map(|pair| (pair[1] - pair[0], (pair[0] + pair[1]) / 2.0))
        .filter(|&(gap, _)| gap >= 2.0 * PORT_CLEARANCE)
        .collect();
    gaps.sort_by(|a, b| by_value(b.0, a.0));
    gaps.into_iter().map(|(_, middle)| middle).collect()
}

/// Moves a port along its side, with the bend next to it where the segment
/// between them is square to the side.
fn slide_port(edge: &mut LayoutEdge, end: End, axis: Axis, to: f64) {
    let point = edge.point(end);
    let bends = edge.waypoints.as_deref_mut().unwrap_or_default();
    let next = match end {
        End::From => bends.first_mut(),
        End::To => bends.last_mut(),
    };
    if let Some(bend) = next
        && bend.on(axis) == point.on(axis)
    {
        *bend = bend.with(axis, to);
    }
    edge.set_point(end, point.with(axis, to));
}

/// What the band phase needs of the canvas's frames.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct BandRouting {
    /// The band's frames: obstacles to every edge without an end in them.
    pub frames: Vec<ContainerRect>,
    /// The frame around the band, which grows to hold the band's routes.
    pub outer: Option<ContainerRect>,
    /// The title text of every other frame: obstacles to every band edge.
    pub titles: Vec<Rect>,
    /// The focus frame and those between it and `outer`. A band edge leaves
    /// them all, so its gutters run outside them.
    pub inner: Vec<ContainerRect>,
    /// The ghost system frames beside `outer`, which move as it grows.
    pub beside: Vec<ContainerRect>,
}

/// The box of the title a frame draws, 12 px bold.
fn frame_title_box(frame: &ContainerRect) -> Rect {
    Rect {
        x: frame.rect.x + 12.0,
        y: frame.rect.y + 4.0,
        width: estimate_text_width(&frame.detail.label, CHAR_WIDTH * 12.0 / 13.0) + 4.0,
        height: 18.0,
    }
}

impl BandRouting {
    /// What the band phase needs of a canvas's frames, which are given from the
    /// outermost to the focus and then the others. With it the places in
    /// `containers` of the frames beside the outermost one.
    pub fn of(containers: &[ContainerRect]) -> (Self, Vec<usize>) {
        let all = 0..containers.len();
        let nest: Vec<usize> = all.filter(|&at| containers[at].is_nest()).collect();
        let focus = nest
            .iter()
            .copied()
            .find(|&at| !containers[at].detail.ghost);
        let Some(focus) = focus.or(nest.first().copied()) else {
            return (Self::default(), Vec::new());
        };
        let is_around =
            |at: usize| at == focus || containers[at].rect.holds(&containers[focus].rect);
        let is_inner = |&at: &usize| is_around(at) && (at != 0 || at == focus);
        let is_beside = |&at: &usize| containers[at].detail.ghost && !is_around(at);
        let frames_at =
            |places: &[usize]| places.iter().map(|&at| containers[at].clone()).collect();
        let inner: Vec<usize> = nest.iter().copied().filter(is_inner).collect();
        let beside: Vec<usize> = nest.iter().copied().filter(is_beside).collect();
        let of_band = |frame: &&ContainerRect| frame.detail.ghost_band.is_some();
        let band = Self {
            frames: containers.iter().filter(of_band).cloned().collect(),
            // Where the one frame is the focus, the band is outside it already.
            outer: containers
                .first()
                .filter(|frame| frame.detail.ghost)
                .cloned(),
            titles: nest
                .iter()
                .map(|&at| frame_title_box(&containers[at]))
                .collect(),
            inner: frames_at(&inner),
            beside: frames_at(&beside),
        };
        (band, beside)
    }

    /// Puts the frames the band phase moved back into `containers`, where
    /// [`Self::of`] took them from.
    pub fn write_back(&self, beside_at: &[usize], containers: &mut [ContainerRect]) {
        if let Some(outer) = &self.outer {
            containers[0].rect = outer.rect;
        }
        for (&at, frame) in beside_at.iter().zip(&self.beside) {
            containers[at].rect = frame.rect;
        }
    }
}

/// Grows `outer` until every route of the band is `margin` inside it.
pub fn grow_around_band_routes(
    outer: &mut Rect,
    edges: &[LayoutEdge],
    band: &[usize],
    margin: f64,
) {
    if band.is_empty() {
        return;
    }
    let points = band.iter().flat_map(|&at| edges[at].path());
    let routes = Bounds::around(points).grown(margin, margin);
    let (right, bottom) = (outer.right(), outer.bottom());
    outer.x = outer.x.min(routes.min_x);
    outer.y = outer.y.min(routes.min_y);
    outer.width = right.max(routes.max_x) - outer.x;
    outer.height = bottom.max(routes.max_y) - outer.y;
}

/// Whether an edge runs along a stretch of one of `others` that is no sibling in
/// its bundle.
pub fn shares_stretch(edges: &[LayoutEdge], at: usize, others: &[usize]) -> bool {
    let edge = &edges[at];
    let stretches = |edge: &LayoutEdge| -> Vec<Stretch> {
        point_pairs(&edge.path())
            .filter_map(|(a, b)| Stretch::with_length(a, b))
            .collect()
    };
    let sibling = |other: &LayoutEdge| {
        (edge.trunk_id.is_some() && other.trunk_id == edge.trunk_id)
            || (edge.out_trunk_id.is_some() && other.out_trunk_id == edge.out_trunk_id)
    };
    let own = stretches(edge);
    others.iter().any(|&other| {
        other != at
            && !sibling(&edges[other])
            && stretches(&edges[other])
                .iter()
                .any(|theirs| own.iter().any(|stretch| stretch.runs_along(theirs)))
    })
}

/// Takes back a route that runs along a held one, for the later passes to route
/// the edge around it.
pub fn drop_routes_on_held(edges: &mut [LayoutEdge], band: &[usize], held: &[usize]) {
    for &at in band {
        if edges[at].is_routed() && shares_stretch(edges, at, held) {
            edges[at].waypoints = None;
        }
    }
}

/// Moves the frames beside `outer`, with their cards and the ends of edges on
/// those, by what `outer` grew on their side since it was `before`.
pub fn keep_beside_clear(
    before: Rect,
    outer: Rect,
    beside: &mut [ContainerRect],
    nodes: &mut Nodes,
    edges: &mut [LayoutEdge],
) {
    let left = before.x - outer.x;
    let right = outer.right() - before.right();
    if left <= 0.0 && right <= 0.0 {
        return;
    }
    for frame in beside {
        let dx = if frame.rect.right() <= before.x {
            -left
        } else if frame.rect.x >= before.right() {
            right
        } else {
            0.0
        };
        if dx == 0.0 {
            continue;
        }
        let mut moved = HashSet::new();
        for node in nodes.values_mut() {
            if frame.rect.holds(&node.rect) {
                node.rect.x += dx;
                moved.insert(node.id.clone());
            }
        }
        frame.rect.x += dx;
        for edge in edges.iter_mut() {
            for end in [End::From, End::To] {
                if moved.contains(edge.id(end)) {
                    let point = edge.point(end);
                    edge.set_point(end, point.with(Axis::X, point.x + dx));
                }
            }
        }
    }
}

/// The last passes over the band's routes, which step single stretches aside.
pub struct BandPass<'a> {
    pub nodes: &'a Nodes,
    /// The edges to move.
    pub band: &'a [usize],
    /// The edges to keep a lane's distance from.
    pub others: &'a [usize],
    /// The frames whose borders to keep off.
    pub frames: &'a [Rect],
    pub accept: Accept<'a>,
}

impl BandPass<'_> {
    /// Whether `run` is a lane's distance off every parallel run of the other edges.
    fn roomy(&self, edges: &[LayoutEdge], at: usize, run: &Stretch) -> bool {
        let clear_of = |(a, b): (Point, Point)| {
            Stretch::between(a, b).is_none_or(|theirs| {
                theirs.fixed != run.fixed
                    || run.hi.min(theirs.hi) <= run.lo.max(theirs.lo)
                    || (theirs.at - run.at).abs() >= LANE_PITCH - EPS
            })
        };
        let mut others = self.others.iter().filter(|&&other| other != at);
        others.all(|&other| point_pairs(&edges[other].path()).all(clear_of))
    }

    /// The border that `run` is on, or within half a lane of.
    fn border_at(&self, run: &Stretch) -> Option<f64> {
        let (fixed, along) = (run.fixed, run.fixed.other());
        self.frames
            .iter()
            .flat_map(|f| [(f.start(fixed), f), (f.end(fixed), f)])
            .find(|(border, f)| {
                (border - run.at).abs() < LANE_PITCH / 2.0
                    && run.hi.min(f.end(along)) > run.lo.max(f.start(along))
            })
            .map(|(border, _)| border)
    }

    /// Moves each inner run that is on a frame's border one lane off it, or two,
    /// to either side.
    pub fn lift_off_borders(&self, edges: &mut [LayoutEdge]) {
        for &at in self.band {
            // Indexes of the path: its first and last segments end on a port.
            for index in 1..edges[at].bends().len() {
                let path = edges[at].path();
                let (a, b) = (path[index], path[index + 1]);
                let Some(run) = Stretch::between(a, b) else {
                    continue;
                };
                let Some(border) = self.border_at(&run) else {
                    continue;
                };
                let lifted = [1.0, -1.0, 2.0, -2.0].into_iter().any(|lanes| {
                    let to = border + lanes * LANE_PITCH;
                    let moved = Stretch { at: to, ..run };
                    if self.border_at(&moved).is_some() || !self.roomy(edges, at, &moved) {
                        return false;
                    }
                    edges[at].set_path_point(index, a.with(run.fixed, to));
                    edges[at].set_path_point(index + 1, b.with(run.fixed, to));
                    (self.accept)(edges, at)
                });
                if !lifted {
                    edges[at].set_path_point(index, a);
                    edges[at].set_path_point(index + 1, b);
                }
            }
        }
    }

    /// Steps each stretch that runs through one of `boxes`, the labels the canvas
    /// draws, aside until it clears them. A straight edge stays. The first and
    /// last stretch take their port along, where `on_outline` allows a port at
    /// that point of the card with that key.
    pub fn step_off_boxes(
        &self,
        edges: &mut [LayoutEdge],
        boxes: &[Rect],
        on_outline: &dyn Fn(&str, Point) -> bool,
    ) {
        for &at in self.band {
            if edges[at].is_routed() {
                for index in 0..=edges[at].bends().len() {
                    self.step_stretch(edges, (at, index), boxes, on_outline);
                }
            }
        }
    }

    /// Steps the segment `index` of the edge at `at` aside.
    fn step_stretch(
        &self,
        edges: &mut [LayoutEdge],
        (at, index): (usize, usize),
        boxes: &[Rect],
        on_outline: &dyn Fn(&str, Point) -> bool,
    ) {
        let path = edges[at].path();
        let (a, b) = (path[index], path[index + 1]);
        let Some(run) = Stretch::between(a, b) else {
            return;
        };
        let fixed = run.fixed;
        let mut past: Vec<f64> = boxes
            .iter()
            .filter(|r| segment_crosses_rect(a, b, &r.bounds()))
            .flat_map(|r| {
                [
                    r.start(fixed) - LANE_PITCH / 2.0,
                    r.end(fixed) + LANE_PITCH / 2.0,
                ]
            })
            .collect();
        if past.is_empty() {
            return;
        }
        past.sort_by(|&p, &q| {
            by_value((p - run.at).abs(), (q - run.at).abs()).then(by_value(p, q))
        });
        // Some lanes aside, then just past either end of a box.
        let lanes = [1.0, -1.0, 2.0, -2.0, 3.0, -3.0, 4.0, -4.0];
        let candidates = lanes.map(|k| run.at + k * LANE_PITCH).into_iter();

        let own: Vec<Rect> = [&edges[at].from, &edges[at].to]
            .into_iter()
            .filter_map(|id| Some(self.nodes.get(id)?.rect))
            .collect();
        let through = crossings(&path, boxes);
        let entered = crossings(&path, &own);
        let slanted = self.soundness(edges, at).slanted;
        let before = edges[at].clone();
        for to in candidates.chain(past) {
            let moved = Stretch { at: to, ..run };
            if self.border_at(&moved).is_some() || !self.roomy(edges, at, &moved) {
                continue;
            }
            let slides = |end| self.slides(edges, (at, end), fixed, to, on_outline);
            if (index == 0 && !slides(End::From)) || (index + 2 == path.len() && !slides(End::To)) {
                continue;
            }
            edges[at].set_path_point(index, a.with(fixed, to));
            edges[at].set_path_point(index + 1, b.with(fixed, to));
            let path = edges[at].path();
            let after = self.soundness(edges, at);
            if crossings(&path, boxes) < through
                && crossings(&path, &own) <= entered
                && after.spaced
                && after.slanted <= slanted
                && (self.accept)(edges, at)
            {
                return;
            }
            edges[at].clone_from(&before);
        }
    }

    /// Whether the port may move along its card's side to `to`: away from the
    /// corners and from every other port of the card.
    fn slides(
        &self,
        edges: &[LayoutEdge],
        (at, end): (usize, End),
        axis: Axis,
        to: f64,
        on_outline: &dyn Fn(&str, Point) -> bool,
    ) -> bool {
        let key = edges[at].id(end);
        let Some(node) = self.nodes.get(key) else {
            return false;
        };
        let port = edges[at].point(end);
        let across = axis.other();
        let borders = [node.rect.start(across), node.rect.end(across)];
        let on_side = borders.iter().any(|b| (port.on(across) - b).abs() < 0.5);
        let margin = LANE_PITCH / 2.0;
        let moved = port.with(axis, to);
        if !on_side
            || to < node.rect.start(axis) + margin
            || to > node.rect.end(axis) - margin
            || !on_outline(key, moved)
        {
            return false;
        }
        self.others.iter().all(|&other| {
            [End::From, End::To].into_iter().all(|other_end| {
                let edge = &edges[other];
                let port = edge.point(other_end);
                (other, other_end) == (at, end)
                    || edge.id(other_end) != node.id
                    || (port.x - moved.x).hypot(port.y - moved.y) >= margin
            })
        })
    }

    fn soundness(&self, edges: &[LayoutEdge], at: usize) -> Soundness {
        let mut sound = Soundness {
            slanted: 0,
            spaced: true,
        };
        for (a, b) in point_pairs(&edges[at].path()) {
            match Stretch::between(a, b) {
                None => sound.slanted += 1,
                Some(run) if run.hi - run.lo < EPS => {}
                Some(run) => {
                    sound.spaced &= self.roomy(edges, at, &run) && self.border_at(&run).is_none();
                }
            }
        }
        sound
    }
}

struct Soundness {
    /// How many segments are neither horizontal nor vertical.
    slanted: usize,
    /// Whether every other segment is a lane's distance off other edges and off
    /// the frame borders.
    spaced: bool,
}

/// How often the segments of a path run through the boxes.
fn crossings(path: &[Point], boxes: &[Rect]) -> usize {
    let through = |(a, b)| {
        boxes
            .iter()
            .filter(move |r| segment_crosses_rect(a, b, &r.bounds()))
    };
    point_pairs(path).flat_map(through).count()
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, frame, nodes, p, rect};
    use super::*;

    #[test]
    fn a_port_moves_to_the_widest_free_part_with_its_bend() {
        let nodes = nodes(&[("a", rect(0.0, 0.0, 100.0, 40.0))]);
        let mut edges = [
            edge("a", "x", &[p(30.0, 40.0), p(30.0, 90.0)]),
            edge("a", "y", &[p(32.0, 40.0), p(32.0, 60.0), p(80.0, 60.0)]),
        ];
        clear_held_ports(&nodes, &mut edges, &[1], &[0], &|_, _| true);
        assert_eq!(
            edges[1].path(),
            [p(65.0, 40.0), p(65.0, 60.0), p(80.0, 60.0)]
        );
        clear_held_ports(&nodes, &mut edges, &[0], &[1], &|_, _| false);
        assert_eq!(edges[0].from_point, p(30.0, 40.0));
    }

    #[test]
    fn siblings_of_a_bundle_may_share_a_stretch() {
        let mut edges = [
            edge("a", "x", &[p(0.0, 0.0), p(0.0, 50.0)]),
            edge("b", "x", &[p(0.0, 20.0), p(0.0, 80.0)]),
        ];
        assert!(shares_stretch(&edges, 0, &[0, 1]));
        for edge in &mut edges {
            edge.trunk_id = Some("x".into());
        }
        assert!(!shares_stretch(&edges, 0, &[0, 1]));
    }

    #[test]
    fn a_run_steps_off_a_border_and_a_label() {
        let nodes = nodes(&[]);
        let route = [p(0.0, 0.0), p(0.0, 50.0), p(100.0, 50.0), p(100.0, 90.0)];
        let mut edges = [edge("a", "b", &route)];
        let frames = [rect(-20.0, -100.0, 200.0, 150.0)];
        let pass = BandPass {
            nodes: &nodes,
            band: &[0],
            others: &[0],
            frames: &frames,
            accept: &|_, _| true,
        };
        pass.lift_off_borders(&mut edges);
        assert_eq!(edges[0].bends(), [p(0.0, 64.0), p(100.0, 64.0)]);
        let label = [rect(40.0, 60.0, 20.0, 10.0)];
        pass.step_off_boxes(&mut edges, &label, &|_, _| true);
        assert_eq!(edges[0].bends(), [p(0.0, 78.0), p(100.0, 78.0)]);
    }

    #[test]
    fn a_frame_beside_moves_with_its_cards_and_their_edges() {
        let mut nodes = nodes(&[("s", rect(210.0, 10.0, 10.0, 10.0))]);
        let mut edges = [edge("a", "s", &[p(0.0, 0.0), p(210.0, 15.0)])];
        let mut beside = [frame("side", rect(200.0, 0.0, 50.0, 50.0))];
        let before = rect(0.0, 0.0, 150.0, 100.0);
        let mut outer = before;
        let wide = [edge("a", "b", &[p(20.0, 50.0), p(140.0, 50.0)])];
        grow_around_band_routes(&mut outer, &wide, &[0], 30.0);
        assert_eq!(outer, rect(-10.0, 0.0, 180.0, 100.0));
        keep_beside_clear(before, outer, &mut beside, &mut nodes, &mut edges);
        assert_eq!(beside[0].rect.x, 220.0);
        assert_eq!(nodes.get("s").unwrap().rect.x, 230.0);
        assert_eq!(edges[0].to_point, p(230.0, 15.0));
    }
}
