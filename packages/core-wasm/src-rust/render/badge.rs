//! The badge of an annotation on an organization card (`badge.ts`). The cards of the
//! other views have the pill of `corner_lane.rs`.

use super::org_card::is_set;
use super::palette::Palette;
use super::resolved_styles::NodeStyle;
use super::svg_builder::{DY_CENTER, Element, escape_xml, px};

/// How far the middle of the badge is from the top and the right of its card.
const INSET: f64 = 12.0;
const RADIUS: f64 = 10.0;

/// The badge in the corner of the card of `id`, where the style has one. It has no
/// room for the label: that would be drawn over the next card.
pub fn render_badge(
    style: &NodeStyle,
    id: &str,
    card_width: f64,
    palette: &Palette,
) -> Option<String> {
    let icon = is_set(&style.badge_icon);
    if icon.is_none() && is_set(&style.badge_label).is_none() {
        return None;
    }
    let x = card_width - INSET;
    let color = style.badge_color.as_deref();
    let circle = Element::new("circle")
        .at("cx", x)
        .at("cy", INSET)
        .at("r", RADIUS)
        .attr("fill", color.unwrap_or(palette.badge_fallback));
    let mut parts = vec![circle.empty()];
    parts.extend(icon.map(|icon| {
        Element::new("text")
            .at("x", x)
            .at("y", INSET)
            .attr("text-anchor", "middle")
            .attr("dy", DY_CENTER)
            .attr("fill", "white")
            .attr("font-size", px(10.0))
            .text(icon)
    }));
    let group = Element::new("g").attr("data-node-badge", escape_xml(id));
    Some(group.around(&parts))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::render::palette::Theme;

    #[test]
    fn a_label_alone_gives_a_badge_without_a_text() {
        let palette = Theme::Dark.palette();
        let mut style = NodeStyle {
            badge_label: Some("old".into()),
            ..NodeStyle::default()
        };
        let badge = render_badge(&style, "a", 220.0, palette).unwrap();
        assert!(badge.contains(r##"cx="208" cy="12" r="10" fill="#EF4444""##));
        assert!(!badge.contains("<text"));
        style.badge_label = Some(String::new());
        assert!(render_badge(&style, "a", 220.0, palette).is_none());
    }
}
