//! What a label box is tested against, found through a grid (the classes
//! `ObstacleIndex` and `LineIndex` of `label-placement.ts`).

use super::geometry::{Rect, segments};
use super::label_geometry::{grow_box, segment_crosses_grown_box};
use super::label_placement::EdgeLine;
use super::spatial_grid::{BoxGrid, choose_cell_size};

/// How much a query box is grown, so that the grid never misses what the exact
/// tests, which use the same epsilon, would accept.
const GRID_EPS: f64 = 1e-6;

fn query_near(grid: &mut BoxGrid, near: Rect, hits: &mut Vec<usize>) {
    grid.query(
        near.x - GRID_EPS,
        near.y - GRID_EPS,
        near.x + near.width + GRID_EPS,
        near.y + near.height + GRID_EPS,
        hits,
    );
}

/// The node cards and the boxes of the labels already placed.
pub struct ObstacleIndex {
    rects: Vec<Rect>,
    grid: BoxGrid,
    hits: Vec<usize>,
}

impl ObstacleIndex {
    pub fn new(rects: &[Rect], extent: Rect) -> Self {
        let sizes: Vec<f64> = rects.iter().map(|r| r.width.max(r.height)).collect();
        let mut index = Self {
            rects: Vec::new(),
            grid: BoxGrid::new(
                choose_cell_size(&sizes, extent.width, extent.height),
                extent.x,
                extent.y,
                extent.x + extent.width,
                extent.y + extent.height,
            ),
            hits: Vec::new(),
        };
        for &rect in rects {
            index.add(rect);
        }
        index
    }

    pub fn add(&mut self, rect: Rect) {
        self.grid.insert(
            self.rects.len(),
            rect.x,
            rect.y,
            rect.x + rect.width,
            rect.y + rect.height,
        );
        self.rects.push(rect);
    }

    /// At least every obstacle that overlaps `near`.
    pub fn near(&mut self, near: Rect) -> impl Iterator<Item = Rect> {
        query_near(&mut self.grid, near, &mut self.hits);
        self.hits.iter().map(|&id| self.rects[id])
    }
}

/// Edge lines, indexed per segment: a long route is found only near the
/// stretches it runs through.
pub struct LineIndex<'a> {
    lines: &'a [&'a EdgeLine],
    grid: BoxGrid,
    /// Per segment, its line's position in `lines` and the index of its first point.
    segments: Vec<(usize, usize)>,
    /// Per line, whether `restrict_to` allows it.
    reachable: Vec<bool>,
    /// Per line, the query that settled it, so that its other segments are skipped.
    settled: Vec<u32>,
    query_id: u32,
    hits: Vec<usize>,
}

impl<'a> LineIndex<'a> {
    pub fn new(lines: &'a [&'a EdgeLine]) -> Self {
        let mut ids = Vec::new();
        let mut boxes = Vec::new();
        let mut sizes = Vec::new();
        let mut min = (f64::INFINITY, f64::INFINITY);
        let mut max = (f64::NEG_INFINITY, f64::NEG_INFINITY);
        for (pos, line) in lines.iter().enumerate() {
            let pad = line.half_stroke;
            for (i, (a, b)) in segments(&line.points).enumerate() {
                let (x0, y0) = (a.x.min(b.x) - pad, a.y.min(b.y) - pad);
                let (x1, y1) = (a.x.max(b.x) + pad, a.y.max(b.y) + pad);
                ids.push((pos, i));
                boxes.push((x0, y0, x1, y1));
                sizes.push((b.x - a.x).hypot(b.y - a.y));
                min = (min.0.min(x0), min.1.min(y0));
                max = (max.0.max(x1), max.1.max(y1));
            }
        }
        let cell = choose_cell_size(&sizes, max.0 - min.0, max.1 - min.1);
        let mut grid = BoxGrid::new(cell, min.0, min.1, max.0, max.1);
        for (id, &(x0, y0, x1, y1)) in boxes.iter().enumerate() {
            grid.insert(id, x0, y0, x1, y1);
        }
        Self {
            lines,
            grid,
            segments: ids,
            reachable: vec![false; lines.len()],
            settled: vec![0; lines.len()],
            query_id: 0,
            hits: Vec::new(),
        }
    }

    /// Limits `crossing` to the lines at these positions. A position this index
    /// does not have, a ghost line's in the index of the real ones, is ignored.
    pub fn restrict_to(&mut self, reachable: &[usize]) {
        self.reachable.fill(false);
        for &pos in reachable {
            if let Some(slot) = self.reachable.get_mut(pos) {
                *slot = true;
            }
        }
    }

    /// How many of the allowed lines run through `label_box` with their painted
    /// stroke, the line of edge `own_index` left out.
    pub fn crossing(&mut self, label_box: Rect, own_index: i64) -> usize {
        query_near(&mut self.grid, label_box, &mut self.hits);
        self.query_id += 1;
        let mut crossed = 0;
        for &id in &self.hits {
            let (pos, i) = self.segments[id];
            if self.settled[pos] == self.query_id {
                continue;
            }
            let line = self.lines[pos];
            if !self.reachable[pos] || line.index == own_index {
                self.settled[pos] = self.query_id;
                continue;
            }
            let grown = grow_box(label_box, line.half_stroke);
            if segment_crosses_grown_box(line.points[i], line.points[i + 1], grown) {
                crossed += 1;
                self.settled[pos] = self.query_id;
            }
        }
        crossed
    }
}
