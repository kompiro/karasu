//! Moves edge labels off what they collide with (`label-placement.ts`).
//!
//! A label that is clear where it stands stays there. Any other one is tried at
//! a fixed set of offsets across and along its edge, nearest first, and takes the
//! first clear one, or else the one that costs least.

use std::f64::consts::SQRT_2;

use serde::{Deserialize, Serialize};

use super::frame_geometry::drawn_frame;
use super::geometry::{Bounds, Point, Rect, count_polyline_crossings, point_pairs};
use super::label_geometry::{
    boxes_overlap, normalize, perpendicular, point_to_box_distance, point_to_segment_distance,
    segment_crosses_grown_box,
};
use super::label_obstacles::{LineIndex, ObstacleIndex};
use super::layout_types::ContainerRect;
use crate::ordered_map::OrderedMap;

/// The arguments of `resolveLabelPlacements`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelPlacementInput {
    pub labels: Vec<LabelInput>,
    pub node_rects: Vec<Bounds>,
    #[serde(default)]
    pub edge_lines: Vec<EdgeLine>,
    #[serde(default)]
    pub frames: Vec<FrameBorder>,
    #[serde(default)]
    pub options: LabelPlacementOptions,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelInput {
    pub index: i64,
    /// Where the label is drawn unless it is moved.
    pub anchor: Point,
    /// The direction of the segment the anchor sits on.
    pub dir: Point,
    pub width: f64,
    pub font_size: f64,
    /// Whether the label may move. One the author placed is only an obstacle.
    pub eligible: bool,
    /// Whether the label may be left off the canvas when no seat is clear.
    #[serde(default)]
    pub deferrable: bool,
    /// A ghost edge's label, placed after every other one.
    #[serde(default)]
    pub late: bool,
}

/// The line of an edge, or the outline of a frame.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeLine {
    /// Matches the `index` of the edge's label; -1 for a frame.
    pub index: i64,
    pub points: Vec<Point>,
    /// Half the width of the painted stroke.
    pub half_stroke: f64,
    /// The bounds of `points`, grown by `half_stroke`.
    pub bounds: Bounds,
}

#[derive(Debug, Deserialize)]
pub struct FrameBorder {
    pub line: EdgeLine,
    /// The boxes the frame covers.
    pub pieces: Vec<Bounds>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelPlacementOptions {
    /// The most steps to try on each side.
    pub max_steps: Option<i16>,
    /// The lines of ghost edges, which only a ghost label avoids.
    #[serde(default)]
    pub ghost_lines: Vec<EdgeLine>,
}

#[derive(Debug, Serialize)]
pub struct LabelPlacements {
    /// The anchors of the labels that moved, by edge index.
    pub moved: OrderedMap<i64, Point>,
    /// The edge indexes of the labels to leave off the canvas, in the order given.
    pub deferred: Vec<i64>,
}

const DEFAULT_MAX_STEPS: i16 = 6;

/// What a card, a label, a foreign line or a frame border in the way costs.
const COLLISION_COST: u32 = 2;
/// What it costs that another edge's line is nearer than the label's own.
const AMBIGUITY_COST: u32 = 1;
/// The cost of no seat at all.
const NO_SEAT: u32 = u32::MAX;

impl EdgeLine {
    pub fn new(index: usize, points: Vec<Point>, stroke_width: f64) -> Self {
        Self {
            // No canvas has more edges than fit.
            index: index as i64,
            ..Self::outline(points, stroke_width)
        }
    }

