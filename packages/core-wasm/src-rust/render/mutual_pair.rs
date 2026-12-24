//! Draws two edges that point at each other as one line with two arrows
//! (`mutual-pair.ts`).

use std::collections::{HashMap, HashSet};

use super::band_routing::is_peripheral_edge;
use super::crossing_marks::{CrossingMarks, Edge, HOP_RADIUS, compute_crossing_marks};
use super::geometry::{EPS, Point, point_pairs};
use super::layout_types::{End, LayoutEdge};

/// How far the split keeps from a crossing and from a bend.
const CROSSING_CLEARANCE: f64 = 14.0;
const CORNER_CLEARANCE: f64 = 10.0;
/// The part of the line at each end that takes no split.
const SPLIT_WINDOW: f64 = 1.0 / 6.0;

/// Whether a card stands for a collapsed category or group. In the multi-system
/// view its id follows the id of the system.
fn is_collapse_stub(id: &str) -> bool {
    ["__collapsed_", "__group_collapsed_"]
        .iter()
        .any(|mark| id.starts_with(mark) || id.contains(&format!(".{mark}")))
}

/// Whether the edge can share its line: no other pass has bundled it.
fn is_eligible(edge: &LayoutEdge) -> bool {
    !is_peripheral_edge(edge)
        && edge.group_backward != Some(true)
        && edge.bundle().is_none()
        && edge.bundle_size.is_none()
        && edge.from != edge.to
        && !is_collapse_stub(&edge.from)
        && !is_collapse_stub(&edge.to)
}

/// The edges that are the only ones between their cards, one each way, and look
/// alike.
fn find_mutual_pairs(
    edges: &[LayoutEdge],
    line_key: impl Fn(&LayoutEdge) -> String,
) -> Vec<(usize, usize)> {
    let mut by_ends: HashMap<(&str, &str), Vec<usize>> = HashMap::new();
    for (at, edge) in edges.iter().enumerate() {
        let ends = (edge.key(End::From), edge.key(End::To));
        by_ends.entry(ends).or_default().push(at);
    }
    let only = |from: &str, to: &str| match by_ends.get(&(from, to)).map(Vec::as_slice) {
        Some(&[at]) => Some(at),
        _ => None,
    };
    let partner = |(i, a): (usize, &LayoutEdge)| {
        let (from, to) = (a.key(End::From), a.key(End::To));
        only(from, to)?;
        let j = only(to, from).filter(|&j| j > i)?;
        let b = &edges[j];
        let is_pair = is_eligible(a)
            && is_eligible(b)
            && a.detail.from_key.is_some() == b.detail.from_key.is_some()
            && a.kind == b.kind
            && line_key(a) == line_key(b);
        is_pair.then_some((i, j))
    };
    edges.iter().enumerate().filter_map(partner).collect()
}

fn distance(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

/// How far along `a`-`b`, as a part of it, `c`-`d` crosses it. `None` where they
/// do not cross, or at an end of either.
fn crossing_t(a: Point, b: Point, c: Point, d: Point) -> Option<f64> {
    let (rx, ry) = (b.x - a.x, b.y - a.y);
    let (sx, sy) = (d.x - c.x, d.y - c.y);
    let den = rx * sy - ry * sx;
    if den.abs() < EPS {
        return None;
    }
    let t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
    let u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
    let is_inside = |t: f64, length: f64| t * length > EPS && (1.0 - t) * length > EPS;
    (is_inside(t, rx.hypot(ry)) && is_inside(u, sx.hypot(sy))).then_some(t)
}

/// How far along `line` the point is, if it is on it.
fn position_on(line: &[Point], p: Point) -> Option<f64> {
    let mut before = 0.0;
    for (a, b) in point_pairs(line) {
        let length = distance(a, b);
        if length > EPS {
            let t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (length * length);
            let on_line = Point {
                x: a.x + t * (b.x - a.x),
                y: a.y + t * (b.y - a.y),
            };
            if (-EPS..=1.0 + EPS).contains(&t) && distance(p, on_line) < 0.5 {
                return Some(before + t * length);
            }
        }
        before += length;
    }
    None
}

/// What a split has to keep clear of.
struct SplitObstacles<'a> {
    /// The lines that take the full clearance.
    others: &'a [&'a [Point]],
    /// The lines the split only keeps off the hop of.
    soft: &'a [&'a [Point]],
    marks: &'a CrossingMarks,
    /// The index of the shared line in `marks`.
    shared: usize,
}

