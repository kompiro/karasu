//! What a frame covers, and which frames enclose a card (`frame-geometry.ts`).

use std::collections::{HashMap, HashSet};

use super::geometry::{Point, Rect, by_value};
use super::layout_types::{ContainerRect, ExpandedFrames, Nodes};

/// The boxes a frame covers: a widened one is not its bounding box.
pub fn frame_pieces(frame: &ContainerRect) -> &[Rect] {
    match &frame.coverage {
        Some(pieces) => pieces,
        None => std::slice::from_ref(&frame.rect),
    }
}

/// The closed outline a frame is drawn with, and the boxes it covers.
pub fn drawn_frame(frame: &ContainerRect) -> (Vec<Point>, Vec<Rect>) {
    if let Some(pieces) = &frame.coverage
        && let Some(mut outline) = rect_union_outline(pieces)
    {
        outline.extend(outline.first().copied());
        return (outline, pieces.clone());
    }
    let Rect { x, y, .. } = frame.rect;
    let (right, bottom) = (frame.rect.right(), frame.rect.bottom());
    let corners = [(x, y), (right, y), (right, bottom), (x, bottom), (x, y)];
    let outline = corners.map(|(x, y)| Point { x, y }).to_vec();
    (outline, vec![frame.rect])
}

/// A stretch of x over which a union of boxes has one top and one bottom.
struct Slab {
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
}

/// The corners of the union of the boxes, or `None` where it is not one polygon
/// without a hole.
pub fn rect_union_outline(rects: &[Rect]) -> Option<Vec<Point>> {
    if rects.len() < 2 {
        return None;
    }
    let mut xs: Vec<f64> = rects.iter().flat_map(|r| [r.x, r.right()]).collect();
    xs.sort_by(|a, b| by_value(*a, *b));
    xs.dedup();
    let mut slabs: Vec<Slab> = Vec::new();
    for pair in xs.windows(2) {
        let [left, right] = [pair[0], pair[1]];
        let slab = slab_of(rects, left, right)?;
        match slabs.last_mut() {
            Some(last) if last.top == slab.top && last.bottom == slab.bottom => last.right = right,
            _ => slabs.push(slab),
        }
    }
    let mut points = Vec::new();
    for slab in &slabs {
        push_corner(&mut points, slab.left, slab.top);
        push_corner(&mut points, slab.right, slab.top);
    }
    for slab in slabs.iter().rev() {
        push_corner(&mut points, slab.right, slab.bottom);
        push_corner(&mut points, slab.left, slab.bottom);
    }
    Some(points)
}

/// The part of the union between two neighbouring sides. `None` where nothing is
/// there, or where the boxes leave a hole.
fn slab_of(rects: &[Rect], left: f64, right: f64) -> Option<Slab> {
    let middle = (left + right) / 2.0;
    let covers = |r: &&Rect| r.x <= middle && middle <= r.right();
    let mut covering: Vec<&Rect> = rects.iter().filter(covers).collect();
    covering.sort_by(|a, b| by_value(a.y, b.y));
    let top = covering.first()?.y;
    let mut bottom = top;
    for rect in covering {
        if rect.y > bottom {
            return None;
        }
        bottom = bottom.max(rect.bottom());
    }
    Some(Slab {
        left,
        right,
        top,
        bottom,
    })
}

/// Adds a corner, unless it repeats the last one; a point between two others on
/// one side is no corner.
fn push_corner(points: &mut Vec<Point>, x: f64, y: f64) {
    let point = Point { x, y };
    if points.last() == Some(&point) {
        return;
    }
    if let [.., before, last] = points.as_mut_slice()
        && ((before.x == last.x && last.x == x) || (before.y == last.y && last.y == y))
    {
        *last = point;
        return;
    }
    points.push(point);
}

/// The ids of the frames around each card, by the card's id. A container
/// expanded in place is in its own frame only.
pub fn build_frames_of_node<'a>(
    nodes: &'a Nodes,
    frames: &[&'a ContainerRect],
    expanded_frames: Option<&'a ExpandedFrames>,
) -> HashMap<&'a str, HashSet<&'a str>> {
    let mut frames_of = HashMap::new();
    for node in nodes.values() {
        let around = |frame: &&&ContainerRect| {
            frame_pieces(frame)
                .iter()
                .any(|piece| piece.holds(&node.rect))
        };
        let ids = frames.iter().filter(around).map(|frame| frame.id.as_str());
        frames_of.insert(node.id.as_str(), ids.collect());
    }
    for (id, frame) in expanded_frames.map_or(&[][..], |frames| frames.entries()) {
        frames_of.insert(id, HashSet::from([frame.id.as_str()]));
    }
    frames_of
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{frame, nodes, p, rect};
    use super::*;

    #[test]
    fn the_outline_of_a_union_lists_its_corners_only() {
        let l = [rect(0.0, 0.0, 10.0, 30.0), rect(10.0, 20.0, 10.0, 10.0)];
        let corners = [
            (0.0, 0.0),
            (10.0, 0.0),
            (10.0, 20.0),
            (20.0, 20.0),
            (20.0, 30.0),
        ];
        let mut outline: Vec<Point> = corners.map(|(x, y)| p(x, y)).to_vec();
        outline.push(p(0.0, 30.0));
        assert_eq!(rect_union_outline(&l), Some(outline));
        let apart = [rect(0.0, 0.0, 10.0, 10.0), rect(0.0, 20.0, 10.0, 10.0)];
        assert_eq!(rect_union_outline(&apart), None);
    }

    #[test]
    fn a_card_is_in_the_pieces_of_a_frame_and_not_in_its_box() {
        let nodes = nodes(&[
            ("in", rect(10.0, 10.0, 10.0, 10.0)),
            ("out", rect(80.0, 10.0, 10.0, 10.0)),
        ]);
        let mut wide = frame("wide", rect(0.0, 0.0, 100.0, 100.0));
        wide.coverage = Some(vec![rect(0.0, 0.0, 50.0, 100.0)]);
        let plain = frame("plain", rect(0.0, 0.0, 100.0, 100.0));
        let frames_of = build_frames_of_node(&nodes, &[&wide, &plain], None);
        assert_eq!(frames_of["in"], HashSet::from(["wide", "plain"]));
        assert_eq!(frames_of["out"], HashSet::from(["plain"]));
    }
}
