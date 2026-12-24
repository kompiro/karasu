//! A uniform grid over bounding boxes (`spatial-grid.ts`).
//!
//! It only narrows down: a query returns every box that shares a cell with the
//! queried one, so at least all that touch it, and the caller runs the exact test.

use std::collections::HashMap;

/// The smallest cell `choose_cell_size` returns.
const MIN_CELL: f64 = 16.0;
/// The most cells along either axis, which bounds what one long box costs.
const MAX_CELLS_PER_AXIS: f64 = 512.0;

/// The cell size for boxes of the given `sizes` on an extent: the median size or
/// the cell that holds one box on average, whichever is smaller, within the
/// limits above.
pub fn choose_cell_size(sizes: &[f64], extent_w: f64, extent_h: f64) -> f64 {
    let mut cell = f64::INFINITY;
    if !sizes.is_empty() {
        let mut sorted = sizes.to_vec();
        sorted.sort_by(f64::total_cmp);
        let median = sorted[sorted.len() / 2];
        let density = (extent_w * extent_h / sizes.len() as f64).sqrt();
        for estimate in [median, density] {
            if estimate.is_finite() && estimate < cell {
                cell = estimate;
            }
        }
    }
    if !cell.is_finite() || cell <= MIN_CELL {
        cell = MIN_CELL;
    }
    for extent in [extent_w, extent_h] {
        if extent.is_finite() && extent / cell > MAX_CELLS_PER_AXIS {
            cell = extent / MAX_CELLS_PER_AXIS;
        }
    }
    cell
}

pub struct BoxGrid {
    cell_size: f64,
    origin_x: f64,
    origin_y: f64,
    cols: usize,
    rows: usize,
    /// `row * cols + col` to the ids of the boxes over that cell.
    cells: HashMap<usize, Vec<usize>>,
    /// Per id, the query that last reported it.
    stamps: Vec<u32>,
    query_id: u32,
}

impl BoxGrid {
    /// A grid over the extent. Boxes outside it belong to the cells at its border.
    pub fn new(cell_size: f64, min_x: f64, min_y: f64, max_x: f64, max_y: f64) -> Self {
        let cell_size = if cell_size > 0.0 && cell_size.is_finite() {
            cell_size
        } else {
            MIN_CELL
        };
        let origin_x = if min_x.is_finite() { min_x } else { 0.0 };
        let origin_y = if min_y.is_finite() { min_y } else { 0.0 };
        Self {
            cell_size,
            origin_x,
            origin_y,
            cols: axis_cells(max_x - origin_x, cell_size),
            rows: axis_cells(max_y - origin_y, cell_size),
            cells: HashMap::new(),
            stamps: Vec::new(),
            query_id: 0,
        }
    }

    fn col(&self, x: f64) -> usize {
        cell_at((x - self.origin_x) / self.cell_size, self.cols)
    }

    fn row(&self, y: f64) -> usize {
        cell_at((y - self.origin_y) / self.cell_size, self.rows)
    }

    /// Registers the closed box under `id`, a small number.
    pub fn insert(&mut self, id: usize, min_x: f64, min_y: f64, max_x: f64, max_y: f64) {
        if id >= self.stamps.len() {
            self.stamps.resize(id + 1, 0);
        }
        let (c0, c1) = (self.col(min_x), self.col(max_x));
        for r in self.row(min_y)..=self.row(max_y) {
            for c in c0..=c1 {
                self.cells.entry(r * self.cols + c).or_default().push(id);
            }
        }
    }

    /// Fills `out` with every id whose box shares a cell with the closed box,
    /// each once and in no particular order.
    pub fn query(&mut self, min_x: f64, min_y: f64, max_x: f64, max_y: f64, out: &mut Vec<usize>) {
        out.clear();
        self.query_id += 1;
        let (c0, c1) = (self.col(min_x), self.col(max_x));
        for r in self.row(min_y)..=self.row(max_y) {
            for c in c0..=c1 {
                let Some(ids) = self.cells.get(&(r * self.cols + c)) else {
                    continue;
                };
                for &id in ids {
                    if self.stamps[id] != self.query_id {
                        self.stamps[id] = self.query_id;
                        out.push(id);
                    }
                }
            }
        }
    }
}

fn axis_cells(extent: f64, cell_size: f64) -> usize {
    if extent > 0.0 && extent.is_finite() {
        ((extent / cell_size).floor() + 1.0).min(MAX_CELLS_PER_AXIS) as usize
    } else {
        1
    }
}

/// The cell `at` falls in, held to the `count` cells of its axis: the cast takes
/// a negative number to 0.
fn cell_at(at: f64, count: usize) -> usize {
    (at as usize).min(count - 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_query_reports_a_box_over_several_cells_once() {
        let mut grid = BoxGrid::new(16.0, 0.0, 0.0, 160.0, 160.0);
        grid.insert(0, 0.0, 0.0, 100.0, 5.0);
        grid.insert(1, 120.0, 120.0, 130.0, 130.0);
        let mut out = Vec::new();
        grid.query(0.0, 0.0, 90.0, 20.0, &mut out);
        assert_eq!(out, [0]);
    }

    #[test]
    fn boxes_outside_the_extent_are_found_at_the_border() {
        let mut grid = BoxGrid::new(16.0, 0.0, 0.0, 160.0, 160.0);
        grid.insert(0, -50.0, -50.0, -40.0, -40.0);
        grid.insert(1, 500.0, 500.0, 510.0, 510.0);
        let mut out = Vec::new();
        grid.query(-45.0, -45.0, -44.0, -44.0, &mut out);
        assert_eq!(out, [0]);
        grid.query(505.0, 505.0, 506.0, 506.0, &mut out);
        assert_eq!(out, [1]);
    }

    #[test]
    fn the_cell_size_stays_within_its_limits() {
        assert_eq!(choose_cell_size(&[], 0.0, 0.0), MIN_CELL);
        assert_eq!(choose_cell_size(&[2.0, 3.0], 100.0, 100.0), MIN_CELL);
        assert_eq!(choose_cell_size(&[20.0, 40.0, 30.0], 1e3, 1e3), 30.0);
        assert_eq!(choose_cell_size(&[20.0], 51_200.0, 10.0), 100.0);
        assert_eq!(
            choose_cell_size(&[], f64::NEG_INFINITY, f64::NEG_INFINITY),
            MIN_CELL
        );
    }
}