/// Where along the line, nearest to its middle, the two arrows can part. `None`
/// where every place is too near to a crossing or a bend.
fn choose_split(line: &[Point], obstacles: &SplitObstacles) -> Option<f64> {
    let total: f64 = point_pairs(line).map(|(a, b)| distance(a, b)).sum();
    if total <= EPS {
        return None;
    }
    // The stretches that are not free, by their middle and half their length.
    let mut forbidden: Vec<(f64, f64)> = Vec::new();
    let mut hard_crossings: Vec<f64> = Vec::new();
    let mut before = 0.0;
    for (i, (a, b)) in point_pairs(line).enumerate() {
        let length = distance(a, b);
        if i > 0 {
            forbidden.push((before, CORNER_CLEARANCE));
        }
        let crossings = |lines: &[&[Point]]| -> Vec<f64> {
            let segments = lines.iter().flat_map(|other| point_pairs(other));
            let crossed = segments.filter_map(|(c, d)| crossing_t(a, b, c, d));
            crossed.map(|t| before + t * length).collect()
        };
        let hard = crossings(obstacles.others);
        let soft = crossings(obstacles.soft);
        forbidden.extend(hard.iter().map(|&at| (at, CROSSING_CLEARANCE)));
        forbidden.extend(soft.iter().map(|&at| (at, HOP_RADIUS)));
        hard_crossings.extend(hard);
        before += length;
    }
    for hop in &obstacles.marks.hops {
        let Some(at) = position_on(line, Point { x: hop.x, y: hop.y }) else {
            continue;
        };
        // The shared line's own hop is a gap in it; another's is an arc over it.
        let reach = match hop.edge == obstacles.shared {
            true => hop.half_width,
            false => hop.ry.unwrap_or(0.0),
        };
        let is_near = |&crossing: &f64| (crossing - at).abs() <= reach.max(HOP_RADIUS) + EPS;
        let is_hard = obstacles.soft.is_empty() || hard_crossings.iter().any(is_near);
        let half = if is_hard {
            reach.max(CROSSING_CLEARANCE)
        } else {
            reach
        };
        forbidden.push((at, half));
    }
    let window = total * SPLIT_WINDOW - EPS..=total * (1.0 - SPLIT_WINDOW) + EPS;
    let is_clear = |at: f64| {
        window.contains(&at)
            && forbidden
                .iter()
                .all(|&(middle, half)| (at - middle).abs() >= half - EPS)
    };
    // The nearest free place is the middle or the end of a stretch.
    let middle = total / 2.0;
    let ends = forbidden
        .iter()
        .flat_map(|&(at, half)| [at - half, at + half]);
    let mut best: Option<f64> = None;
    for at in [middle].into_iter().chain(ends).filter(|&at| is_clear(at)) {
        let from_middle = (at - middle).abs();
        let is_better = best.is_none_or(|best| {
            let own = (best - middle).abs();
            from_middle < own - EPS || ((from_middle - own).abs() <= EPS && at < best)
        });
        if is_better {
            best = Some(at);
        }
    }
    best
}

/// The two parts of a line, both with the point `at` along it.
fn split_at(line: &[Point], at: f64) -> (Vec<Point>, Vec<Point>) {
    let mut before = 0.0;
    for (i, (a, b)) in point_pairs(line).enumerate() {
        let length = distance(a, b);
        if before + length >= at {
            let t = (at - before) / length;
            let split = Point {
                x: a.x + t * (b.x - a.x),
                y: a.y + t * (b.y - a.y),
            };
            let first = line[..=i].iter().copied().chain([split]).collect();
            let second = [split]
                .into_iter()
                .chain(line[i + 1..].iter().copied())
                .collect();
            return (first, second);
        }
        before += length;
    }
    (line.to_vec(), line[line.len() - 1..].to_vec())
}

fn set_half(edge: &mut LayoutEdge, line: &[Point]) {
    edge.from_point = line[0];
    edge.to_point = line[line.len() - 1];
    edge.waypoints = (line.len() > 2).then(|| line[1..line.len() - 1].to_vec());
    edge.detail.pair_half = true;
}

/// Where the line of the pair `(i, _)` parts, among the lines `kept`.
fn split_of(
    edges: &[LayoutEdge],
    paths: &[Vec<Point>],
    kept: &[usize],
    marks: &CrossingMarks,
    i: usize,
) -> Option<f64> {
    let shared = kept.iter().position(|&k| k == i)?;
    let rest = || kept.iter().copied().filter(|&k| k != i);
    let lines = |which: &dyn Fn(usize) -> bool| -> Vec<&[Point]> {
        rest()
            .filter(|&k| which(k))
            .map(|k| &paths[k][..])
            .collect()
    };
    // A pair that the lines of the ghost band leave no room tries again nearer to
    // them. Second, so that a split found without it stays.
    let is_soft = |k: usize| !edges[i].band && edges[k].band;
    let split = |others: &[&[Point]], soft: &[&[Point]]| {
        let obstacles = SplitObstacles {
            others,
            soft,
            marks,
            shared,
        };
        choose_split(&paths[i], &obstacles)
    };
    split(&lines(&|_| true), &[]).or_else(|| {
        let soft = lines(&is_soft);
        let others = lines(&|k| !is_soft(k));
        (!soft.is_empty()).then(|| split(&others, &soft)).flatten()
    })
}

