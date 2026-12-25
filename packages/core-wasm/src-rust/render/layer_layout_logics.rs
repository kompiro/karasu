//! Orders the cards of each layer, wraps them into rows and stacks the rows
//! (`layer-layout-logics.ts`).

use std::collections::{BTreeMap, HashMap, HashSet};

use super::geometry::{Rect, by_value};
use super::layer_assignment::{EdgeDirections, Layers, direction_of};
use super::layout_constants::Gaps;
use super::resolved_styles::{Column, EdgeDirection, LayoutHints};
use crate::ordered_map::OrderedMap;
use crate::view::model::CardEdge;

/// The most columns a layer takes without a hint.
pub const GRID_COLUMN_CAP: usize = 5;

/// How many cards of `count` stand side by side: what the hint says, all of a few,
/// or about as many as there are rows.
pub fn grid_column_count(count: usize, hint: Option<f64>) -> usize {
    if let Some(hint) = hint.filter(|hint| hint.fract() == 0.0 && *hint > 0.0) {
        return hint as usize;
    }
    if count <= GRID_COLUMN_CAP {
        return count.max(1);
    }
    let square = (count as f64).sqrt().ceil() as usize;
    square.min(GRID_COLUMN_CAP)
}

/// Extra room before a row, by its ordinal; one past the last is the room below it.
pub type RowGaps = HashMap<usize, f64>;
/// Extra room before a card, by the ordinal of its row and its id.
pub type ColumnGaps = HashMap<usize, HashMap<String, f64>>;

pub struct PlaceNodesInput<'a> {
    pub layers: &'a Layers,
    /// Whether the layers are by kind, which keeps the order of declaration.
    pub forced: bool,
    pub edges: &'a [CardEdge<'a>],
    pub directions: EdgeDirections<'a>,
    pub hints: &'a HashMap<&'a str, LayoutHints>,
    pub grid_hint: Option<f64>,
    /// The layers a titled frame starts at.
    pub group_starts: &'a HashSet<usize>,
    pub group_title_gap: f64,
    pub gaps: Gaps,
    pub width_budget: f64,
    pub row_gaps: Option<&'a RowGaps>,
    pub column_gaps: Option<&'a ColumnGaps>,
    pub measure: &'a dyn Fn(&str) -> Size,
}

#[derive(Clone, Copy, Debug)]
pub struct Size {
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Default)]
pub struct PlacedLayers {
    pub placements: OrderedMap<String, Rect>,
    pub width: f64,
    pub height: f64,
    /// Whether the width budget cut a row, so that a wider one places otherwise.
    pub width_bound: bool,
    pub rows: Vec<Vec<String>>,
}

pub fn place_nodes_in_layers(input: &PlaceNodesInput) -> PlacedLayers {
    let gap = input.gaps.node;
    let mut by_layer: BTreeMap<usize, Vec<&str>> = BTreeMap::new();
    for (id, layer) in input.layers.entries() {
        by_layer.entry(*layer).or_default().push(id);
    }
    let predecessors = predecessors_of(input);
    let mut centres: HashMap<&str, f64> = HashMap::new();
    let mut out = PlacedLayers::default();
    let mut baseline = gap;
    for (order, (layer, ids)) in by_layer.into_iter().enumerate() {
        if input.group_starts.contains(&layer) {
            baseline += input.group_title_gap;
        }
        let is_sorted = !input.forced && order > 0;
        let ids = match is_sorted {
            true => sort_by_barycenter(&ids, |id| id, &predecessors, &centres),
            false => ids,
        };
        let ids = apply_edge_direction_within_layer(bucket_by_column(ids, input.hints), input);

        let sizes: Vec<(&str, Size)> = ids.iter().map(|&id| (id, (input.measure)(id))).collect();
        let columns = grid_column_count(ids.len(), input.grid_hint);
        let rows = wrap_layer_into_rows(&sizes, columns, input.width_budget, gap);
        out.width_bound |= rows_cut_by_width(&rows, columns);

        let mut y = baseline;
        let mut bottom = baseline;
        for row in rows {
            let ordinal = out.rows.len();
            y += input
                .row_gaps
                .and_then(|gaps| gaps.get(&ordinal))
                .unwrap_or(&0.0);
            let column_gaps = input.column_gaps.and_then(|gaps| gaps.get(&ordinal));
            let mut x = gap;
            // The order of the layers below is to be the one the reservation was
            // measured on, so the centres they are sorted by leave it out.
            let mut reserved = 0.0;
            let mut row_height = 0.0f64;
            for &(id, Size { width, height }) in row {
                let column_gap = column_gaps.and_then(|gaps| gaps.get(id)).unwrap_or(&0.0);
                x += column_gap;
                reserved += column_gap;
                let place = Rect {
                    x,
                    y,
                    width,
                    height,
                };
                out.placements.set(id.into(), place);
                centres.insert(id, x + width / 2.0 - reserved);
                x += width + gap;
                out.width = out.width.max(x);
                row_height = row_height.max(height);
            }
            out.rows
                .push(row.iter().map(|&(id, _)| id.into()).collect());
            bottom = y + row_height;
            out.height = out.height.max(bottom + gap);
            y = bottom + gap;
        }
        baseline = bottom + input.gaps.layer;
    }
    let below = input.row_gaps.and_then(|gaps| gaps.get(&out.rows.len()));
    out.height += below.unwrap_or(&0.0);
    out
}

