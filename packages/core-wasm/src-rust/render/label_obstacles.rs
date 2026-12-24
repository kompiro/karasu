//! What a label box is tested against, found through a grid (the classes
//! `ObstacleIndex` and `LineIndex` of `label-placement.ts`).

use super::geometry::{Bounds, EPS, point_pairs};
use super::label_geometry::segment_crosses_grown_box;
use super::label_placement::EdgeLine;
use super::spatial_grid::{BoxGrid, choose_cell_size};

/// The boxes that may touch `asked`. It is grown so that the grid never misses
/// what the exact tests, which use the same epsilon, would accept.
fn query_near(grid: &mut BoxGrid, asked: &Bounds) -> Vec<usize> {
    grid.query(&asked.grown(EPS, EPS))
}

/// The node cards and the boxes of the labels already placed.
pub struct ObstacleIndex {
    boxes: Vec<Bounds>,
    grid: BoxGrid,
}

impl ObstacleIndex {
    pub fn new(cards: &[Bounds], extent: &Bounds) -> Self {
        let sizes = cards.iter().map(|b| b.width().max(b.height())).collect();
        let mut index = Self {
            boxes: Vec::new(),
            grid: BoxGrid::new(choose_cell_size(sizes, extent), extent),
        };
        for &card in cards {
            index.add(card);
        }
        index
    }

    pub fn add(&mut self, obstacle: Bounds) {
        self.grid.insert(self.boxes.len(), &obstacle);
        self.boxes.push(obstacle);
    }

    /// At least every obstacle that overlaps `asked`.
    pub fn near(&mut self, asked: &Bounds) -> impl Iterator<Item = &Bounds> {
        let found = query_near(&mut self.grid, asked);
        found.into_iter().map(|id| &self.boxes[id])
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
}

impl<'a> LineIndex<'a> {
    pub fn new(lines: &'a [&'a EdgeLine]) -> Self {
        let mut segments = Vec::new();
        let mut boxes = Vec::new();
        let mut lengths = Vec::new();
        for (pos, line) in lines.iter().enumerate() {
            let pad = line.half_stroke;
            for (i, (a, b)) in point_pairs(&line.points).enumerate() {
                segments.push((pos, i));
                boxes.push(Bounds::around([a, b]).grown(pad, pad));
                lengths.push((b.x - a.x).hypot(b.y - a.y));
            }
        }
        let extent = Bounds::around(boxes.iter().flat_map(Bounds::corners));
        let mut grid = BoxGrid::new(choose_cell_size(lengths, &extent), &extent);
        for (id, bounds) in boxes.iter().enumerate() {
            grid.insert(id, bounds);
        }
        Self {
            lines,
            grid,
            segments,
            reachable: vec![false; lines.len()],
            settled: vec![0; lines.len()],
            query_id: 0,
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
    pub fn crossing(&mut self, label_box: &Bounds, own_index: i64) -> usize {
        self.query_id += 1;
        let mut crossed = 0;
        for id in query_near(&mut self.grid, label_box) {
            let (pos, i) = self.segments[id];
            if self.settled[pos] == self.query_id {
                continue;
            }
            let line = self.lines[pos];
            if !self.reachable[pos] || line.index == own_index {
                self.settled[pos] = self.query_id;
                continue;
            }
            let grown = label_box.grown(line.half_stroke, line.half_stroke);
            if segment_crosses_grown_box(line.points[i], line.points[i + 1], &grown) {
                crossed += 1;
                self.settled[pos] = self.query_id;
            }
        }
        crossed
    }
}