/// Turns each mutual pair into two halves of one line, and returns the marks of
/// the edges as they are drawn.
pub fn apply_mutual_pairs(
    edges: &mut [LayoutEdge],
    line_key: impl Fn(&LayoutEdge) -> String,
) -> CrossingMarks {
    let mut pairs = find_mutual_pairs(edges, line_key);
    loop {
        let dropped: HashSet<usize> = pairs.iter().map(|&(_, j)| j).collect();
        let kept: Vec<usize> = (0..edges.len())
            .filter(|at| !dropped.contains(at))
            .collect();
        let lines: Vec<Edge> = kept.iter().map(|&at| Edge::from(&edges[at])).collect();
        let mut marks = compute_crossing_marks(&lines);
        if pairs.is_empty() {
            return marks;
        }
        let paths: Vec<Vec<Point>> = edges.iter().map(LayoutEdge::path).collect();
        let splits: Vec<(usize, usize, f64)> = pairs
            .iter()
            .filter_map(|&(i, j)| Some((i, j, split_of(edges, &paths, &kept, &marks, i)?)))
            .collect();
        if splits.len() < pairs.len() {
            // The lines of the pairs given up are back in the way of the others.
            pairs = splits.into_iter().map(|(i, j, _)| (i, j)).collect();
            continue;
        }
        marks.renumber(&kept);
        for (i, j, split) in splits {
            for hop in marks.hops.iter_mut().filter(|hop| hop.edge == i) {
                let at = position_on(&paths[i], Point { x: hop.x, y: hop.y });
                if at.is_some_and(|at| at < split) {
                    hop.edge = j;
                }
            }
            let (mut before, after) = split_at(&paths[i], split);
            before.reverse();
            set_half(&mut edges[i], &after);
            set_half(&mut edges[j], &before);
        }
        return marks;
    }
}

/// The longest segment of a half, but not the first, which is beside the other
/// half's.
pub fn pair_label_segment(edge: &LayoutEdge) -> Option<usize> {
    let mut longest = (None, EPS);
    for (i, (a, b)) in point_pairs(&edge.path()).enumerate().skip(1) {
        let length = distance(a, b);
        if length > longest.1 + EPS {
            longest = (Some(i), length);
        }
    }
    longest.0
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, p};
    use super::*;

    fn draw(edges: &mut [LayoutEdge]) -> CrossingMarks {
        apply_mutual_pairs(edges, |_| String::new())
    }

    #[test]
    fn a_pair_shares_the_line_of_the_first_edge() {
        let mut edges = [
            edge("a", "b", &[p(0.0, 0.0), p(120.0, 0.0)]),
            edge("b", "a", &[p(120.0, 9.0), p(0.0, 9.0)]),
        ];
        draw(&mut edges);
        assert_eq!(edges[0].path(), [p(60.0, 0.0), p(120.0, 0.0)]);
        assert_eq!(edges[1].path(), [p(60.0, 0.0), p(0.0, 0.0)]);
        assert!(edges[1].detail.pair_half);
    }

    #[test]
    fn the_split_keeps_off_a_crossing_and_the_hop_goes_to_its_half() {
        let mut edges = [
            edge("a", "b", &[p(0.0, 0.0), p(120.0, 0.0)]),
            edge("b", "a", &[p(120.0, 9.0), p(0.0, 9.0)]),
            edge("c", "d", &[p(55.0, -50.0), p(55.0, 50.0)]),
        ];
        let marks = draw(&mut edges);
        assert_eq!(edges[0].from_point, p(69.0, 0.0));
        assert_eq!(marks.hops[0].edge, 1);
    }

    #[test]
    fn a_line_without_room_for_a_split_stays_two() {
        let mut edges = [
            edge("a", "b", &[p(0.0, 0.0), p(30.0, 0.0)]),
            edge("b", "a", &[p(30.0, 9.0), p(0.0, 9.0)]),
            edge("c", "d", &[p(15.0, -50.0), p(15.0, 50.0)]),
        ];
        draw(&mut edges);
        assert!(!edges[0].detail.pair_half);
    }

    #[test]
    fn a_stub_is_found_behind_the_id_of_its_system() {
        for (id, is_stub) in [
            ("__collapsed_infra__", true),
            ("Shop.__group_collapsed_x__", true),
            ("my__collapsed_x", false),
        ] {
            assert_eq!(is_collapse_stub(id), is_stub, "{id}");
        }
    }
}
