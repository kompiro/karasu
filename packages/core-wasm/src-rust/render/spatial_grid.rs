//! A uniform grid over boxes (`spatial-grid.ts`). It only narrows a search: a
//! query finds every box that meets the asked one, and some that do not, so the
//! caller tests each candidate itself.

use std::collections::HashMap;
use std::ops::RangeInclusive;

use super::geometry::{Bounds, by_value};

const MIN_CELL: f64 = 16.0;
/// Bounds what inserting one very long box costs.
const MAX_CELLS_PER_AXIS: usize = 512;

/// The cell size for `sizes.len()` boxes of these sizes over `extent`: the
/// median size, or the cell that holds one box if they were spread evenly when
/// that is smaller.
pub fn choose_cell_size(mut sizes: Vec<f64>, extent: &Bounds) -> f64 {
    let (width, height) = (extent.width(), extent.height());
    let mut cell = f64::INFINITY;
    if !sizes.is_empty() {
        sizes.sort_by(|&a, &b| by_value(a, b));
        let median = sizes[sizes.len() / 2];
        let density = (width * height / sizes.len() as f64).sqrt();
        for estimate in [median, density] {
            if estimate.is_finite() {
                cell = cell.min(estimate);
            }
        }
    }
    if !cell.is_finite() || cell <= MIN_CELL {
        cell = MIN_CELL;
    }
    for side in [width, height] {
        if side.is_finite() {
            cell = cell.max(side / MAX_CELLS_PER_AXIS as f64);
        }
    }
    cell
}

/// One axis of the grid. What lies outside falls into the border cells.
struct Axis {
    origin: f64,
    cell: f64,
    cells: usize,
}

impl Axis {
    fn new(cell: f64, min: f64, max: f64) -> Self {
        let origin = if min.is_finite() { min } else { 0.0 };
        let extent = max - origin;
        let cells = if extent > 0.0 && extent.is_finite() {
            ((extent / cell) as usize + 1).min(MAX_CELLS_PER_AXIS)
        } else {
            1
        };
        Self {
            origin,
            cell,
            cells,
        }
    }

    fn at(&self, value: f64) -> usize {
        // The cast turns what is below 0 into 0.
        (((value - self.origin) / self.cell) as usize).min(self.cells - 1)
    }

    fn range(&self, min: f64, max: f64) -> RangeInclusive<usize> {
        self.at(min)..=self.at(max)
    }
}

pub struct BoxGrid {
    columns: Axis,
    rows: Axis,
    /// The boxes that cover a cell, by row and column.
    cells: HashMap<(usize, usize), Vec<usize>>,
    /// Per box, the last query that found it: a box in several cells is found once.
    found_by: Vec<usize>,
    queries: usize,
}

impl BoxGrid {
    /// `cell` comes from [`choose_cell_size`].
    pub fn new(cell: f64, extent: &Bounds) -> Self {
        Self {
            columns: Axis::new(cell, extent.min_x, extent.max_x),
            rows: Axis::new(cell, extent.min_y, extent.max_y),
            cells: HashMap::new(),
            found_by: Vec::new(),
            queries: 0,
        }
    }

    pub fn insert(&mut self, id: usize, bounds: &Bounds) {
        if id >= self.found_by.len() {
            self.found_by.resize(id + 1, 0);
        }
        for row in self.rows.range(bounds.min_y, bounds.max_y) {
            for column in self.columns.range(bounds.min_x, bounds.max_x) {
                self.cells.entry((row, column)).or_default().push(id);
            }
        }
    }

    /// The boxes that share a cell with `bounds`, each once, in no useful order.
    pub fn query(&mut self, bounds: &Bounds) -> Vec<usize> {
        self.queries += 1;
        let mut found = Vec::new();
        for row in self.rows.range(bounds.min_y, bounds.max_y) {
            for column in self.columns.range(bounds.min_x, bounds.max_x) {
                for &id in self.cells.get(&(row, column)).into_iter().flatten() {
                    if self.found_by[id] != self.queries {
                        self.found_by[id] = self.queries;
                        found.push(id);
                    }
                }
            }
        }
        found
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bounds(min_x: f64, min_y: f64, max_x: f64, max_y: f64) -> Bounds {
        Bounds {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    #[test]
    fn finds_a_box_once_and_leaves_out_far_ones() {
        let mut grid = BoxGrid::new(16.0, &bounds(0.0, 0.0, 1000.0, 1000.0));
        grid.insert(0, &bounds(0.0, 0.0, 200.0, 5.0));
        grid.insert(1, &bounds(900.0, 900.0, 910.0, 910.0));
        // Outside the extent: kept in the border cell.
        grid.insert(2, &bounds(-50.0, -50.0, -40.0, -40.0));
        assert_eq!(grid.query(&bounds(20.0, 0.0, 190.0, 5.0)), [0]);
        assert_eq!(grid.query(&bounds(905.0, 905.0, 2000.0, 2000.0)), [1]);
        assert!(grid.query(&bounds(-60.0, -60.0, -45.0, -45.0)).contains(&2));
    }

    #[test]
    fn sizes_cells_by_the_median_the_density_and_the_limits() {
        let extent = bounds(0.0, 0.0, 1000.0, 1000.0);
        assert_eq!(choose_cell_size(vec![300.0, 40.0, 50.0], &extent), 50.0);
        assert_eq!(choose_cell_size(vec![900.0; 100], &extent), 100.0);
        assert_eq!(choose_cell_size(vec![1.0], &extent), MIN_CELL);
        assert_eq!(choose_cell_size(Vec::new(), &Bounds::EMPTY), MIN_CELL);
        let wide = bounds(0.0, 0.0, 51_200.0, 10.0);
        assert_eq!(choose_cell_size(vec![1.0], &wide), 100.0);
    }
}
