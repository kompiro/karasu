//! The room the lanes of the ghost band lack before each of its rows
//! (`band-reservations.ts`).

use std::collections::HashMap;

use super::edge_routing_lanes::LANE_PITCH;
use super::geometry::{Axis, Bounds, Rect, Stretch, by_value, point_pairs};
use super::ghost_band::BandGaps;
use super::layout_result::LayoutResult;
use super::layout_types::{BandSide, ContainerRect};

/// `None` where every row has the room its lanes need.
pub fn band_gap_reservations(result: &LayoutResult) -> Option<BandGaps> {
    let band_frames = result.containers.iter();
    let band_frames = band_frames.filter_map(|frame| Some((frame.detail.ghost_band?, frame.rect)));
    let mut boxes: Vec<(BandSide, Rect)> = band_frames.collect();
    let framed = boxes.clone();
    let is_framed = |card: &Rect| framed.iter().any(|(_, frame)| frame.holds(card));
    let ghosts = result.nodes.values();
    let ghosts = ghosts.filter_map(|node| Some((node.ghost_band?, node.rect)));
    boxes.extend(ghosts.filter(|(_, card)| !is_framed(card)));
    if boxes.is_empty() {
        return None;
    }
    let focus = focus_side(result)?;
    let runs: Vec<Stretch> = result
        .edges
        .iter()
        .filter(|edge| edge.band)
        .flat_map(|edge| point_pairs(&edge.path()).collect::<Vec<_>>())
        .filter_map(|(a, b)| Stretch::with_length(a, b))
        .filter(|run| run.fixed == Axis::Y)
        .collect();

    let mut out = BandGaps::new();
    for side in [BandSide::Above, BandSide::Below] {
        let own = boxes.iter().filter(|(own, _)| *own == side);
        let rows = rows_from_focus(own.map(|(_, rect)| rect.bounds()), side);
        let mut before = focus;
        for (row, own) in rows.into_iter().enumerate() {
            let (lo, hi) = match side {
                BandSide::Below => (before.max_y, own.min_y),
                BandSide::Above => (own.max_y, before.min_y),
            };
            let is_between = |run: &&Stretch| run.at > lo + 1e-6 && run.at < hi - 1e-6;
            let lanes = lanes_for(runs.iter().filter(is_between));
            let lack = ((lanes + 1) as f64 * LANE_PITCH - (hi - lo)).ceil();
            if lanes > 0 && lack > 0.0 {
                out.insert((side, row), lack);
            }
            before = own;
        }
    }
    (!out.is_empty()).then_some(out)
}

/// What the first rows of the band face: the frames from the focus outwards, but
/// not the outermost, and the ghost users below them.
fn focus_side(result: &LayoutResult) -> Option<Bounds> {
    let containers = &result.containers;
    let nest = || {
        containers
            .iter()
            .enumerate()
            .filter(|(_, frame)| frame.is_nest())
    };
    let focus = nest().find(|(_, frame)| !frame.detail.ghost);
    let (focus_at, focus) = focus.or_else(|| nest().next())?;
    let is_inner = |&(at, frame): &(usize, &ContainerRect)| {
        at == focus_at || (at != 0 && frame.rect.holds(&focus.rect))
    };
    let mut around = Bounds::around_rects(nest().filter(is_inner).map(|(_, frame)| frame.rect));
    // The cards of a ghost system are in its frame, beside all this.
    let systems = || containers.iter().skip(1).filter(|frame| frame.detail.ghost);
    let users = result.nodes.values();
    let users = users.filter(|node| node.ghost && node.ghost_band.is_none());
    let users = users.filter(|node| !systems().any(|frame| frame.rect.holds(&node.rect)));
    let bottom = users
        .map(|node| node.rect.bottom())
        .fold(around.max_y, f64::max);
    around.max_y = bottom;
    Some(around)
}

/// The rows of one side, the nearest to the focus first. The boxes of a row share
/// the edge that faces the focus.
fn rows_from_focus(boxes: impl Iterator<Item = Bounds>, side: BandSide) -> Vec<Bounds> {
    let mut rows: HashMap<i64, Bounds> = HashMap::new();
    for own in boxes {
        let facing = match side {
            BandSide::Below => own.min_y,
            BandSide::Above => own.max_y,
        };
        let row = rows.entry(facing.round() as i64).or_insert(own);
        row.min_y = row.min_y.min(own.min_y);
        row.max_y = row.max_y.max(own.max_y);
    }
    let mut rows: Vec<Bounds> = rows.into_values().collect();
    rows.sort_by(|a, b| match side {
        BandSide::Below => by_value(a.min_y, b.min_y),
        BandSide::Above => by_value(b.max_y, a.max_y),
    });
    rows
}

fn lanes_for<'a>(runs: impl Iterator<Item = &'a Stretch>) -> usize {
    let mut runs: Vec<&Stretch> = runs.collect();
    runs.sort_by(|a, b| by_value(a.lo, b.lo));
    let mut ends: Vec<f64> = Vec::new();
    for run in runs {
        match ends.iter_mut().find(|end| **end + LANE_PITCH <= run.lo) {
            Some(end) => *end = run.hi,
            None => ends.push(run.hi),
        }
    }
    ends.len()
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, nodes, p, rect};
    use super::*;

    #[test]
    fn a_row_moves_away_from_the_focus_by_what_its_lanes_lack() {
        let run = |y: f64| {
            let path = [p(10.0, 40.0), p(10.0, y), p(90.0, y), p(90.0, 70.0)];
            let mut edge = edge("a", "b", &path);
            edge.band = true;
            edge
        };
        let mut nodes = nodes(&[("b", rect(0.0, 70.0, 100.0, 40.0))]);
        nodes.get_mut("b").unwrap().ghost_band = Some(BandSide::Below);
        let focus = ContainerRect {
            rect: rect(0.0, 0.0, 100.0, 40.0),
            ..ContainerRect::default()
        };
        let result = LayoutResult {
            nodes,
            edges: vec![run(50.0), run(60.0)],
            containers: vec![focus],
            ..LayoutResult::default()
        };
        let gaps = band_gap_reservations(&result);
        assert_eq!(gaps, Some(BandGaps::from([((BandSide::Below, 0), 12.0)])));
    }
}
