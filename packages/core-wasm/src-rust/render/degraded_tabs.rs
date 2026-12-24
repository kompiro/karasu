//! The tabs on the bottom border of a card that name the boundaries whose frame
//! does not reach it (`degraded-tabs.ts`).

use super::geometry::Rect;
use super::layout_types::{DegradedBoundary, LayoutNode};
use super::text_measure::{estimate_text_width, truncate_to_width};

const TAB_CHAR_WIDTH: f64 = 6.0;
const TAB_PAD: f64 = 8.0;
const DEGRADED_TAB_HEIGHT: f64 = 18.0;
const RIGHT_MARGIN: f64 = 12.0;
const LEFT_MARGIN: f64 = 4.0;
const GAP: f64 = 4.0;
/// Below this there is room for a glyph and an ellipsis only.
const MIN_ROOM: f64 = TAB_PAD * 2.0 + TAB_CHAR_WIDTH * 3.0;

pub struct DegradedTab<'a> {
    pub boundary: &'a DegradedBoundary,
    pub area: Rect,
    /// As much of the text as there is room for.
    pub text: String,
}

/// The tabs from right to left, as many as there is room for.
pub fn layout_degraded_tabs(node: &LayoutNode) -> Vec<DegradedTab<'_>> {
    let mut tabs = Vec::new();
    let mut right = node.rect.right() - RIGHT_MARGIN;
    for boundary in &node.degraded_boundaries {
        let room = right - (node.rect.x + LEFT_MARGIN);
        if room < MIN_ROOM {
            break;
        }
        let text = format!("◇ {}", boundary.label);
        let text = truncate_to_width(&text, room - TAB_PAD * 2.0, TAB_CHAR_WIDTH);
        let width = estimate_text_width(&text, TAB_CHAR_WIDTH) + TAB_PAD * 2.0;
        tabs.push(DegradedTab {
            boundary,
            area: Rect {
                x: right - width,
                y: node.rect.bottom() - DEGRADED_TAB_HEIGHT / 2.0,
                width,
                height: DEGRADED_TAB_HEIGHT,
            },
            text,
        });
        right -= width + GAP;
    }
    tabs
}

/// The box around the tabs, or `None` where there are none.
pub fn degraded_tabs_zone(node: &LayoutNode) -> Option<Rect> {
    let tabs = layout_degraded_tabs(node);
    let (first, last) = (tabs.first()?, tabs.last()?);
    Some(Rect {
        width: first.area.right() - last.area.x,
        ..last.area
    })
}
