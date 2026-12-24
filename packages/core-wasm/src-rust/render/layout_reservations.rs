//! The room the routes of a first placement lack, which the second one leaves
//! (`layout-reservations.ts`).

use std::collections::{HashMap, HashSet};

use super::band_routing::is_peripheral_edge;
use super::edge_routing_groups::TRUNK_LANE_GAP;
use super::edge_routing_lanes::{LANE_PITCH, channel_limits_of, collect_channels};
use super::frame_geometry::frame_pieces;
use super::geometry::{Axis, Bounds, Rect, Stretch, by_value, point_pairs};
use super::layer_layout_logics::{ColumnGaps, RowGaps};
use super::layout_result::LayoutResult;
use super::layout_types::{LayoutEdge, LayoutNode};
use crate::ordered_map::OrderedMap;

/// The room the lanes of a channel need, and what it has.
#[derive(Clone, Copy, Debug)]
pub struct ChannelRoom {
    pub need: f64,
    pub gap: f64,
}

impl ChannelRoom {
    fn lack(&self) -> f64 {
        self.need - self.gap
    }
}

/// Extra room before the rows whose channel is too low for its lanes.
pub fn channel_reservations(
    result: &LayoutResult,
    rows: &[Vec<String>],
    enclosure: Option<&Rect>,
) -> RowGaps {
    let lanes = channel_lanes(result, rows, enclosure).into_iter();
    let lack = lanes.map(|(row, room)| (row, room.lack()));
    lack.filter(|&(_, lack)| lack > 0.0).collect()
}

/// The tightest channel above each row, and below the last one. The edges of the
/// ghost band take the room the canvas leaves, and do not count.
pub fn channel_lanes(
    result: &LayoutResult,
    rows: &[Vec<String>],
    enclosure: Option<&Rect>,
) -> HashMap<usize, ChannelRoom> {
    let mut out: HashMap<usize, ChannelRoom> = HashMap::new();
    if rows.is_empty() {
        return out;
    }
    let top_of = |row: &Vec<String>| {
        let cards = row.iter().filter_map(|id| result.nodes.get(id));
        cards.map(|card| card.rect.y).fold(f64::INFINITY, f64::min)
    };
    let tops: Vec<f64> = rows.iter().map(top_of).collect();
    let groups = result.containers.iter().filter(|frame| frame.group);
    let frames: Vec<Rect> = groups.flat_map(frame_pieces).copied().collect();
    let limits = channel_limits_of(enclosure);
    let own: Vec<usize> = own_edges(result).map(|(at, _)| at).collect();
    for channel in collect_channels(&result.nodes, &result.edges, &own, &frames, &limits) {
        if !channel.is_bounded() {
            continue;
        }
        // A frame's top can be between the channel and the row.
        let is_below = |top: &f64| top.is_finite() && *top >= channel.lower - 0.5;
        let last = || (channel.lower == limits.floor).then_some(rows.len());
        let Some(row) = tops.iter().position(is_below).or_else(last) else {
            continue;
        };
        // Above the first row only the gap below the frame's title grows with it.
        let is_under_title =
            channel.upper == limits.ceiling && (tops[0] - channel.lower).abs() <= 0.5;
        if row == 0 && !is_under_title {
            continue;
        }
        let room = ChannelRoom {
            need: channel.lanes as f64 * LANE_PITCH,
            gap: channel.lower - channel.upper,
        };
        let widest = out.entry(row).or_insert(room);
        if room.lack() > widest.lack() {
            *widest = room;
        }
    }
    out
}

/// The edges that are not the ghost band's, with their places.
fn own_edges(result: &LayoutResult) -> impl Iterator<Item = (usize, &LayoutEdge)> {
    result
        .edges
        .iter()
        .enumerate()
        .filter(|(_, edge)| !edge.band)
}

/// The vertical stretches of an edge.
fn verticals(edge: &LayoutEdge) -> Vec<Stretch> {
    let path = edge.path();
    // Two points at one place are a vertical too.
    let pairs = point_pairs(&path).filter(|(a, b)| (a.x - b.x).abs() <= 1e-6);
    let stretches = pairs.map(|(a, b)| Stretch {
        fixed: Axis::X,
        at: a.x,
        lo: a.y.min(b.y),
        hi: a.y.max(b.y),
    });
    stretches.collect()
}

