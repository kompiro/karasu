//! Moves the external services of a system into columns beside its other cards, so
//! that the edges of several users of them do not cross (`external-columns.ts`).

use std::collections::{HashMap, HashSet};

use super::geometry::{Bounds, by_value};
use super::layer_assignment::{EXTERNAL, system_tier};
use super::layout_constants::CONTAINER_PADDING;
use super::layout_types::{ContainerRect, Nodes};
use super::resolved_styles::{Column, LayoutHints};
use crate::view::model::{CardEdge, KrsNode};

const EXTERNAL_SIDE_GAP: f64 = 100.0;
const EXTERNAL_STACK_GAP: f64 = 24.0;
/// How far from the centre a mean has to be to count as beside it.
const SIDE_SPLIT_EPSILON: f64 = 0.5;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColumnSide {
    Left,
    Right,
}

/// The side of each card that was moved to one.
pub type SideColumns = HashMap<String, ColumnSide>;

struct External {
    id: String,
    /// The side the author asked for.
    hinted: Option<ColumnSide>,
    /// The mean of the middles of the cards that use it.
    user_x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// `cards` are those of one system, whose frames are the ones in `systems`.
pub fn place_external_services_on_sides<'a>(
    cards: impl IntoIterator<Item = &'a KrsNode>,
    systems: &HashSet<&str>,
    nodes: &mut Nodes,
    containers: &mut [ContainerRect],
    edges: &[CardEdge],
    hints: &HashMap<&str, LayoutHints>,
) -> SideColumns {
    let (external, own): (Vec<&KrsNode>, Vec<&KrsNode>) = cards
        .into_iter()
        .partition(|card| system_tier(card) == EXTERNAL);
    let ids = |cards: Vec<&'a KrsNode>| -> HashSet<&str> {
        cards.into_iter().map(|card| card.id.as_str()).collect()
    };
    let (external, own) = (ids(external), ids(own));
    let drawn = || nodes.values().filter(|node| !node.ghost);
    let externals: Vec<External> = drawn()
        .filter(|node| external.contains(node.id.as_str()))
        .map(|node| {
            let into = edges.iter().filter(|edge| edge.to == node.id);
            let users = into.filter_map(|edge| nodes.get(&edge.from));
            let xs: Vec<f64> = users.map(|user| user.rect.centre().x).collect();
            let mean = xs.iter().sum::<f64>() / xs.len() as f64;
            External {
                id: node.id.clone(),
                hinted: hinted_side(hints, &node.id),
                user_x: if xs.is_empty() {
                    node.rect.centre().x
                } else {
                    mean
                },
                y: node.rect.y,
                width: node.rect.width,
                height: node.rect.height,
            }
        })
        .collect();
    let is_other = |id: &str| own.contains(id) && !external.contains(id);
    let others = drawn()
        .filter(|node| is_other(&node.id))
        .map(|node| node.rect);
    let others: Vec<_> = others.collect();
    if externals.is_empty() || others.is_empty() {
        return SideColumns::new();
    }
    // The edges of one user do not cross each other, and a row below is smaller.
    let into = edges
        .iter()
        .filter(|edge| external.contains(edge.to.as_str()));
    let users: HashSet<&str> = into.map(|edge| edge.from.as_str()).collect();
    if users.len() < 2 && externals.iter().all(|own| own.hinted.is_none()) {
        return SideColumns::new();
    }

    let content = Bounds::around_rects(others);
    let side_of = side_rule(&externals, content.centre().x);
    let (mut left, mut right): (Vec<External>, Vec<External>) = externals
        .into_iter()
        .partition(|own| side_of(own) == ColumnSide::Left);
    let mut around = content;
    let mut sides = SideColumns::new();
    for (column, side) in [
        (&mut left, ColumnSide::Left),
        (&mut right, ColumnSide::Right),
    ] {
        if column.is_empty() {
            continue;
        }
        let width = column.iter().map(|own| own.width).fold(0.0, f64::max);
        let x = match side {
            ColumnSide::Left => content.min_x - EXTERNAL_SIDE_GAP - width,
            ColumnSide::Right => content.max_x + EXTERNAL_SIDE_GAP,
        };
        around.min_x = around.min_x.min(x - CONTAINER_PADDING);
        around.max_x = around.max_x.max(x + width + CONTAINER_PADDING);
        stack_column(column, content.min_y, content.max_y);
        for own in column {
            around.min_y = around.min_y.min(own.y);
            around.max_y = around.max_y.max(own.y + own.height);
            if let Some(node) = nodes.get_mut(&own.id) {
                (node.rect.x, node.rect.y) = (x, own.y);
            }
            sides.insert(own.id.clone(), side);
        }
    }
    let has = |side: ColumnSide| sides.values().any(|&own| own == side);
    let (has_left, has_right) = (has(ColumnSide::Left), has(ColumnSide::Right));
    for frame in containers {
        if systems.contains(frame.id.as_str()) {
            let mut grown = frame.rect.bounds();
            if has_left {
                grown.min_x = grown.min_x.min(around.min_x);
            }
            if has_right {
                grown.max_x = grown.max_x.max(around.max_x);
            }
            // A crowded column reaches past the cards beside it.
            if around.min_y < grown.min_y {
                grown.min_y = around.min_y - CONTAINER_PADDING;
            }
            if around.max_y > grown.max_y {
                grown.max_y = around.max_y + CONTAINER_PADDING;
            }
            frame.rect = grown.into();
        }
    }
    sides
}

