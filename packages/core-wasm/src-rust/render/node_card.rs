//! A card with all that is on it (`node-card.ts`).

use super::category_collapse::CATEGORY_STUB_TAG;
use super::container_frame::render_degraded_tabs;
use super::corner_lane::{CardButtons, CornerLane, lane_insets_of};
use super::facet_overlay::{FACET_DIM_OPACITY, Facets};
use super::geometry::Point;
use super::layout_constants::DisplayMode;
use super::layout_options::{ListChange, NodeDiffMeta};
use super::layout_types::LayoutNode;
use super::node_text::CardText;
use super::resolved_styles::{NodeStyle, Shape};
use super::svg_builder::{DY_CENTER, Element, px};
use super::svg_renderer::Drawing;
use crate::parser::node_path::node_path_ref_id;
use crate::render::layout_multi_system::UNASSIGNED;

const BUTTON_RADIUS: f64 = 8.0;

/// A card and what the canvas says about it.
pub struct Card<'a> {
    pub node: &'a LayoutNode,
    pub style: &'a NodeStyle,
    pub facets: Facets<'a>,
    pub diff_state: Option<&'a str>,
    pub diff_meta: Option<&'a NodeDiffMeta>,
}

impl LayoutNode {
    pub fn is_category_stub(&self) -> bool {
        self.card.has_tag(CATEGORY_STUB_TAG)
    }

    /// The key of the link to the level the card opens. A path is written without
    /// the segment of the system that holds what is in none: a card at the root has
    /// no such segment.
    fn link_key(&self) -> String {
        match self.card.path.as_deref() {
            Some([first, path @ ..]) if first == UNASSIGNED => node_path_ref_id(path),
            Some(path) => node_path_ref_id(path),
            None => self.id.clone(),
        }
    }
}

pub fn render_node(card: &Card, drawing: &Drawing) -> String {
    let &Card { node, style, .. } = card;
    let options = drawing.options;
    let insets = lane_insets_of(
        style,
        options.icons,
        &node.rect,
        drawing.applies_shape_insets,
    );
    let icon_mode = options.display_mode == DisplayMode::Icon;
    let text = CardText {
        node,
        style,
        insets,
        icon_mode,
    };
    let icons = options.icons;
    let icon = icons.get(style.shape.name());
    let mut parts = Vec::new();
    let mut body = node.rect;
    let mut pictogram = None;
    if let (Shape::Icon { .. }, Some(icon)) = (&style.shape, icon) {
        // An icon paints no background of its own.
        parts.extend(icons.render_shape("box", node.rect, style));
        if !icon_mode {
            body = icon.fitted(&node.rect);
            // The design of a whole card has places for the text, which this card is
            // not measured for: only its pictogram is drawn.
            let is_card = icon.label.is_some();
            pictogram = is_card.then(|| icon.draw_pictogram(&node.rect, &style.color));
        }
    }
    match pictogram.flatten() {
        Some(pictogram) => parts.push(pictogram),
        None => parts.extend(icons.render_shape(style.shape.name(), body, style)),
    }
    let slotted = icon
        .filter(|_| icon_mode)
        .and_then(|icon| text.render_slotted(icon, &body));
    parts.extend(slotted.unwrap_or_else(|| text.render_default()));

    let mut buttons = CardButtons::of(node, &options.deployed);
    if !options.render.node_controls {
        buttons = CardButtons::NONE;
    }
    let lane = CornerLane::pack(&node.rect, style, buttons, insets);
    let annotations = card.diff_meta.and_then(NodeDiffMeta::annotations);
    parts.extend(render_badge(card, drawing, &lane, annotations));
    parts.extend(render_sub_label(node, style));
    if buttons.info {
        let look = ButtonLook {
            attribute: "data-info-button",
            glyph: "i",
            font_size: 10.0,
            emphasis: ("font-style", "italic"),
            color: drawing.palette.text_muted,
        };
        parts.push(render_icon_button(&look, &node.id, lane.button(0)));
    }
    if buttons.deploy {
        let look = ButtonLook {
            attribute: "data-deploy-button",
            glyph: "D",
            font_size: 9.0,
            emphasis: ("font-weight", "bold"),
            color: drawing.palette.accent,
        };
        let place = lane.button(usize::from(buttons.info));
        parts.push(render_icon_button(&look, &node.id, place));
    }
    parts.extend(render_degraded_tabs(node, style, drawing));
    parts.extend(card.facets.render_rings(&node.rect));

    let joined = |names: &Vec<String>| (!names.is_empty()).then(|| names.join(","));
    let opacity = match card.facets.is_dimmed() {
        true => Some(FACET_DIM_OPACITY),
        false => Some(style.opacity).filter(|&opacity| opacity < 1.0),
    };
    let detail = &node.card;
    let flag = |is_set| if is_set { "true" } else { "false" };
    let group = Element::new("g")
        .attr("data-node-id", &node.id)
        .attr(
            "data-node-path",
            detail.path.as_deref().map(node_path_ref_id),
        )
        .attr("data-node-kind", &detail.kind)
        .attr("data-has-children", flag(detail.has_children))
        .attr("data-has-description", flag(detail.has_description))
        .attr(
            "data-link-count",
            Some(detail.link_count).filter(|&count| count > 0),
        )
        .attr("data-diff-state", card.diff_state)
        .attr(
            "data-annotation-added",
            annotations.and_then(|change| joined(&change.added)),
        )
        .attr(
            "data-annotation-removed",
            annotations.and_then(|change| joined(&change.removed)),
        )
        .attr("data-facet-member", card.facets.members())
        .attr("style", detail.has_children.then_some("cursor: pointer"))
        .attr("opacity", opacity)
        .around(&parts);

    let links = options.render.child_level_links.as_ref();
    let level = links.and_then(|links| links.get(&node.link_key()));
    match level.filter(|level| !level.is_empty()) {
        Some(level) => Element::new("a")
            .attr("href", format!("#{level}"))
            .holding(&group),
        None => group,
    }
}

