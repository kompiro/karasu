//! The inside of a deploy container: the size of a unit's card, and how the units
//! wrap into rows (`deploy-unit-grid.ts`).

use super::layer_layout_logics::{GRID_COLUMN_CAP, Size, rows_cut_by_width, wrap_layer_into_rows};
use super::text_measure::{
    CHAR_WIDTH, DESC_MAX_CONTENT_WIDTH, DESC_MAX_LINES, DESCRIPTION_FONT_RATIO, LINE_HEIGHT,
    NODE_PADDING_X, NODE_PADDING_Y, estimate_text_width, wrap_to_width,
};
use crate::view::deploy_model::DeployUnit;

pub const NODE_GAP: f64 = 16.0;
pub const CONTAINER_PADDING_X: f64 = 20.0;
/// Holds the container's label too.
pub const CONTAINER_PADDING_TOP: f64 = 36.0;
pub const CONTAINER_PADDING_BOTTOM: f64 = 20.0;
const MIN_CONTENT_WIDTH: f64 = 80.0;
const LABEL_EXTRA_WIDTH: f64 = 24.0;
/// Up to this many units stay in one column: a grid would make small containers
/// wider, and with them the canvas.
const MAX_SINGLE_COLUMN_UNITS: usize = 3;

/// A unit with the size of its card, which no width budget changes.
pub type MeasuredUnit<'a> = (&'a DeployUnit, Size);

/// The line below a unit's label: the first of its properties that is given, also
/// when that is empty.
pub fn deploy_unit_description(unit: &DeployUnit) -> Option<&str> {
    let own = &unit.properties;
    let given = [&own.runtime, &own.store_type, &own.image, &own.schedule];
    given.into_iter().flatten().next().map(String::as_str)
}

pub fn measure_deploy_unit(unit: &DeployUnit) -> Size {
    const DESCRIPTION_CHAR_WIDTH: f64 = CHAR_WIDTH * DESCRIPTION_FONT_RATIO;
    let description = deploy_unit_description(unit).filter(|text| !text.is_empty());
    let description_width = description.map_or(0.0, |text| {
        estimate_text_width(text, DESCRIPTION_CHAR_WIDTH).min(DESC_MAX_CONTENT_WIDTH)
    });
    let width = estimate_text_width(unit.name(), CHAR_WIDTH)
        .max(description_width)
        .max(MIN_CONTENT_WIDTH)
        + NODE_PADDING_X * 2.0;
    // As many lines as the drawing wraps the description into.
    let description_lines = description.map_or(0, |text| {
        let room = width - NODE_PADDING_X * 2.0;
        wrap_to_width(text, room, DESCRIPTION_CHAR_WIDTH, DESC_MAX_LINES).len()
    });
    Size {
        width,
        height: NODE_PADDING_Y * 2.0 + LINE_HEIGHT * (1 + description_lines) as f64,
    }
}

/// The units of a container in rows, and the size of the container around them.
pub struct UnitGrid<'s, 'a> {
    pub rows: Vec<&'s [MeasuredUnit<'a>]>,
    pub size: Size,
    /// Whether the width budget cut a row.
    pub width_bound: bool,
}

pub fn layout_container_units<'s, 'a>(
    units: &'s [MeasuredUnit<'a>],
    label: &str,
    width_budget: f64,
) -> UnitGrid<'s, 'a> {
    let columns = match units.len() {
        ..=MAX_SINGLE_COLUMN_UNITS => 1,
        // Not `grid_column_count`, which puts five units side by side.
        count => ((count as f64).sqrt().ceil() as usize).min(GRID_COLUMN_CAP),
    };
    let room = (width_budget - CONTAINER_PADDING_X * 2.0).max(MIN_CONTENT_WIDTH);
    let rows = wrap_layer_into_rows(units, columns, room, NODE_GAP);

    let mut content_width = MIN_CONTENT_WIDTH;
    let mut content_height = 0.0;
    for (index, row) in rows.iter().enumerate() {
        let widths = row.iter().map(|(_, size)| size.width);
        let row_width = widths.sum::<f64>() + (row.len() - 1) as f64 * NODE_GAP;
        content_width = content_width.max(row_width);
        content_height += row_height(row);
        if index > 0 {
            content_height += NODE_GAP;
        }
    }
    let label_width =
        estimate_text_width(label, CHAR_WIDTH) + CONTAINER_PADDING_X * 2.0 + LABEL_EXTRA_WIDTH;
    UnitGrid {
        size: Size {
            width: (content_width + CONTAINER_PADDING_X * 2.0).max(label_width),
            height: CONTAINER_PADDING_TOP + content_height + CONTAINER_PADDING_BOTTOM,
        },
        width_bound: rows_cut_by_width(&rows, columns),
        rows,
    }
}

pub fn row_height(row: &[MeasuredUnit]) -> f64 {
    row.iter().map(|(_, size)| size.height).fold(0.0, f64::max)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unit(runtime: Option<&str>, image: Option<&str>) -> DeployUnit {
        let mut unit = DeployUnit {
            id: "api".into(),
            ..DeployUnit::default()
        };
        unit.properties.runtime = runtime.map(String::from);
        unit.properties.image = image.map(String::from);
        unit
    }

    #[test]
    fn an_empty_property_hides_the_ones_after_it_and_takes_no_line() {
        assert_eq!(
            deploy_unit_description(&unit(None, Some("nginx"))),
            Some("nginx")
        );
        let hidden = unit(Some(""), Some("nginx"));
        assert_eq!(deploy_unit_description(&hidden), Some(""));
        assert_eq!(measure_deploy_unit(&hidden).height, 66.0);
        assert_eq!(measure_deploy_unit(&unit(None, Some("nginx"))).height, 84.0);
    }

    fn row_lengths(count: usize, width_budget: f64) -> (Vec<usize>, bool) {
        let unit = unit(None, None);
        let units = vec![(&unit, measure_deploy_unit(&unit)); count];
        let grid = layout_container_units(&units, "", width_budget);
        let lengths = grid.rows.iter().map(|row| row.len()).collect();
        (lengths, grid.width_bound)
    }

    #[test]
    fn units_make_a_grid_from_the_fourth_on() {
        assert_eq!(row_lengths(3, 1200.0), (vec![1, 1, 1], false));
        assert_eq!(row_lengths(4, 1200.0), (vec![2, 2], false));
        assert_eq!(row_lengths(5, 1200.0), (vec![3, 2], false));
        assert_eq!(row_lengths(40, 1200.0).0[0], 5);
        // A card is 160 wide.
        assert_eq!(row_lengths(5, 400.0), (vec![2, 2, 1], true));
    }

    #[test]
    fn a_container_without_units_has_room_for_its_label() {
        let grid = layout_container_units(&[], "", 1200.0);
        assert_eq!((grid.size.width, grid.size.height), (120.0, 56.0));
    }
}
