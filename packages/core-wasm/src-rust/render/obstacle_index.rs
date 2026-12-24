//! The cards and frame pieces a route must not cross, found through a grid
//! (`obstacle-index.ts`).

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use super::frame_geometry::{build_frames_of_node, frame_pieces};
use super::geometry::{Bounds, Point, point_pairs, segment_crosses_rect};
use super::layout_types::{ContainerRect, ExpandedFrames, LayoutEdge, Nodes};
use super::spatial_grid::{BoxGrid, choose_cell_size};

/// Whose box an obstacle is, by the number its id was given.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Owner {
    Card(usize),
    Frame(usize),
}

/// Built once per run of the routing chain: cards and frames stay where they are.
pub struct ObstacleIndex {
    obstacles: Vec<(Bounds, Owner)>,
    /// The number of each id, of a card or a frame.
    numbers: HashMap<String, usize>,
    /// Per number, the frames around the card with that id.
    frames_of: Vec<HashSet<usize>>,
    /// Behind a `RefCell` because a query marks what it found.
    grid: RefCell<BoxGrid>,
}

impl ObstacleIndex {
    pub fn build<'a>(
        nodes: &'a Nodes,
        frames: &[&'a ContainerRect],
        expanded_frames: Option<&'a ExpandedFrames>,
    ) -> Self {
        let mut numbers = HashMap::new();
        let mut number_of = |id: &str| {
            let next = numbers.len();
            *numbers.entry(id.to_string()).or_insert(next)
        };
        let mut obstacles = Vec::new();
        for node in nodes.values() {
            obstacles.push((node.rect.bounds(), Owner::Card(number_of(&node.id))));
        }
        for frame in frames {
            let owner = Owner::Frame(number_of(&frame.id));
            obstacles.extend(frame_pieces(frame).iter().map(|r| (r.bounds(), owner)));
        }
        let around = build_frames_of_node(nodes, frames, expanded_frames);
        let around: Vec<(usize, HashSet<usize>)> = around
            .into_iter()
            .map(|(id, frames)| {
                (
                    number_of(id),
                    frames.into_iter().map(&mut number_of).collect(),
                )
            })
            .collect();
        let mut frames_of = vec![HashSet::new(); numbers.len()];
        for (number, frames) in around {
            frames_of[number] = frames;
        }

        let extent = Bounds::around(obstacles.iter().flat_map(|(bounds, _)| bounds.corners()));
        let sizes = obstacles.iter().map(|(b, _)| b.width().max(b.height()));
        let mut grid = BoxGrid::new(choose_cell_size(sizes.collect(), &extent), &extent);
        for (id, (bounds, _)) in obstacles.iter().enumerate() {
            grid.insert(id, bounds);
        }
        Self {
            obstacles,
            numbers,
            frames_of,
            grid: RefCell::new(grid),
        }
    }

    /// What is in the way of an edge: everything but its own two cards and the
    /// frames around either of them.
    pub fn for_edge(&self, edge: &LayoutEdge) -> ObstacleQuery<'_> {
        ObstacleQuery {
            index: self,
            ends: [&edge.from, &edge.to].map(|id| self.numbers.get(id).copied()),
        }
    }
}

/// The obstacles as one edge sees them.
pub struct ObstacleQuery<'i> {
    index: &'i ObstacleIndex,
    /// The numbers of the edge's two cards.
    ends: [Option<usize>; 2],
}

impl ObstacleQuery<'_> {
    fn is_exempt(&self, owner: Owner) -> bool {
        self.ends.iter().flatten().any(|&end| match owner {
            Owner::Card(card) => card == end,
            Owner::Frame(frame) => self.index.frames_of[end].contains(&frame),
        })
    }

    /// Whether the segment runs through the inside of an obstacle.
    pub fn segment_crosses(&self, a: Point, b: Point) -> bool {
        let blocks = |id: usize| {
            let (bounds, owner) = &self.index.obstacles[id];
            !self.is_exempt(*owner) && segment_crosses_rect(a, b, bounds)
        };
        // The grid has no cell for a point that is not finite.
        if [a.x, a.y, b.x, b.y].iter().all(|c| c.is_finite()) {
            let near = self.index.grid.borrow_mut().query(&Bounds::around([a, b]));
            near.into_iter().any(blocks)
        } else {
            (0..self.index.obstacles.len()).any(blocks)
        }
    }

    pub fn polyline_clear(&self, path: &[Point]) -> bool {
        !point_pairs(path).any(|(a, b)| self.segment_crosses(a, b))
    }
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{edge, frame, nodes, p, rect};
    use super::*;

    #[test]
    fn an_edge_is_not_blocked_by_its_own_cards_and_frames() {
        let nodes = nodes(&[
            ("a", rect(0.0, 0.0, 10.0, 10.0)),
            ("b", rect(50.0, 0.0, 10.0, 10.0)),
            ("c", rect(100.0, 0.0, 10.0, 10.0)),
        ]);
        let around = frame("f", rect(-5.0, -5.0, 70.0, 20.0));
        let index = ObstacleIndex::build(&nodes, &[&around], None);
        let line = [p(5.0, 5.0), p(105.0, 5.0)];
        let crosses = |from: &str, to: &str, a, b| {
            index.for_edge(&edge(from, to, &line)).segment_crosses(a, b)
        };
        assert!(!crosses("a", "c", p(5.0, 5.0), p(45.0, 5.0)));
        assert!(crosses("a", "c", p(5.0, 5.0), p(105.0, 5.0)), "the card b");
        assert!(crosses("c", "x", p(5.0, 12.0), p(105.0, 12.0)), "the frame");
        assert!(crosses("a", "c", p(5.0, 5.0), p(f64::NAN, 5.0)));
    }
}
