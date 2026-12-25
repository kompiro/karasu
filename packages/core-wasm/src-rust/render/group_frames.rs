//! The titled frames around the cards of each group (`group-frames.ts`).

use serde::Serialize;

use super::geometry::{Bounds, Rect};
use super::layout_constants::CONTAINER_LABEL_HEIGHT;
use super::layout_options::Membership;
use super::layout_types::{
    ContainerRect, DegradedBoundary, FrameDetail, GroupAxis, LayoutNode, Nodes,
};
use crate::group_key::display_group_id;

const PAD_X: f64 = 16.0;
const PAD_TOP: f64 = CONTAINER_LABEL_HEIGHT;
const PAD_BOTTOM: f64 = 16.0;
/// The room between two bands, for the end of one frame and the title of the next.
pub const GROUP_FRAME_TITLE_GAP: f64 = PAD_TOP + PAD_BOTTOM;

/// A card in a boundary whose frame does not reach it.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DegradedMembership {
    pub node_id: String,
    pub boundary_id: String,
}

/// The groups of a canvas, as their frames show them.
pub struct GroupFrames<'s> {
    /// From top to bottom.
    pub order: &'s [String],
    /// The group each card is placed in.
    pub group_of: &'s dyn Fn(&str) -> Option<&'s str>,
    /// The label the author gave a group.
    pub label_of: &'s dyn Fn(&str) -> Option<&'s str>,
    /// `None` where the frames are those of containers expanded in place.
    pub axis: Option<GroupAxis>,
    /// All the boundaries of each card: a frame reaches for the cards placed in
    /// another band. `None` where a card is in one group only.
    pub reach: Option<&'s Membership>,
    /// The boundaries in the order their colours are given in.
    pub hue_order: &'s [String],
}

impl GroupFrames<'_> {
    /// The frames, and the cards they do not reach.
    pub fn build(&self, nodes: &Nodes) -> (Vec<ContainerRect>, Vec<DegradedMembership>) {
        let mut frames = Vec::new();
        let mut degraded = Vec::new();
        for group in self.order {
            let is_placed = |node: &&LayoutNode| (self.group_of)(&node.id) == Some(group);
            let members: Vec<Rect> = nodes.values().filter(is_placed).map(|n| n.rect).collect();
            if members.is_empty() {
                continue;
            }
            let around = Rect::from(Bounds::around_rects(members));
            let body = Rect {
                x: around.x - PAD_X,
                y: around.y - PAD_TOP,
                width: around.width + PAD_X * 2.0,
                height: around.height + PAD_TOP + PAD_BOTTOM,
            };
            let mut coverage = vec![body];
            if let Some(membership) = self.reach {
                let is_member =
                    |id: &str| membership.get(id).is_some_and(|own| own.contains(group));
                let far = |node: &&LayoutNode| !is_placed(node) && is_member(&node.id);
                for card in nodes.values().filter(far) {
                    match reach_strip(&body, card, nodes, &is_member) {
                        Some(strip) => coverage.push(strip),
                        None => degraded.push(DegradedMembership {
                            node_id: card.id.clone(),
                            boundary_id: group.clone(),
                        }),
                    }
                }
            }
            frames.push(ContainerRect {
                id: format!("__group_{group}__"),
                rect: body,
                coverage: (coverage.len() > 1).then_some(coverage),
                group: true,
                detail: FrameDetail {
                    label: self.title_of(group),
                    hue_index: self.reach.map(|_| self.hue_index_of(group)),
                    group_id: Some(group.clone()),
                    group_axis: self.axis,
                    expanded_node: self.axis.is_none().then(|| group.clone()),
                    ..FrameDetail::default()
                },
            });
        }
        (frames, degraded)
    }

    /// Writes on each card the boundaries whose frame does not reach it.
    pub fn mark_degraded(&self, degraded: &[DegradedMembership], nodes: &mut Nodes) {
        for membership in degraded {
            if let Some(node) = nodes.get_mut(&membership.node_id) {
                node.degraded_boundaries.push(DegradedBoundary {
                    id: membership.boundary_id.clone(),
                    label: self.title_of(&membership.boundary_id),
                    hue_index: self.hue_index_of(&membership.boundary_id),
                });
            }
        }
    }

    fn title_of(&self, group: &str) -> String {
        let label = (self.label_of)(group);
        label.map_or_else(|| display_group_id(group), String::from)
    }

    fn hue_index_of(&self, group: &str) -> usize {
        self.hue_order
            .iter()
            .position(|own| own == group)
            .unwrap_or(0)
    }
}

/// The arm of the frame `body` around `card`, which is in a band above or below.
/// `None` where it would be too thin to see, or cover a card of others.
fn reach_strip(
    body: &Rect,
    card: &LayoutNode,
    nodes: &Nodes,
    is_member: &dyn Fn(&str) -> bool,
) -> Option<Rect> {
    let is_above = card.rect.bottom() <= body.y;
    let is_below = card.rect.y >= body.bottom();
    let (top, bottom) = match (is_above, is_below) {
        (true, false) => (card.rect.y - PAD_BOTTOM, body.y),
        (false, true) => (body.bottom(), card.rect.bottom() + PAD_BOTTOM),
        _ => return None,
    };
    let strip = Rect {
        x: card.rect.x - PAD_X,
        y: top,
        width: card.rect.width + PAD_X * 2.0,
        height: bottom - top,
    };
    let joint = strip.right().min(body.right()) - strip.x.max(body.x);
    let is_drawn = strip.height > 0.0 && joint >= PAD_X;
    let is_foreign = |node: &LayoutNode| node.id != card.id && !is_member(&node.id);
    let is_free = nodes
        .values()
        .all(|other| !is_foreign(other) || !overlap(&strip, &other.rect));
    (is_drawn && is_free).then_some(strip)
}

fn overlap(a: &Rect, b: &Rect) -> bool {
    a.x < b.right() && b.x < a.right() && a.y < b.bottom() && b.y < a.bottom()
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::{nodes, rect};
    use super::*;

    #[test]
    fn a_frame_reaches_a_shared_card_unless_another_is_in_the_way() {
        let shared = ("shared", rect(0.0, 200.0, 100.0, 40.0));
        let mut cards = vec![("a", rect(0.0, 0.0, 100.0, 40.0)), shared];
        let order = ["x", "y"].map(String::from);
        let membership: Membership = [("a", vec!["x"]), ("shared", vec!["y", "x"])]
            .map(|(id, groups)| (id.into(), groups.into_iter().map(String::from).collect()))
            .into_iter()
            .collect();
        let frames = GroupFrames {
            order: &order,
            group_of: &|id| Some(if id == "a" { "x" } else { "y" }),
            label_of: &|_| None,
            axis: Some(GroupAxis::Boundary),
            reach: Some(&membership),
            hue_order: &order,
        };
        let (built, degraded) = frames.build(&nodes(&cards));
        let arm = rect(-16.0, 56.0, 132.0, 200.0);
        assert_eq!(built[0].coverage.as_ref().unwrap()[1], arm);
        assert!(degraded.is_empty());

        cards.push(("other", rect(0.0, 100.0, 100.0, 40.0)));
        let (built, degraded) = frames.build(&nodes(&cards));
        assert!(built[0].coverage.is_none());
        assert_eq!(degraded[0].node_id, "shared");
    }
}
