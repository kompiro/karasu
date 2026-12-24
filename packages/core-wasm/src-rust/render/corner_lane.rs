//! The top right corner of a card, where its buttons and its chip are packed side
//! by side (`corner-lane.ts`, and `chipZoneOf` of `node-card.ts`).

use std::collections::HashSet;

use super::category_collapse::CATEGORY_STUB_TAG;
use super::contrast::contrast_ratio;
use super::geometry::{Point, Rect};
use super::icons::Icons;
use super::layout_types::{CardDetail, LayoutNode};
use super::node_style::resolve_card_style;
use super::resolved_styles::{NodeStyle, ResolvedStyles};
use super::shapes::ShapeInsets;
use super::svg_builder::{DY_CENTER, Element, px};
use super::text_measure::{CHAR_WIDTH, estimate_text_width, truncate_to_width};

const LANE_MARGIN: f64 = 8.0;
const LANE_GAP: f64 = 4.0;
const BUTTON_SIZE: f64 = 16.0;
/// Buttons and chips are equally high.
const LANE_HEIGHT: f64 = 16.0;
const GHOST_CHIP_WIDTH: f64 = 26.0;
const CHIP_PADDING_X: f64 = 5.0;
const CHIP_GLYPH_WIDTH: f64 = 11.0;
const CHIP_GLYPH_GAP: f64 = 2.0;
const CHIP_FONT_SIZE: f64 = 9.0;
const CHIP_CHAR_WIDTH: f64 = CHAR_WIDTH * 0.75;
/// The most of the card's width the chip's label may take.
const CHIP_LABEL_MAX_RATIO: f64 = 0.4;
const CHIP_LABEL_MIN_CHARS: f64 = 2.0;
const CHIP_INK_LIGHT: &str = "#FFFFFF";
const CHIP_INK_DARK: &str = "#0F172A";

/// The buttons a card has a use for.
#[derive(Clone, Copy)]
pub struct CardButtons {
    pub info: bool,
    pub deploy: bool,
}

impl CardButtons {
    pub const NONE: Self = Self {
        info: false,
        deploy: false,
    };

    /// `deployed` holds the ids whose card links to the deploy view.
    pub fn of(node: &LayoutNode, deployed: &HashSet<&str>) -> Self {
        let card: &CardDetail = &node.card;
        let is_set = |text: &Option<String>| text.as_ref().is_some_and(|text| !text.is_empty());
        Self {
            info: card.has_description
                || card.link_count > 0
                || is_set(&card.properties.team)
                || is_set(&card.properties.role),
            deploy: matches!(card.kind.as_str(), "service" | "domain" | "client")
                && deployed.contains(node.id.as_str()),
        }
    }

    fn count(self) -> usize {
        usize::from(self.info) + usize::from(self.deploy)
    }
}

/// The box the card's buttons and chip take, or `None` for a stub, which has none.
/// It counts every button, also where none is drawn: the edges that keep clear of
/// it are then the same on every host.
pub fn chip_zone_of(
    node: &LayoutNode,
    styles: &ResolvedStyles,
    icons: &Icons,
    apply_shape_insets: bool,
    deployed: &HashSet<&str>,
) -> Option<Rect> {
    if node.card.has_tag(CATEGORY_STUB_TAG) {
        return None;
    }
    let style = resolve_card_style(styles, node);
    let insets = lane_insets_of(style, icons, &node.rect, apply_shape_insets);
    let buttons = CardButtons::of(node, deployed);
    Some(CornerLane::pack(&node.rect, style, buttons, insets).zone())
}

/// Where the cards leave no room for what their shape cuts off, neither does the
/// lane, or it would cover the first line of text.
pub fn lane_insets_of(
    style: &NodeStyle,
    icons: &Icons,
    card: &Rect,
    apply_shape_insets: bool,
) -> ShapeInsets {
    let insets = apply_shape_insets
        .then(|| icons.content_inset(style.shape.name(), card.width, card.height));
    insets.flatten().unwrap_or_default()
}

struct Chip<'a> {
    area: Rect,
    /// Empty where the style has none.
    glyph: &'a str,
    /// What the card has room for; may be empty beside a glyph.
    label: String,
}

/// The lane is packed from the right: the buttons, then the chip.
pub struct CornerLane<'a> {
    right: f64,
    top: f64,
    buttons: usize,
    chip: Option<Chip<'a>>,
}

impl<'a> CornerLane<'a> {
    pub fn pack(
        card: &Rect,
        style: &'a NodeStyle,
        buttons: CardButtons,
        insets: ShapeInsets,
    ) -> Self {
        let margin = insets.right.max(LANE_MARGIN);
        let mut lane = Self {
            right: card.right() - margin,
            top: card.y + (insets.top - LANE_HEIGHT).max(LANE_MARGIN),
            buttons: buttons.count(),
            chip: None,
        };
        let glyph = style.badge_icon.as_deref().unwrap_or_default();
        let label = style.badge_label.as_deref().unwrap_or_default();
        if !glyph.is_empty() || !label.is_empty() {
            let left = card.x + margin;
            let room = lane.right - left - lane.buttons_width() - pill_width(glyph, "");
            let budget = (card.width * CHIP_LABEL_MAX_RATIO).min(room);
            let label = match fitted_label(label, budget) {
                // There would be nothing on the chip.
                fitted if fitted.is_empty() && glyph.is_empty() => label.to_string(),
                fitted => fitted,
            };
            lane.chip = Some(Chip {
                area: lane.beside_buttons(pill_width(glyph, &label)),
                glyph,
                label,
            });
        }
        lane
    }

