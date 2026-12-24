//! What the top right corner of a card is kept for: its buttons and its chip
//! (`corner-lane.ts`, and `chipZoneOf` of `node-card.ts`).

use std::collections::HashSet;

use super::category_collapse::CATEGORY_STUB_TAG;
use super::geometry::Rect;
use super::layout_types::LayoutNode;
use super::node_style::resolve_node_style;
use super::resolved_styles::{NodeStyle, ResolvedStyles};
use super::shapes::{ShapeInsets, shape_content_inset};
use super::text_measure::{CHAR_WIDTH, estimate_text_width, truncate_to_width};

const LANE_MARGIN: f64 = 8.0;
const LANE_GAP: f64 = 4.0;
const BUTTON_SIZE: f64 = 16.0;
const LANE_HEIGHT: f64 = 16.0;
const CHIP_PADDING_X: f64 = 5.0;
const CHIP_GLYPH_WIDTH: f64 = 11.0;
const CHIP_GLYPH_GAP: f64 = 2.0;
const CHIP_CHAR_WIDTH: f64 = CHAR_WIDTH * 0.75;
/// The most of the card's width the chip's label may take.
const CHIP_LABEL_MAX_RATIO: f64 = 0.4;
const CHIP_LABEL_MIN_CHARS: f64 = 2.0;

/// The box the card's buttons and chip take, or `None` for a stub, which has
/// none. `deployed` holds the ids whose card links to the deploy view.
pub fn chip_zone_of(
    node: &LayoutNode,
    styles: &ResolvedStyles,
    apply_shape_insets: bool,
    deployed: &HashSet<&str>,
) -> Option<Rect> {
    let card = &node.card;
    if card.has_tag(CATEGORY_STUB_TAG) {
        return None;
    }
    let style = resolve_node_style(styles, &node.id, &card.annotations, node.style_path());
    let is_set = |text: &Option<String>| text.as_ref().is_some_and(|text| !text.is_empty());
    let has_info = card.has_description
        || card.link_count > 0
        || is_set(&card.properties.team)
        || is_set(&card.properties.role);
    let has_deploy = matches!(card.kind.as_str(), "service" | "domain" | "client")
        && deployed.contains(node.id.as_str());
    let buttons = u8::from(has_info) + u8::from(has_deploy);
    let insets = match apply_shape_insets {
        true => shape_content_inset(style.shape.name(), node.rect.width, node.rect.height),
        false => None,
    };
    Some(corner_lane_zone(
        &node.rect,
        style,
        buttons,
        insets.unwrap_or_default(),
    ))
}

/// The lane is packed from the right: the buttons, then the chip.
fn corner_lane_zone(card: &Rect, style: &NodeStyle, buttons: u8, insets: ShapeInsets) -> Rect {
    let margin = insets.right.max(LANE_MARGIN);
    let right = card.right() - margin;
    let buttons_width = f64::from(buttons) * (BUTTON_SIZE + LANE_GAP);
    let glyph = style.badge_icon.as_deref().unwrap_or_default();
    let label = style.badge_label.as_deref().unwrap_or_default();
    let mut width = buttons_width;
    if !glyph.is_empty() || !label.is_empty() {
        let budget = (card.width * CHIP_LABEL_MAX_RATIO)
            .min(right - card.x - margin - buttons_width - pill_width(glyph, ""));
        let label = match fitted_label(label, budget) {
            // There would be nothing on the chip.
            fitted if fitted.is_empty() && glyph.is_empty() => label.to_string(),
            fitted => fitted,
        };
        width += pill_width(glyph, &label);
    }
    Rect {
        x: right - width,
        y: card.y + (insets.top - LANE_HEIGHT).max(LANE_MARGIN),
        width,
        height: LANE_HEIGHT,
    }
}

/// The label cut to `budget`, or nothing where too little of it would be left.
fn fitted_label(label: &str, budget: f64) -> String {
    if estimate_text_width(label, CHIP_CHAR_WIDTH) <= budget {
        label.to_string()
    } else if budget >= (CHIP_LABEL_MIN_CHARS + 1.0) * CHIP_CHAR_WIDTH {
        truncate_to_width(label, budget, CHIP_CHAR_WIDTH)
    } else {
        String::new()
    }
}

fn pill_width(glyph: &str, label: &str) -> f64 {
    let glyph_part = if glyph.is_empty() {
        0.0
    } else {
        CHIP_GLYPH_WIDTH
    };
    let has_both = !glyph.is_empty() && !label.is_empty();
    let gap = if has_both { CHIP_GLYPH_GAP } else { 0.0 };
    CHIP_PADDING_X * 2.0 + glyph_part + gap + estimate_text_width(label, CHIP_CHAR_WIDTH)
}

#[cfg(test)]
mod tests {
    use super::super::layout_types::samples::rect;
    use super::*;

    fn width(glyph: Option<&str>, label: Option<&str>, card_width: f64) -> f64 {
        let style = NodeStyle {
            badge_icon: glyph.map(String::from),
            badge_label: label.map(String::from),
            ..NodeStyle::default()
        };
        let card = rect(0.0, 0.0, card_width, 60.0);
        corner_lane_zone(&card, &style, 0, ShapeInsets::default()).width
    }

    #[test]
    fn a_label_without_room_goes_only_beside_a_glyph() {
        let full = estimate_text_width("deprecated", CHIP_CHAR_WIDTH);
        assert_eq!(width(None, Some("deprecated"), 50.0), 10.0 + full);
        assert_eq!(width(Some("!"), Some("deprecated"), 50.0), 21.0);
        assert_eq!(width(Some("!"), Some("deprecated"), 400.0), 23.0 + full);
        assert_eq!(width(None, None, 400.0), 0.0);
    }
}