/// The chip of the annotations, and whether it changed. Where the last annotation
/// was removed, an empty chip says so.
fn render_badge(
    card: &Card,
    drawing: &Drawing,
    lane: &CornerLane,
    annotations: Option<&ListChange>,
) -> Option<String> {
    let has_added = annotations.is_some_and(|change| !change.added.is_empty());
    let has_removed = annotations.is_some_and(|change| !change.removed.is_empty());
    let badge = |state: Option<&str>, parts: Vec<String>| {
        Element::new("g")
            .attr("data-node-badge", &card.node.id)
            .attr("data-diff-state", state)
            .around(&parts)
    };
    let color = card.style.badge_color.as_deref();
    match lane.render_chip(color.unwrap_or(drawing.palette.badge_fallback)) {
        Some(chip) => {
            let state = match (has_added, has_removed) {
                (true, _) => Some("added"),
                (false, true) => Some("changed"),
                (false, false) => None,
            };
            Some(badge(state, chip))
        }
        None => has_removed.then(|| {
            let ghost = lane.render_ghost_chip(drawing.palette.text_subtle);
            badge(Some("removed"), ghost)
        }),
    }
}

/// The text below a ghost card that names what its node is in.
fn render_sub_label(node: &LayoutNode, style: &NodeStyle) -> Option<String> {
    let sub_label = node.card.sub_label.as_ref();
    let sub_label = sub_label.filter(|label| !label.is_empty())?;
    let font_size = (style.font_size * 0.75).round();
    let text = Element::new("text")
        .at("x", node.rect.centre().x)
        .at("y", node.rect.bottom() + font_size + 4.0)
        .attr("text-anchor", "middle")
        .attr("dy", DY_CENTER)
        .attr("fill", &style.color)
        .attr("font-size", px(font_size))
        .attr("font-family", &style.font_family);
    Some(text.text(&format!("({sub_label})")))
}

struct ButtonLook {
    attribute: &'static str,
    glyph: &'static str,
    font_size: f64,
    emphasis: (&'static str, &'static str),
    color: &'static str,
}

fn render_icon_button(look: &ButtonLook, node_id: &str, at: Point) -> String {
    let circle = Element::new("circle")
        .at("cx", at.x)
        .at("cy", at.y)
        .at("r", BUTTON_RADIUS)
        .attr("fill", "transparent")
        .attr("stroke", look.color)
        .attr("stroke-width", 1.0);
    let glyph = Element::new("text")
        .at("x", at.x)
        .at("y", at.y)
        .attr("text-anchor", "middle")
        .attr("dy", DY_CENTER)
        .attr("fill", look.color)
        .attr("font-size", px(look.font_size))
        .attr("font-family", "sans-serif")
        .attr(look.emphasis.0, look.emphasis.1);
    Element::new("g")
        .attr(look.attribute, node_id)
        .attr("class", "krs-node-controls")
        .attr("style", "cursor: pointer")
        .attr("pointer-events", "all")
        .around(&[circle.empty(), glyph.text(look.glyph)])
}
