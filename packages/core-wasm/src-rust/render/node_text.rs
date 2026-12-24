//! The text on a card (`node-text.ts`).

use serde_json::Value;

use super::geometry::{Point, Rect};
use super::icons::IconDef;
use super::layout_types::{CardProperties, LayoutNode};
use super::meta_glyphs::MetaGlyph;
use super::resolved_styles::NodeStyle;
use super::shapes::ShapeInsets;
use super::svg_builder::{DY_CENTER, DY_HANGING, Element, px};
use super::text_measure::{
    CHAR_WIDTH, CharWidth, DESC_MAX_LINES, DESCRIPTION_FONT_RATIO, META_FONT_RATIO, META_GLYPH_GAP,
    NODE_PADDING_X, NODE_PADDING_Y, estimate_text_width, team_chip_text, truncate_to_width,
    wrap_to_width,
};
use crate::parser::node_path::node_path_ref_id;

const SECONDARY_TEXT_OPACITY: f64 = 0.9;
const META_TEXT_OPACITY: f64 = 0.85;
const ROLE_FONT_RATIO: f64 = 0.75;
const LINE_GAP: f64 = 4.0;

const ICON_LABEL_FONT_SIZE: f64 = 13.0;
const ICON_DESC_FONT_SIZE: f64 = 11.0;
pub const ICON_LABEL_CHAR_WIDTH: CharWidth = CharWidth::new(9.4, 11.25);
pub const ICON_DESC_CHAR_WIDTH: CharWidth = CharWidth::new(8.1, 9.75);
/// The room for a text beside and below the pictogram of an icon.
const ICON_LABEL_MAX_WIDTH: f64 = 122.0;
pub const ICON_DESC_MAX_WIDTH: f64 = 144.0;
const ICON_DESC_MAX_LINES: usize = 3;
const ICON_DESC_LINE_HEIGHT: &str = "14";
/// What a text keeps clear on each side of an icon card without a pictogram.
const ICON_CARD_TEXT_INSET: f64 = 8.0;

/// A card and what its text is drawn with.
#[derive(Clone, Copy)]
pub struct CardText<'a> {
    pub node: &'a LayoutNode,
    pub style: &'a NodeStyle,
    /// The insets the card was measured with.
    pub insets: ShapeInsets,
    /// Whether every card has the size of an icon card, so that the text is cut to
    /// the card.
    pub icon_mode: bool,
}

/// An empty text is as good as none.
fn set(text: &Option<String>) -> Option<&str> {
    text.as_deref().filter(|text| !text.is_empty())
}