fn predecessors_of<'a>(input: &PlaceNodesInput<'a>) -> HashMap<&'a str, Vec<&'a str>> {
    let mut predecessors: HashMap<&str, Vec<&str>> = HashMap::new();
    for edge in input.edges {
        if input.layers.contains_key(&edge.from) && input.layers.contains_key(&edge.to) {
            predecessors.entry(&edge.to).or_default().push(&edge.from);
        }
    }
    predecessors
}

/// Puts each card near the middle of those that point at it, which saves crossings.
/// A card nothing placed points at goes last.
pub fn sort_by_barycenter<T: Copy>(
    cards: &[T],
    id_of: impl Fn(&T) -> &str,
    predecessors: &HashMap<&str, Vec<&str>>,
    centres: &HashMap<&str, f64>,
) -> Vec<T> {
    let barycenter = |card: &T| {
        let before = predecessors.get(id_of(card)).into_iter().flatten();
        let xs: Vec<f64> = before.filter_map(|id| centres.get(id)).copied().collect();
        let mean = xs.iter().sum::<f64>() / xs.len() as f64;
        (*card, if xs.is_empty() { f64::INFINITY } else { mean })
    };
    let mut keyed: Vec<(T, f64)> = cards.iter().map(barycenter).collect();
    keyed.sort_by(|a, b| by_value(a.1, b.1));
    keyed.into_iter().map(|(card, _)| card).collect()
}

fn bucket_by_column<'a>(mut ids: Vec<&'a str>, hints: &HashMap<&str, LayoutHints>) -> Vec<&'a str> {
    let column = |id: &str| hints.get(id).and_then(|hints| hints.column);
    ids.sort_by_key(|id| column(id).unwrap_or(Column::Center));
    ids
}

/// The rows of a layer: a new one starts at the column count, and where the next
/// card does not fit in the width.
pub fn wrap_layer_into_rows<T>(
    cards: &[(T, Size)],
    columns: usize,
    max_width: f64,
    gap: f64,
) -> Vec<&[(T, Size)]> {
    let mut rows = Vec::new();
    let mut start = 0;
    let mut width = 0.0;
    for (at, (_, size)) in cards.iter().enumerate() {
        let wider = width + gap + size.width;
        if at > start && (at - start >= columns || wider > max_width) {
            rows.push(&cards[start..at]);
            start = at;
        }
        width = if at == start { size.width } else { wider };
    }
    if start < cards.len() {
        rows.push(&cards[start..]);
    }
    rows
}

/// Whether the width cut any of the rows, so that a wider one gives others. The last
/// row may be short by itself.
pub fn rows_cut_by_width<T>(rows: &[&[T]], columns: usize) -> bool {
    let full_rows = rows.split_last().map_or(&[][..], |(_, rows)| rows);
    full_rows.iter().any(|row| row.len() < columns)
}

