//! The tabs on the bottom border of a card that name the boundaries whose frame
//! does not reach it (`degraded-tabs.ts`).

use super::geometry::Rect;
use super::layout_types::LayoutNode;
use super::text_measure::{estimate_text_width, truncate_to_width};

const TAB_CHAR_WIDTH: f64 = 6.0;
const TAB_PAD: f64 = 8.0;
const DEGRADED_TAB_HEIGHT: f64 = 18.0;
const RIGHT_MARGIN: f64 = 12.0;
const LEFT_MARGIN: f64 = 4.0;
const GAP: f64 = 4.0;
/// Below this there is room for a glyph and an ellipsis only.
const MIN_ROOM: f64 = TAB_PAD * 2.0 + TAB_CHAR_WIDTH * 3.0;

/// The box around the tabs, or `None` where there are none.
pub fn degraded_tabs_zone(node: &LayoutNode) -> Option<Rect> {
    let start = node.rect.right() - RIGHT_MARGIN;
    let mut left = None;
    let mut next_right = start;
    for tab in &node.degraded_boundaries {
        let room = next_right - (node.rect.x + LEFT_MARGIN);
        if room < MIN_ROOM {
            break;
        }
        let text = format!("◇ {}", tab.label);
        let text = truncate_to_width(&text, room - TAB_PAD * 2.0, TAB_CHAR_WIDTH);
        let x = next_right - estimate_text_width(&text, TAB_CHAR_WIDTH) - TAB_PAD * 2.0;
        left = Some(x);
        next_right = x - GAP;
    }
    left.map(|x| Rect {
        x,
        y: node.rect.bottom() - DEGRADED_TAB_HEIGHT / 2.0,
        width: start - x,
        height: DEGRADED_TAB_HEIGHT,
    })
}
