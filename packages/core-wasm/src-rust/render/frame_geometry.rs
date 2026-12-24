//! What a frame covers, and which frames enclose a card (`frame-geometry.ts`).

use std::collections::{HashMap, HashSet};

use super::geometry::Rect;
use super::layout_types::{ContainerRect, ExpandedFrames, Nodes};

/// The boxes a frame covers: a widened one is not its bounding box.
pub fn frame_pieces(frame: &ContainerRect) -> &[Rect] {
    match &frame.coverage {
        Some(pieces) => pieces,
        None => std::slice::from_ref(&frame.rect),
    }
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
    use super::super::layout_types::samples::{frame, nodes, rect};
    use super::*;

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