impl<'a> CardText<'a> {
    fn description(&self) -> Option<&'a str> {
        let card = &self.node.card;
        let summary = card.description_summary.as_ref();
        let shown = summary.or(card.properties.description.as_ref());
        shown.map(String::as_str).filter(|text| !text.is_empty())
    }

    fn team(&self) -> Option<&'a str> {
        set(&self.node.card.properties.team)
    }

    fn text(&self, at: Point, anchor: &str, font_size: f64) -> Element {
        Element::new("text")
            .at("x", at.x)
            .at("y", at.y)
            .attr("text-anchor", anchor)
            .attr("dy", DY_CENTER)
            .attr("fill", &self.style.color)
            .attr("font-size", px(font_size))
    }

    /// The text in the places an icon has for it; `None` for an icon without. `body`
    /// is where the icon is drawn.
    pub fn render_slotted(&self, icon: &IconDef, body: &Rect) -> Option<Vec<String>> {
        let slot = icon.label.as_ref()?;
        let label = truncate_to_width(
            &self.node.card.label,
            ICON_LABEL_MAX_WIDTH,
            ICON_LABEL_CHAR_WIDTH,
        );
        let at = icon.place(slot, body);
        let mut parts = vec![
            self.text(at, slot.anchor(), ICON_LABEL_FONT_SIZE)
                .attr("font-weight", &self.style.font_weight)
                .attr("font-family", &self.style.font_family)
                .text(&label),
        ];
        if let (Some(description), Some(slot)) = (self.description(), &icon.description) {
            let at = icon.place(slot, body);
            let lines = wrap_to_width(
                description,
                ICON_DESC_MAX_WIDTH,
                ICON_DESC_CHAR_WIDTH,
                ICON_DESC_MAX_LINES,
            );
            let lines = lines.iter().enumerate().map(|(line, text)| {
                let dy = if line == 0 {
                    "0"
                } else {
                    ICON_DESC_LINE_HEIGHT
                };
                Element::new("tspan")
                    .at("x", at.x)
                    .attr("dy", dy)
                    .text(text)
            });
            let text = Element::new("text")
                .at("x", at.x)
                .at("y", at.y)
                .attr("text-anchor", slot.anchor())
                .attr("dy", DY_HANGING)
                .attr("fill", &self.style.color)
                .attr("font-size", px(ICON_DESC_FONT_SIZE))
                .attr("font-family", &self.style.font_family)
                .attr("opacity", 0.7);
            parts.push(text.around(&lines.collect::<Vec<_>>()));
        }
        Some(parts)
    }

    /// The label and what else the card says, centred line below line.
    pub fn render_default(&self) -> Vec<String> {
        let (card, style) = (&self.node.card, self.style);
        let rect = &self.node.rect;
        let left = NODE_PADDING_X.max(self.insets.left);
        let right = NODE_PADDING_X.max(self.insets.right);
        let top = NODE_PADDING_Y.max(self.insets.top);
        let bottom = NODE_PADDING_Y.max(self.insets.bottom);
        let content_width = rect.width - left - right;
        let icon_width = rect.width - ICON_CARD_TEXT_INSET * 2.0;
        let font_size = style.font_size;
        let description_size = (font_size * DESCRIPTION_FONT_RATIO).round();

        let label = if self.icon_mode {
            let width = ICON_LABEL_CHAR_WIDTH.scaled(font_size / ICON_LABEL_FONT_SIZE);
            truncate_to_width(&card.label, icon_width, width)
        } else {
            card.label.clone()
        };
        // Wrapped as the card was measured, or the lines would not fit.
        let description = self.description().map(|text| {
            if self.icon_mode {
                let width = ICON_DESC_CHAR_WIDTH.scaled(description_size / ICON_DESC_FONT_SIZE);
                wrap_to_width(text, icon_width, width, DESC_MAX_LINES)
            } else {
                let width = CHAR_WIDTH * DESCRIPTION_FONT_RATIO;
                wrap_to_width(text, content_width, width, DESC_MAX_LINES)
            }
        });
        let description = description.unwrap_or_default();
        let role = set(&card.properties.role);
        let has_meta_row = card.link_count > 0 || self.team().is_some();

        // As in TypeScript, the rows of a client's resources and capabilities are
        // not counted, and such a card's text is not in the middle.
        let more_lines =
            description.len() + usize::from(role.is_some()) + usize::from(has_meta_row);
        let line_height = font_size + LINE_GAP;
        let mut at = Point {
            x: rect.x + left + content_width / 2.0,
            y: rect.y + top + (rect.height - top - bottom) / 2.0
                - more_lines as f64 * line_height / 2.0,
        };
        let mut parts = vec![
            self.text(at, "middle", font_size)
                .attr("font-weight", &style.font_weight)
                .attr("font-family", &style.font_family)
                .text(&label),
        ];
        at.y += line_height;
        for line in &description {
            let text = self
                .text(at, "middle", description_size)
                .attr("font-family", &style.font_family)
                .attr("opacity", SECONDARY_TEXT_OPACITY);
            parts.push(text.text(line));
            at.y += line_height;
        }
        if let Some(role) = role {
            let text = self
                .text(at, "middle", (font_size * ROLE_FONT_RATIO).round())
                .attr("font-family", &style.font_family)
                .attr("font-style", "italic")
                .attr("opacity", 0.8);
            parts.push(text.text(role));
            at.y += line_height;
        }
        let CardProperties {
            resources,
            capabilities,
            ..
        } = &card.properties;
        if !resources.is_empty() {
            let count = Element::new("g").attr("data-client-resource-count", resources.len());
            let names = resources.iter().map(resource_name).collect::<Vec<_>>();
            parts.push(self.count_chip(count, MetaGlyph::Package, &names, at));
            at.y += line_height;
        }
        if !capabilities.is_empty() {
            let count = Element::new("g").attr("data-client-capability-count", capabilities.len());
            let names = capabilities
                .iter()
                .map(|own| field(own, "name").to_string());
            parts.push(self.count_chip(
                count,
                MetaGlyph::Capability,
                &names.collect::<Vec<_>>(),
                at,
            ));
            at.y += line_height;
        }
        let ends = [rect.x + left, rect.right() - right];
        parts.extend(self.meta_row(at, ends));
        parts
    }

    /// How many `names` there are, with the names as the tooltip.
    fn count_chip(&self, group: Element, glyph: MetaGlyph, names: &[String], at: Point) -> String {
        let title = Element::new("title").text(&names.join(", "));
        let count = format!("×{}", names.len());
        let [glyph, text] = self.meta_chip(glyph, &count, at, ChipAnchor::Middle);
        group
            .attr("opacity", META_TEXT_OPACITY)
            .around(&[title, glyph, text])
    }

    /// The number of links and the owning team: in the middle, or at the two `ends`
    /// where the card has both.
    fn meta_row(&self, at: Point, ends: [f64; 2]) -> Vec<String> {
        let button = |group: Element, chip: [String; 2]| {
            group
                .attr("style", "cursor: pointer")
                .attr("pointer-events", "all")
                .attr("opacity", META_TEXT_OPACITY)
                .around(&chip)
        };
        let count = self.node.card.link_count;
        let links = (count > 0).then(|| count.to_string());
        let team = self.team();
        let has_both = links.is_some() && team.is_some();
        let place = |anchor, end: f64| match has_both {
            true => (Point { x: end, ..at }, anchor),
            false => (at, ChipAnchor::Middle),
        };
        let links = links.map(|links| {
            let (at, anchor) = place(ChipAnchor::Start, ends[0]);
            let chip = self.meta_chip(MetaGlyph::Link, &links, at, anchor);
            let group = Element::new("g").attr("data-link-button", &self.node.id);
            button(group, chip)
        });
        let team = team.map(|team| {
            let (at, anchor) = place(ChipAnchor::End, ends[1]);
            let properties = &self.node.card.properties;
            let label = properties.team_label.as_deref();
            let text = team_chip_text(label.unwrap_or(team));
            let chip = self.meta_chip(MetaGlyph::Team, &text, at, anchor);
            let path = properties.team_path.as_deref().map(node_path_ref_id);
            let group = Element::new("g")
                .attr("data-team-button", team)
                .attr("data-team-path", path);
            button(group, chip)
        });
        links.into_iter().chain(team).collect()
    }

    /// A glyph with a text beside it.
    fn meta_chip(
        &self,
        glyph: MetaGlyph,
        text: &str,
        at: Point,
        anchor: ChipAnchor,
    ) -> [String; 2] {
        let font_size = (self.style.font_size * META_FONT_RATIO).round();
        let glyph_size = font_size + 4.0;
        let text_width = estimate_text_width(text, CHAR_WIDTH * META_FONT_RATIO);
        let width = glyph_size + META_GLYPH_GAP + text_width;
        let left = match anchor {
            ChipAnchor::Start => at.x,
            ChipAnchor::Middle => at.x - width / 2.0,
            ChipAnchor::End => at.x - width,
        };
        let color = &self.style.color;
        let label = Element::new("text")
            .at("x", left + glyph_size + META_GLYPH_GAP)
            .at("y", at.y)
            .attr("dy", DY_CENTER)
            .attr("fill", color)
            .attr("font-size", px(font_size))
            .attr("font-family", &self.style.font_family);
        [
            glyph.draw(left, at.y - glyph_size / 2.0, glyph_size, color),
            label.text(text),
        ]
    }
}

/// What of a chip is at its place.
#[derive(Clone, Copy)]
enum ChipAnchor {
    Start,
    Middle,
    End,
}

fn field<'a>(value: &'a Value, name: &str) -> &'a str {
    value[name].as_str().unwrap_or_default()
}

/// A resource of a client: its kind, its id if it has one, and its name.
fn resource_name(resource: &Value) -> String {
    let (kind, name) = (field(resource, "storageKind"), field(resource, "name"));
    match resource["id"].as_str() {
        Some(id) => format!("{kind} {id} \"{name}\""),
        None => format!("{kind} \"{name}\""),
    }
}