/// Extra room inside the left and the right side of the focus frame.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FrameSides {
    pub left: f64,
    pub right: f64,
}

const FRAME_SIDE_MARGIN: f64 = 12.0;

/// The room the gutters lack to stay inside the focus frame.
pub fn gutter_reservations(result: &LayoutResult, enclosure: Option<&Rect>) -> Option<FrameSides> {
    let enclosure = enclosure?;
    let mut lack = FrameSides::default();
    let edges = own_edges(result).map(|(_, edge)| edge);
    for edge in edges.filter(|edge| !is_peripheral_edge(edge)) {
        for run in verticals(edge) {
            lack.left = lack.left.max(enclosure.x + FRAME_SIDE_MARGIN - run.at);
            lack.right = lack
                .right
                .max(run.at - (enclosure.right() - FRAME_SIDE_MARGIN));
        }
    }
    (lack.left > 0.5 || lack.right > 0.5).then(|| FrameSides {
        left: lack.left.ceil(),
        right: lack.right.ceil(),
    })
}

/// The rows the edges into one card would like to run through.
#[derive(Default)]
struct WantedColumn {
    xs: Vec<f64>,
    rows: Option<(usize, usize)>,
}

impl WantedColumn {
    fn crosses(&self, row: usize) -> bool {
        self.rows.is_some_and(|(lo, hi)| (lo..=hi).contains(&row))
    }

    fn mean(&self) -> f64 {
        self.xs.iter().sum::<f64>() / self.xs.len() as f64
    }
}

/// Extra room before a card for a column through its row, where the edges that go
/// round the canvas now find no way through. A row gets one at most: more make it
/// wider than they save.
pub fn column_reservations(result: &LayoutResult, rows: &[Vec<String>]) -> ColumnGaps {
    let mut out = ColumnGaps::new();
    // The edges of a grouped canvas are not offered the columns.
    if rows.len() < 3 || result.containers.iter().any(|frame| frame.group) {
        return out;
    }
    let cards_of_row: Vec<Vec<&LayoutNode>> =
        rows.iter().map(|row| cards_in_row(result, row)).collect();
    if cards_of_row.iter().any(Vec::is_empty) {
        return out;
    }
    let own = result.nodes.values().filter(|node| !node.ghost);
    let content = Bounds::around_rects(own.map(|node| node.rect));
    for (row, columns) in wanted_columns(result, rows, &content) {
        let cards = &cards_of_row[row];
        if free_lanes_across_row(result, cards, &content) >= columns.len() {
            continue;
        }
        let aim = columns.iter().sum::<f64>() / columns.len() as f64;
        // The card and not the x, which the second placement moves. Beside the
        // outer cards of a row there is room already.
        if let Some(after) = cards
            .iter()
            .position(|card| card.rect.x >= aim)
            .filter(|&at| at > 0)
        {
            let id = cards[after].id.clone();
            out.insert(row, HashMap::from([(id, TRUNK_LANE_GAP)]));
        }
    }
    out
}

/// The cards of a row that are drawn, from left to right.
pub fn cards_in_row<'a>(result: &'a LayoutResult, row: &[String]) -> Vec<&'a LayoutNode> {
    let cards = row.iter().filter_map(|id| result.nodes.get(id));
    let mut cards: Vec<&LayoutNode> = cards.filter(|card| !card.ghost).collect();
    cards.sort_by(|a, b| by_value(a.rect.x, b.rect.x));
    cards
}

/// For each row but the outer two, where the edges that go round the canvas would
/// like to cross it: one x for each card they end on.
fn wanted_columns(
    result: &LayoutResult,
    rows: &[Vec<String>],
    content: &Bounds,
) -> Vec<(usize, Vec<f64>)> {
    let cells = rows.iter().enumerate();
    let row_of: HashMap<&str, usize> = cells
        .flat_map(|(at, row)| row.iter().map(move |id| (id.as_str(), at)))
        .collect();
    let mut columns: OrderedMap<&str, WantedColumn> = OrderedMap::default();
    for (_, edge) in own_edges(result) {
        if is_peripheral_edge(edge) || !is_outer_gutter_route(edge, content) {
            continue;
        }
        let end = |id: &str| Some((result.nodes.get(id)?.rect.centre().x, *row_of.get(id)?));
        let (Some((from_x, from)), Some((to_x, to))) = (end(&edge.from), end(&edge.to)) else {
            continue;
        };
        if from.abs_diff(to) < 2 {
            continue;
        }
        let (lo, hi) = (from.min(to) + 1, from.max(to) - 1);
        let column = columns.or_default(&edge.to);
        column.xs.push((from_x + to_x) / 2.0);
        let (own_lo, own_hi) = column.rows.unwrap_or((lo, hi));
        column.rows = Some((own_lo.min(lo), own_hi.max(hi)));
    }
    let inner = 1..rows.len() - 1;
    let wanted = inner.map(|row| {
        let crossing = columns.values().filter(|column| column.crosses(row));
        (row, crossing.map(WantedColumn::mean).collect())
    });
    wanted
        .filter(|(_, xs): &(usize, Vec<f64>)| !xs.is_empty())
        .collect()
}