    fn buttons_width(&self) -> f64 {
        self.buttons as f64 * (BUTTON_SIZE + LANE_GAP)
    }

    /// The box of `width` that is next to the buttons.
    fn beside_buttons(&self, width: f64) -> Rect {
        Rect {
            x: self.right - self.buttons_width() - width,
            y: self.top,
            width,
            height: LANE_HEIGHT,
        }
    }

    fn zone(&self) -> Rect {
        let chip = self.chip.as_ref().map_or(0.0, |chip| chip.area.width);
        let zone = self.beside_buttons(chip);
        Rect {
            width: self.right - zone.x,
            ..zone
        }
    }

    /// The centre of a button, counted from the right.
    pub fn button(&self, at: usize) -> Point {
        Point {
            x: self.right - BUTTON_SIZE / 2.0 - at as f64 * (BUTTON_SIZE + LANE_GAP),
            y: self.top + BUTTON_SIZE / 2.0,
        }
    }

    /// `None` for a card without annotations to show.
    pub fn render_chip(&self, color: &str) -> Option<Vec<String>> {
        self.chip.as_ref().map(|chip| render_chip(chip, color))
    }

    /// An empty chip where an annotation was removed and none is left.
    pub fn render_ghost_chip(&self, color: &str) -> Vec<String> {
        let area = self.beside_buttons(GHOST_CHIP_WIDTH);
        let middle = area.centre();
        vec![
            pill(&area)
                .attr("fill", "transparent")
                .attr("stroke", color)
                .attr("stroke-width", 1.5)
                .attr("stroke-dasharray", "3 2")
                .empty(),
            glyph_text(middle.x, middle.y, color).text("✕"),
        ]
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

/// The colour of a text on a chip of `color`: the one of two with more contrast.
/// `None` where the contrast is not known, and the chip cannot be filled.
fn chip_ink(color: &str) -> Option<&'static str> {
    let light = contrast_ratio(CHIP_INK_LIGHT, color)?;
    let dark = contrast_ratio(CHIP_INK_DARK, color)?;
    Some(if dark > light {
        CHIP_INK_DARK
    } else {
        CHIP_INK_LIGHT
    })
}

fn pill(area: &Rect) -> Element {
    Element::new("rect")
        .at("x", area.x)
        .at("y", area.y)
        .at("width", area.width)
        .at("height", area.height)
        .at("rx", area.height / 2.0)
}

fn glyph_text(x: f64, y: f64, color: &str) -> Element {
    Element::new("text")
        .at("x", x)
        .at("y", y)
        .attr("text-anchor", "middle")
        .attr("dy", DY_CENTER)
        .attr("fill", color)
        .attr("font-size", px(CHIP_FONT_SIZE))
}

fn render_chip(chip: &Chip, color: &str) -> Vec<String> {
    let ink = chip_ink(color);
    let outline = ink.is_none();
    let mut parts = vec![
        pill(&chip.area)
            .attr("fill", if outline { "none" } else { color })
            .attr("stroke", outline.then_some(color))
            .attr("stroke-width", outline.then_some(1.0))
            .empty(),
    ];
    let ink = ink.unwrap_or(color);
    let middle = chip.area.centre().y;
    let mut x = chip.area.x + CHIP_PADDING_X;
    if !chip.glyph.is_empty() {
        parts.push(glyph_text(x + CHIP_GLYPH_WIDTH / 2.0, middle, ink).text(chip.glyph));
        x += CHIP_GLYPH_WIDTH + CHIP_GLYPH_GAP;
    }
    if !chip.label.is_empty() {
        let label = Element::new("text")
            .at("x", x)
            .at("y", middle)
            .attr("dy", DY_CENTER)
            .attr("fill", ink)
            .attr("font-size", px(CHIP_FONT_SIZE))
            .attr("font-weight", "bold")
            .attr("font-family", "sans-serif");
        parts.push(label.text(&chip.label));
    }
    parts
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
        let lane = CornerLane::pack(&card, &style, CardButtons::NONE, ShapeInsets::default());
        lane.zone().width
    }

    #[test]
    fn a_label_without_room_goes_only_beside_a_glyph() {
        let full = estimate_text_width("deprecated", CHIP_CHAR_WIDTH);
        assert_eq!(width(None, Some("deprecated"), 50.0), 10.0 + full);
        assert_eq!(width(Some("!"), Some("deprecated"), 50.0), 21.0);
        assert_eq!(width(Some("!"), Some("deprecated"), 400.0), 23.0 + full);
        assert_eq!(width(None, None, 400.0), 0.0);
    }

    #[test]
    fn the_text_on_a_chip_has_the_better_contrast() {
        assert_eq!(chip_ink("#F59E0B"), Some(CHIP_INK_DARK));
        assert_eq!(chip_ink("#7F1D1D"), Some(CHIP_INK_LIGHT));
        assert_eq!(chip_ink("yellow"), None);
    }
}
