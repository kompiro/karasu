//! Tries whether more room between the cards seats labels that found none
//! (`label-room.ts`).

use std::collections::HashMap;

use super::edge_labels::{WithheldLabel, withheld_labels_of};
use super::edge_routing_lanes::channel_limits_of;
use super::geometry::{Bounds, Rect, by_value};
use super::layer_layout_logics::{ColumnGaps, RowGaps};
use super::layout_options::LayoutOptions;
use super::layout_reservations::{cards_in_row, channel_lanes};
use super::layout_result::{LabelRoom, LayoutResult, LayoutRun};

const CHANNEL_LABEL_MARGIN: f64 = 2.0;
const ROW_LABEL_MARGIN: f64 = 8.0;

#[derive(Clone, Copy, Debug, PartialEq)]
struct StackedLabels {
    /// The height of the labels above each other.
    height: f64,
    /// The height of the channel they are in.
    gap: f64,
}

/// The labels withheld in each channel, by the row below it.
fn label_room_in_channels(
    result: &LayoutResult,
    rows: &[Vec<String>],
    enclosure: Option<&Rect>,
    withheld: &[WithheldLabel],
) -> HashMap<usize, StackedLabels> {
    let limits = channel_limits_of(enclosure);
    let bounds = |row: &Vec<String>| {
        let cards = cards_in_row(result, row);
        Bounds::around_rects(cards.into_iter().map(|card| card.rect))
    };
    let bounds: Vec<Bounds> = rows.iter().map(bounds).collect();
    let uppers = [limits.ceiling]
        .into_iter()
        .chain(bounds.iter().map(|row| row.max_y));
    let lowers = bounds.iter().map(|row| row.min_y).chain([limits.floor]);
    let mut out = HashMap::new();
    for (row, (upper, lower)) in uppers.zip(lowers).enumerate() {
        if !upper.is_finite() || !lower.is_finite() {
            continue;
        }
        let inside = withheld.iter();
        let inside = inside.filter(|label| label.anchor.y > upper && label.anchor.y < lower);
        // Where each label starts, with its height, and where it ends.
        let mut events: Vec<(f64, f64)> = inside
            .flat_map(|label| {
                let height = label.height + CHANNEL_LABEL_MARGIN;
                let (x, half) = (label.anchor.x, label.width / 2.0);
                [(x - half, height), (x + half, -height)]
            })
            .collect();
        if events.is_empty() {
            continue;
        }
        // Labels that only touch are not above each other: the end goes first.
        events.sort_by(|a, b| by_value(a.0, b.0).then(by_value(a.1, b.1)));
        let mut stacked = 0.0;
        let mut height: f64 = 0.0;
        for (_, change) in events {
            stacked += change;
            height = height.max(stacked);
        }
        let gap = lower - upper;
        out.insert(row, StackedLabels { height, gap });
    }
    out
}

/// Extra room before a card whose gap to the one before it is too narrow for a
/// label withheld there.
fn label_room_in_rows(
    result: &LayoutResult,
    rows: &[Vec<String>],
    withheld: &[WithheldLabel],
) -> ColumnGaps {
    let mut out = ColumnGaps::new();
    for (at, row) in rows.iter().enumerate() {
        let cards = cards_in_row(result, row);
        let bounds = Bounds::around_rects(cards.iter().map(|card| card.rect));
        for pair in cards.windows(2) {
            let (left, right) = (pair[0].rect.right(), pair[1].rect.x);
            let inside = withheld.iter().filter(|label| {
                let anchor = label.anchor;
                let in_row = anchor.y >= bounds.min_y && anchor.y <= bounds.max_y;
                in_row && anchor.x > left && anchor.x < right
            });
            let widths = inside.map(|label| label.width + 2.0 * ROW_LABEL_MARGIN);
            let extra = (widths.fold(0.0, f64::max) - (right - left)).ceil();
            if extra > 0.0 {
                out.entry(at).or_default().insert(pair[1].id.clone(), extra);
            }
        }
    }
    out
}

pub struct ChosenRun {
    pub run: LayoutRun,
    /// How many placements it took.
    pub passes: usize,
    pub label_room: Option<LabelRoom>,
}

/// What the placements before this one found out.
pub struct LabelRoomInput<'a> {
    pub first: LayoutRun,
    /// The placement with room for the routes, where `first` lacked any.
    pub structural: Option<LayoutRun>,
    pub rows: &'a RowGaps,
    pub columns: &'a ColumnGaps,
}