    fn outline(points: Vec<Point>, stroke_width: f64) -> Self {
        let half_stroke = stroke_width / 2.0;
        let bounds = Bounds::around(points.iter().copied()).grown(half_stroke, half_stroke);
        Self {
            index: -1,
            points,
            half_stroke,
            bounds,
        }
    }
}

impl FrameBorder {
    pub fn of(frame: &ContainerRect, stroke_width: f64) -> Self {
        let (outline, pieces) = drawn_frame(frame);
        Self {
            line: EdgeLine::outline(outline, stroke_width),
            pieces: pieces.iter().map(Rect::bounds).collect(),
        }
    }
}

/// Whether `p` lies in one of the frame's boxes, their border included.
fn inside_frame(p: Point, pieces: &[Bounds]) -> bool {
    pieces.iter().any(|piece| piece.contains(p))
}

/// Whether an edge's line runs from one side of a frame to the other. A bend
/// exactly on the border is no proper crossing, so both sides are asked for too.
fn crosses_frame(line: &EdgeLine, frame: &FrameBorder) -> bool {
    if count_polyline_crossings(&line.points, &[&frame.line.points]) > 0 {
        return true;
    }
    let within = |&p: &Point| frame.pieces.iter().any(|piece| piece.contains_inside(p));
    line.points.iter().any(within) && line.points.iter().any(|&p| !inside_frame(p, &frame.pieces))
}

/// A frame border, and whether the label's default box is inside it.
#[derive(Clone, Copy)]
struct NearFrame<'a> {
    border: &'a FrameBorder,
    inside: bool,
}

/// Whether the border runs through `label_box`, or the box is on the other side
/// of it than the label's default one.
fn leaves_frame_side(label_box: Bounds, frame: NearFrame) -> bool {
    box_crossed_by_line(&label_box, &frame.border.line)
        || inside_frame(label_box.centre(), &frame.border.pieces) != frame.inside
}

/// The frames whose border the search around the default box can reach.
fn reachable_frames(
    frames: &[FrameBorder],
    default_box: Bounds,
    max_shift: f64,
) -> Vec<NearFrame<'_>> {
    let centre = default_box.centre();
    frames
        .iter()
        .filter(|border| {
            let h = border.line.half_stroke;
            let half_diagonal =
                (default_box.width() / 2.0 + h).hypot(default_box.height() / 2.0 + h);
            // The distance to a line is to the edge of its stroke, `h` nearer.
            let reach = max_shift * SQRT_2 + half_diagonal - h;
            point_to_box_distance(centre, &border.line.bounds) <= reach
                && point_to_polyline_distance(centre, &border.line) <= reach
        })
        .map(|border| NearFrame {
            border,
            inside: inside_frame(centre, &border.pieces),
        })
        .collect()
}

impl LabelInput {
    /// The box of the label drawn at `anchor`: the text is centred on it, with
    /// the baseline 6 above.
    pub fn box_at(&self, anchor: Point) -> Bounds {
        let reach = self.width / 2.0 + 2.0;
        let top = anchor.y - 6.0 - self.font_size;
        Bounds {
            min_x: anchor.x - reach,
            min_y: top,
            max_x: anchor.x + reach,
            max_y: top + self.font_size + 4.0,
        }
    }
}

/// Whether the painted stroke of `line` runs through `label_box`.
fn box_crossed_by_line(label_box: &Bounds, line: &EdgeLine) -> bool {
    if !label_box.meets(&line.bounds) {
        return false;
    }
    let grown = label_box.grown(line.half_stroke, line.half_stroke);
    point_pairs(&line.points).any(|(a, b)| segment_crosses_grown_box(a, b, &grown))
}

/// The positions in `pool` of the lines the search can be affected by: the
/// label's own, and those near enough to be crossed or to be mistaken for it.
fn reachable_lines(pool: &[&EdgeLine], label: &LabelInput, max_shift: f64) -> Vec<usize> {
    let default_box = label.box_at(label.anchor);
    let half_diagonal = default_box.width().hypot(default_box.height()) / 2.0;
    let reach = 2.0 * max_shift * SQRT_2 + half_diagonal;
    (0..pool.len())
        .filter(|&pos| {
            let line = pool[pos];
            line.index == label.index || point_to_box_distance(label.anchor, &line.bounds) <= reach
        })
        .collect()
}

/// The distance from `p` to the painted stroke of a line.
fn point_to_polyline_distance(p: Point, line: &EdgeLine) -> f64 {
    let nearest = point_pairs(&line.points)
        .map(|(a, b)| point_to_segment_distance(p, a, b))
        .fold(f64::INFINITY, f64::min);
    (nearest - line.half_stroke).max(0.0)
}

/// Where the search seats a label, and what the seat costs.
#[derive(Clone, Copy)]
struct Seat {
    anchor: Point,
    label_box: Bounds,
    cost: u32,
    /// Whether it is off the default anchor.
    moved: bool,
}