fn is_outer_gutter_route(edge: &LayoutEdge, content: &Bounds) -> bool {
    let mut runs = point_pairs(edge.bends());
    let run = runs.find(|(a, b)| (a.x - b.x).abs() < 1e-6);
    run.is_some_and(|(a, _)| a.x < content.min_x || a.x > content.max_x)
}

/// How many more columns the row has room for between and beside its cards.
fn free_lanes_across_row(result: &LayoutResult, cards: &[&LayoutNode], content: &Bounds) -> usize {
    let row = Bounds::around_rects(cards.iter().map(|card| card.rect));
    let starts = cards.iter().map(|card| card.rect.x).chain([content.max_x]);
    let ends = [content.min_x]
        .into_iter()
        .chain(cards.iter().map(|card| card.rect.right()));
    // The cast turns what is below 0 into 0.
    let lanes = ends
        .zip(starts)
        .map(|(end, start)| ((start - end) / TRUNK_LANE_GAP) as usize);
    let taken: HashSet<i64> = own_edges(result)
        .filter(|(_, edge)| !is_peripheral_edge(edge))
        .flat_map(|(_, edge)| verticals(edge))
        .filter(|run| run.at >= content.min_x && run.at <= content.max_x)
        .filter(|run| run.lo <= row.max_y && run.hi >= row.min_y)
        .map(|run| (run.at / TRUNK_LANE_GAP).round() as i64)
        .collect();
    lanes.sum::<usize>().saturating_sub(taken.len())
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, nodes, p, rect};
    use super::*;

    fn rows(ids: &[&[&str]]) -> Vec<Vec<String>> {
        let row = |ids: &&[&str]| ids.iter().map(|&id| id.into()).collect();
        ids.iter().map(row).collect()
    }

    #[test]
    fn a_channel_with_more_lanes_than_room_grows() {
        let run = |from: f64, to: f64, y: f64| {
            let path = [p(from, 40.0), p(from, y), p(to, y), p(to, 60.0)];
            edge("a", "b", &path)
        };
        let result = LayoutResult {
            nodes: nodes(&[
                ("a", rect(0.0, 0.0, 200.0, 40.0)),
                ("b", rect(0.0, 60.0, 200.0, 40.0)),
            ]),
            edges: vec![run(10.0, 100.0, 50.0), run(20.0, 120.0, 50.0)],
            ..LayoutResult::default()
        };
        let rows = rows(&[&["a"], &["b"]]);
        let gaps = channel_reservations(&result, &rows, None);
        assert_eq!(gaps, RowGaps::from([(1, 8.0)]));
    }

    #[test]
    fn a_row_in_the_way_of_a_gutter_route_gets_a_column() {
        let around = [p(50.0, 0.0), p(-30.0, 0.0), p(-30.0, 220.0), p(50.0, 220.0)];
        let result = LayoutResult {
            nodes: nodes(&[
                ("a", rect(0.0, 0.0, 200.0, 40.0)),
                ("b", rect(0.0, 100.0, 98.0, 40.0)),
                ("c", rect(102.0, 100.0, 98.0, 40.0)),
                ("d", rect(0.0, 200.0, 200.0, 40.0)),
            ]),
            edges: vec![edge("a", "d", &around)],
            ..LayoutResult::default()
        };
        let gaps = column_reservations(&result, &rows(&[&["a"], &["b", "c"], &["d"]]));
        assert_eq!(gaps[&1], HashMap::from([("c".to_string(), TRUNK_LANE_GAP)]));
    }
}