/// The placement with the fewest labels withheld. One with more room for labels
/// is taken only if it withholds fewer.
pub fn choose_label_room(
    input: LabelRoomInput,
    options: &LayoutOptions,
    place: impl Fn(&RowGaps, &ColumnGaps) -> LayoutRun,
) -> ChosenRun {
    let LabelRoomInput {
        mut first,
        structural,
        rows,
        columns,
    } = input;
    let passes = 1 + usize::from(structural.is_some());
    let baseline = |first, structural: Option<LayoutRun>| ChosenRun {
        run: structural.unwrap_or(first),
        passes,
        label_room: None,
    };
    if first.rows.is_empty() {
        return baseline(first, structural);
    }
    // The lanes are counted before the mutual pairs share a line, as they were for
    // the reservations.
    let lanes = channel_lanes(&first.result, &first.rows, first.enclosure.as_ref());
    first.settle(options);
    let withheld = withheld_labels_of(first.result.labelled(), options.styles);
    if withheld.is_empty() {
        return baseline(first, structural);
    }

    let enclosure = first.enclosure.as_ref();
    let mut label_rows = rows.clone();
    let mut has_channel_room = false;
    for (row, labels) in label_room_in_channels(&first.result, &first.rows, enclosure, &withheld) {
        let (need, gap) = lanes
            .get(&row)
            .map_or((0.0, labels.gap), |room| (room.need, room.gap));
        let extra = (need + labels.height - gap).ceil();
        if extra > rows.get(&row).copied().unwrap_or(0.0) {
            label_rows.insert(row, extra);
            has_channel_room = true;
        }
    }
    let mut label_columns = columns.clone();
    let mut has_row_room = false;
    for (row, gaps) in label_room_in_rows(&first.result, &first.rows, &withheld) {
        let own = label_columns.entry(row).or_default();
        for (id, width) in gaps {
            if width > own.get(&id).copied().unwrap_or(0.0) {
                own.insert(id, width);
                has_row_room = true;
            }
        }
    }
    let candidates = [
        (LabelRoom::Channels, has_channel_room, columns),
        (LabelRoom::ChannelsAndRows, has_row_room, &label_columns),
    ];
    let count = |run: &mut LayoutRun| {
        run.settle(options);
        withheld_labels_of(run.result.labelled(), options.styles).len()
    };
    if !has_channel_room && !has_row_room {
        return baseline(first, structural);
    }
    let mut best = baseline(first, structural);
    let mut fewest = match passes {
        1 => withheld.len(),
        _ => count(&mut best.run),
    };
    for (room, _, columns) in candidates.into_iter().filter(|(_, is_tried, _)| *is_tried) {
        best.passes += 1;
        let mut run = place(&label_rows, columns);
        let withheld = count(&mut run);
        if withheld < fewest {
            fewest = withheld;
            best.run = run;
            best.label_room = Some(room);
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{nodes, p, rect};
    use super::*;

    fn label(x: f64, y: f64) -> WithheldLabel {
        WithheldLabel {
            anchor: p(x, y),
            width: 40.0,
            height: 10.0,
        }
    }

    fn canvas() -> (LayoutResult, Vec<Vec<String>>) {
        let result = LayoutResult {
            nodes: nodes(&[
                ("a", rect(0.0, 0.0, 100.0, 40.0)),
                ("b", rect(150.0, 0.0, 100.0, 40.0)),
                ("c", rect(0.0, 60.0, 100.0, 40.0)),
            ]),
            ..LayoutResult::default()
        };
        let rows = [&["a", "b"][..], &["c"]];
        let rows = rows.map(|row| row.iter().map(|&id| id.into()).collect());
        (result, rows.to_vec())
    }

    #[test]
    fn labels_above_each_other_add_up_and_those_that_touch_do_not() {
        let (result, rows) = canvas();
        let height = |xs: [f64; 2]| {
            let labels = xs.map(|x| label(x, 50.0));
            label_room_in_channels(&result, &rows, None, &labels)[&1]
        };
        let (gap, one) = (20.0, 12.0);
        assert_eq!(
            height([20.0, 50.0]),
            StackedLabels {
                height: 2.0 * one,
                gap
            }
        );
        assert_eq!(height([20.0, 60.0]), StackedLabels { height: one, gap });
    }

    #[test]
    fn a_gap_between_two_cards_grows_to_the_label_in_it() {
        let (result, rows) = canvas();
        let gaps = label_room_in_rows(&result, &rows, &[label(125.0, 20.0)]);
        assert_eq!(gaps[&0], HashMap::from([("b".to_string(), 6.0)]));
    }
}