/// The search for one label's seat.
struct Search<'a> {
    label: &'a LabelInput,
    default_box: Bounds,
    /// The distance between two candidates.
    step: f64,
    candidates: &'a [(i32, i32)],
    own_line: Option<&'a EdgeLine>,
    /// The lines `reachable_lines` found.
    reachable: Vec<&'a EdgeLine>,
    frames: Vec<NearFrame<'a>>,
}

impl Search<'_> {
    /// The best seat that keeps off the lines of `lines` and to its side of
    /// `held`, among the boxes `allows` takes.
    fn seek(
        &self,
        obstacles: &mut ObstacleIndex,
        lines: &mut LineIndex,
        held: &[NearFrame],
        allows: impl Fn(Bounds) -> bool,
    ) -> Seat {
        let from = self.label.anchor;
        let perp = perpendicular(self.label.dir);
        let tang = normalize(self.label.dir);
        let mut best = Seat {
            anchor: from,
            label_box: self.default_box,
            cost: NO_SEAT,
            moved: false,
        };
        for &(i, j) in self.candidates {
            let dp = f64::from(i) * self.step;
            let dt = f64::from(j) * self.step;
            let anchor = Point {
                x: from.x + perp.x * dp + tang.x * dt,
                y: from.y + perp.y * dp + tang.y * dt,
            };
            let label_box = self.label.box_at(anchor);
            if !allows(label_box) {
                continue;
            }
            let cost = self.candidate_cost(anchor, label_box, obstacles, lines, held, best.cost);
            // Candidates come nearest first, so an equal cost never wins.
            if cost < best.cost {
                best = Seat {
                    anchor,
                    label_box,
                    cost,
                    moved: (i, j) != (0, 0),
                };
            }
            if cost == 0 {
                break;
            }
        }
        best
    }

    /// What a candidate costs. Counting stops at `cap`, the best cost so far; the
    /// ambiguity is always asked for, because a candidate one below it can win.
    fn candidate_cost(
        &self,
        anchor: Point,
        label_box: Bounds,
        obstacles: &mut ObstacleIndex,
        lines: &mut LineIndex,
        held: &[NearFrame],
        cap: u32,
    ) -> u32 {
        let mut cost = 0;
        for obstacle in obstacles.near(&label_box) {
            if boxes_overlap(&label_box, obstacle) {
                cost += COLLISION_COST;
                if cost >= cap {
                    return cost;
                }
            }
        }
        for &frame in held {
            if leaves_frame_side(label_box, frame) {
                cost += COLLISION_COST;
                if cost >= cap {
                    return cost;
                }
            }
        }
        for _ in 0..lines.crossing(&label_box, self.label.index) {
            cost += COLLISION_COST;
            if cost >= cap {
                return cost;
            }
        }
        if self.nearest_line_is_foreign(anchor) {
            cost += AMBIGUITY_COST;
        }
        cost
    }

    /// Whether another edge's line runs nearer to `anchor` than the label's own.
    fn nearest_line_is_foreign(&self, anchor: Point) -> bool {
        let Some(own_line) = self.own_line else {
            return false;
        };
        let own = point_to_polyline_distance(anchor, own_line);
        self.reachable.iter().any(|line| {
            line.index != self.label.index
                && point_to_box_distance(anchor, &line.bounds) < own
                && point_to_polyline_distance(anchor, line) < own
        })
    }

    /// Whether a box is within one step of the line `own`.
    fn is_beside(&self, label_box: Bounds, own: &EdgeLine) -> bool {
        box_crossed_by_line(&label_box.grown(self.step, self.step), own)
    }

    /// The seat of a ghost label. It may cross a frame border that its own line
    /// crosses, but only for a better seat beside that line.
    fn seek_ghost(
        &self,
        obstacles: &mut ObstacleIndex,
        lines: &mut LineIndex,
        own: &EdgeLine,
    ) -> Seat {
        let beside = |label_box| self.is_beside(label_box, own);
        let seat = self.seek(obstacles, lines, &self.frames, |_| true);
        if seat.cost == 0 && beside(seat.label_box) {
            return seat;
        }
        let mut near = self.seek(obstacles, lines, &self.frames, beside);
        let held: Vec<NearFrame> = self
            .frames
            .iter()
            .filter(|frame| !crosses_frame(own, frame.border))
            .copied()
            .collect();
        if held.len() < self.frames.len() {
            let across = self.seek(obstacles, lines, &held, beside);
            if across.cost < near.cost {
                near = across;
            }
        }
        if near.cost < COLLISION_COST && near.cost <= seat.cost {
            near
        } else {
            seat
        }
    }
}