fn hinted_side(hints: &HashMap<&str, LayoutHints>, id: &str) -> Option<ColumnSide> {
    match hints.get(id)?.column? {
        Column::Left => Some(ColumnSide::Left),
        Column::Center => None,
        Column::Right => Some(ColumnSide::Right),
    }
}

/// The side for a card without a hint: split at the median where the users are on
/// both sides of the centre, else all on the side of their users.
fn side_rule(externals: &[External], centre: f64) -> impl Fn(&External) -> ColumnSide + use<> {
    let free = externals.iter().filter(|own| own.hinted.is_none());
    let mut xs: Vec<f64> = free.map(|own| own.user_x).collect();
    xs.sort_by(|&a, &b| by_value(a, b));
    let is_left = xs.first().is_some_and(|&x| x < centre - SIDE_SPLIT_EPSILON);
    let is_right = xs.last().is_some_and(|&x| x > centre + SIDE_SPLIT_EPSILON);
    let split_at = match (is_left, is_right) {
        (true, true) => xs[(xs.len() - 1) / 2],
        (_, true) => f64::NEG_INFINITY,
        _ => f64::INFINITY,
    };
    move |own| {
        let side = match own.user_x <= split_at {
            true => ColumnSide::Left,
            false => ColumnSide::Right,
        };
        own.hinted.unwrap_or(side)
    }
}

/// Spreads the cards of a column evenly from `top` to `bottom`, or where they do
/// not fit, stacks them around the middle.
fn stack_column(column: &mut [External], top: f64, bottom: f64) {
    column.sort_by(|a, b| by_value(a.user_x, b.user_x).then(by_value(a.y, b.y)));
    let span = bottom - top;
    let step = span / (column.len() + 1) as f64;
    let spread = |(i, own): (usize, &External)| top + (i + 1) as f64 * step - own.height / 2.0;
    let ys: Vec<f64> = column.iter().enumerate().map(spread).collect();
    let is_crowded =
        (1..column.len()).any(|i| ys[i] - (ys[i - 1] + column[i - 1].height) < EXTERNAL_STACK_GAP);
    if !is_crowded {
        for (own, y) in column.iter_mut().zip(ys) {
            own.y = y;
        }
        return;
    }
    let heights: f64 = column.iter().map(|own| own.height).sum();
    let stacked = heights + (column.len() - 1) as f64 * EXTERNAL_STACK_GAP;
    let mut y = top + (span - stacked) / 2.0;
    for own in column {
        own.y = y;
        y += own.height + EXTERNAL_STACK_GAP;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn external(id: &str, user_x: f64) -> External {
        External {
            id: id.into(),
            hinted: None,
            user_x,
            y: 0.0,
            width: 100.0,
            height: 40.0,
        }
    }

    fn sides(xs: &[f64]) -> Vec<ColumnSide> {
        let externals: Vec<External> = xs.iter().map(|&x| external("e", x)).collect();
        let side_of = side_rule(&externals, 100.0);
        externals.iter().map(side_of).collect()
    }

    #[test]
    fn the_columns_split_only_where_the_users_are_on_both_sides() {
        use ColumnSide::{Left, Right};
        assert_eq!(sides(&[50.0, 100.0, 150.0]), [Left, Left, Right]);
        assert_eq!(sides(&[100.0, 150.0]), [Right, Right]);
        assert_eq!(sides(&[100.0, 100.0]), [Left, Left]);
    }

    #[test]
    fn a_crowded_column_reaches_past_the_content_on_both_ends() {
        let mut column = [external("b", 2.0), external("a", 1.0)];
        stack_column(&mut column, 0.0, 300.0);
        let places: Vec<_> = column.iter().map(|own| (own.id.as_str(), own.y)).collect();
        assert_eq!(places, [("a", 80.0), ("b", 180.0)]);
        stack_column(&mut column, 0.0, 60.0);
        assert_eq!([column[0].y, column[1].y], [-22.0, 42.0]);
    }
}