/// Moves the source of an edge with a `left` or `right` hint next to its target,
/// so that the arrow runs that way.
fn apply_edge_direction_within_layer<'a>(
    mut ids: Vec<&'a str>,
    input: &PlaceNodesInput,
) -> Vec<&'a str> {
    if input.directions.is_empty() {
        return ids;
    }
    for edge in input.edges {
        let place = |ids: &[&str], id: &str| ids.iter().position(|&own| own == id);
        let (Some(from), Some(to)) = (place(&ids, &edge.from), place(&ids, &edge.to)) else {
            continue;
        };
        let after = match direction_of(input.directions, edge) {
            Some(EdgeDirection::Right) => 0,
            Some(EdgeDirection::Left) => 1,
            _ => continue,
        };
        let moved = ids.remove(from);
        let to = if from < to { to - 1 } else { to };
        // The source of an edge to itself is its own target, which is gone now.
        ids.insert((to + after).min(ids.len()), moved);
    }
    ids
}

#[cfg(test)]
mod tests {
    use super::super::layout_constants::DisplayMode;
    use super::super::resolved_styles::EdgeStyle;
    use super::*;
    use crate::view::model::samples::edges;

    #[derive(Default)]
    struct Case {
        edges: Vec<CardEdge<'static>>,
        directions: OrderedMap<String, EdgeStyle>,
        column_gaps: ColumnGaps,
    }

    fn place(ids: &[&str], width_budget: f64, case: &Case) -> PlacedLayers {
        place_nodes_in_layers(&PlaceNodesInput {
            layers: &ids.iter().map(|&id| (id.to_string(), 0)).collect(),
            forced: false,
            edges: &case.edges,
            directions: EdgeDirections::of(&case.directions),
            hints: &HashMap::new(),
            grid_hint: None,
            group_starts: &HashSet::new(),
            group_title_gap: 46.0,
            gaps: DisplayMode::Shape.gaps(),
            width_budget,
            row_gaps: None,
            column_gaps: Some(&case.column_gaps),
            measure: &|_| Size {
                width: 100.0,
                height: 50.0,
            },
        })
    }

    #[test]
    fn a_few_cards_share_a_row_and_more_make_a_square() {
        let counts = [1, 5, 6, 10, 40].map(|count| grid_column_count(count, None));
        assert_eq!(counts, [1, 5, 3, 4, 5]);
        assert_eq!(grid_column_count(3, Some(7.0)), 7);
        assert_eq!(grid_column_count(3, Some(1.5)), 3);
    }

    #[test]
    fn only_a_row_cut_by_the_width_is_bound_by_it() {
        let placed = place(&["a", "b", "c"], 300.0, &Case::default());
        assert_eq!(placed.rows, [vec!["a", "b"], vec!["c"]]);
        assert!(placed.width_bound);
        assert!(!place(&["a", "b", "c"], 600.0, &Case::default()).width_bound);
    }

    #[test]
    fn a_reserved_column_moves_the_cards_after_it() {
        let column_gaps = ColumnGaps::from([(0, HashMap::from([("b".to_string(), 24.0)]))]);
        let case = Case {
            column_gaps,
            ..Case::default()
        };
        let placed = place(&["a", "b"], 600.0, &case);
        let xs: Vec<f64> = placed.placements.values().map(|place| place.x).collect();
        assert_eq!(xs, [60.0, 244.0]);
    }

    #[test]
    fn a_direction_hint_puts_the_source_beside_its_target() {
        for (direction, order) in [
            (EdgeDirection::Left, ["c", "b", "a"]),
            (EdgeDirection::Right, ["b", "a", "c"]),
        ] {
            let style = EdgeStyle {
                direction,
                ..EdgeStyle::default()
            };
            let hints = ["a->c", "b->b"].map(|key| (key.to_string(), style.clone()));
            let case = Case {
                edges: edges(&[("a", "c"), ("b", "b")]),
                directions: hints.into_iter().collect(),
                ..Case::default()
            };
            let placed = place(&["a", "b", "c"], 600.0, &case);
            assert_eq!(placed.rows, [order]);
        }
    }
}