/// Places the labels in the order of their index, ghost labels last.
pub fn resolve_label_placements(input: &LabelPlacementInput) -> LabelPlacements {
    let max_steps = i32::from(input.options.max_steps.unwrap_or(DEFAULT_MAX_STEPS));
    let candidates = candidate_offsets(max_steps);
    let labels = &input.labels;
    let mut order: Vec<usize> = (0..labels.len()).collect();
    order.sort_by_key(|&at| (labels[at].late, labels[at].index));

    let default_box = |label: &LabelInput| label.box_at(label.anchor);
    let label_boxes = labels.iter().map(default_box);
    let boxes = input.node_rects.iter().copied().chain(label_boxes);
    let extent = Bounds::around(boxes.flat_map(|b| b.corners()));
    let mut obstacles = ObstacleIndex::new(&input.node_rects, &extent);

    // The real lines come first, so a position means the same line in both.
    let with_ghost_lines: Vec<&EdgeLine> = input
        .edge_lines
        .iter()
        .chain(&input.options.ghost_lines)
        .collect();
    let edge_lines = &with_ghost_lines[..input.edge_lines.len()];
    let mut lines = LineIndex::new(edge_lines);
    let mut ghost_line_index =
        (!input.options.ghost_lines.is_empty()).then(|| LineIndex::new(&with_ghost_lines));

    // Labels that cannot move are in the way of all others, whatever their index.
    for &at in &order {
        if !labels[at].eligible {
            obstacles.add(default_box(&labels[at]));
        }
    }

    let mut moved = OrderedMap::default();
    let mut deferred = vec![false; labels.len()];
    for &at in &order {
        let label = &labels[at];
        if !label.eligible {
            continue;
        }
        let step = label.font_size + 4.0;
        let max_shift = f64::from(max_steps) * step;
        let pool = if label.late {
            &with_ghost_lines
        } else {
            edge_lines
        };
        let reachable = reachable_lines(pool, label, max_shift);
        lines.restrict_to(&reachable);
        if let Some(index) = ghost_line_index.as_mut().filter(|_| label.late) {
            index.restrict_to(&reachable);
        }
        let search = Search {
            label,
            default_box: default_box(label),
            step,
            candidates: &candidates,
            own_line: pool.iter().copied().find(|line| line.index == label.index),
            reachable: reachable.iter().map(|&pos| pool[pos]).collect(),
            frames: reachable_frames(&input.frames, default_box(label), max_shift),
        };

        let seat = match search.own_line.filter(|_| label.late) {
            Some(own) => {
                let all_lines = ghost_line_index.as_mut().unwrap_or(&mut lines);
                let seat = search.seek_ghost(&mut obstacles, all_lines, own);
                let beside_own = search.is_beside(seat.label_box, own);
                if seat.cost == 0 && beside_own {
                    seat
                } else {
                    // Across another ghost's dimmed line the label can still be
                    // read, so that is better than away from its own.
                    let over = search.seek_ghost(&mut obstacles, &mut lines, own);
                    let nearer = !beside_own && search.is_beside(over.label_box, own);
                    if over.cost < seat.cost || (over.cost == seat.cost && nearer) {
                        over
                    } else {
                        seat
                    }
                }
            }
            None => search.seek(&mut obstacles, &mut lines, &search.frames, |_| true),
        };

        // Not even the best seat is clear: leave the label off the canvas, and
        // out of the way of the next ones.
        if seat.cost >= COLLISION_COST && label.deferrable {
            deferred[at] = true;
            continue;
        }
        obstacles.add(seat.label_box);
        if seat.moved {
            moved.set(label.index, seat.anchor);
        }
    }

    LabelPlacements {
        moved,
        deferred: labels
            .iter()
            .zip(deferred)
            .filter_map(|(label, deferred)| deferred.then_some(label.index))
            .collect(),
    }
}

/// The steps across and along the edge to try, nearest first. At the same
/// distance a move across the edge comes before one along it.
fn candidate_offsets(max_steps: i32) -> Vec<(i32, i32)> {
    let steps = -max_steps..=max_steps;
    let mut offsets: Vec<(i32, i32)> = steps
        .clone()
        .flat_map(|i| steps.clone().map(move |j| (i, j)))
        .collect();
    offsets.sort_by_key(|&(i, j)| (i * i + j * j, j.abs(), i, j));
    offsets
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use crate::answers::label_placements;

    /// A 40 wide label of font size 10 on a horizontal edge: a step is 14.
    fn label(index: i64, x: f64, y: f64) -> Value {
        json!({
            "index": index, "anchor": { "x": x, "y": y }, "dir": { "x": 1, "y": 0 },
            "width": 40, "fontSize": 10, "eligible": true,
        })
    }

    fn with(mut value: Value, key: &str, set: Value) -> Value {
        value[key] = set;
        value
    }

    fn rect(x: f64, y: f64, width: f64, height: f64) -> Value {
        json!({ "x": x, "y": y, "width": width, "height": height })
    }

    fn horizontal(index: i64, y: f64) -> Value {
        json!({
            "index": index, "halfStroke": 0, "bounds": rect(0.0, y, 200.0, 0.0),
            "points": [{ "x": 0, "y": y }, { "x": 200, "y": y }],
        })
    }

    fn placed(input: &Value) -> Value {
        let placements = label_placements(&input.to_string()).expect("the input is readable");
        serde_json::to_value(placements).expect("the placements are JSON")
    }

    #[test]
    fn candidates_come_nearest_first_and_across_before_along() {
        assert_eq!(
            candidate_offsets(1),
            [
                (0, 0),
                (-1, 0),
                (1, 0),
                (0, -1),
                (0, 1),
                (-1, -1),
                (-1, 1),
                (1, -1),
                (1, 1)
            ]
        );
        assert!(candidate_offsets(-1).is_empty());
    }

    #[test]
    fn a_clear_label_stays() {
        let input = json!({ "labels": [label(0, 100.0, 100.0)], "nodeRects": [] });
        assert_eq!(placed(&input), json!({ "moved": [], "deferred": [] }));
    }

    #[test]
    fn a_label_moves_off_an_earlier_one() {
        let labels = [label(1, 100.0, 100.0), label(0, 100.0, 100.0)];
        let input = json!({ "labels": labels, "nodeRects": [] });
        let moved = json!([[1, { "x": 100.0, "y": 86.0 }]]);
        assert_eq!(placed(&input)["moved"], moved);
    }

    #[test]
    fn a_fixed_label_is_in_the_way_of_one_with_a_lower_index() {
        let fixed = with(label(1, 100.0, 100.0), "eligible", json!(false));
        let input = json!({ "labels": [label(0, 100.0, 100.0), fixed], "nodeRects": [] });
        assert_eq!(placed(&input)["moved"][0][0], 0);
    }

    #[test]
    fn a_label_with_no_clear_seat_is_left_off_only_when_it_may_be() {
        let card = rect(-1000.0, -1000.0, 2000.0, 2000.0);
        let stays = label(0, 0.0, 0.0);
        let leaves = with(label(1, 0.0, 0.0), "deferrable", json!(true));
        let input = json!({ "labels": [stays, leaves], "nodeRects": [card] });
        assert_eq!(placed(&input), json!({ "moved": [], "deferred": [1] }));
    }

    #[test]
    fn only_a_ghost_label_avoids_a_ghost_line() {
        // The ghost line runs through the text, which stands 4 to 16 above the anchor.
        let input = |late: bool| {
            json!({
                "labels": [with(label(0, 100.0, 100.0), "late", json!(late))],
                "nodeRects": [],
                "edgeLines": [horizontal(0, 100.0)],
                "options": { "ghostLines": [horizontal(1, 90.0)] },
            })
        };
        assert_eq!(placed(&input(false))["moved"], json!([]));
        assert_eq!(placed(&input(true))["moved"][0][0], 0);
    }

    #[test]
    fn unreadable_arguments_are_an_error() {
        assert!(label_placements("{}").is_err());
    }
}
