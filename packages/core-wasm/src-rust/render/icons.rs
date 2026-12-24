//! The icons a style names with `url(…)` (`svg-icon-loader.ts`, and the icon part
//! of `shape-registry.ts`).
//!
//! Only the built-in icons are known. One that a host registers would have to come
//! in at [`icon_def`]. Unlike the built-in ones it may be a drawing without places
//! for the text, which TypeScript fits into the card (`iconBodyBox` of
//! `node-card.ts`) where [`IconDef::pictogram`] is drawn here.

use std::collections::HashMap;
use std::sync::LazyLock;

use super::geometry::{Point, Rect};
use super::resolved_styles::NodeStyle;
use super::svg_number::{coordinate, number, scale};
use crate::builtins::icons::BUILTIN_ICONS;

/// Where a text of the card goes, in the coordinates of the icon.
pub struct TextSlot {
    pub at: Point,
    pub anchor: &'static str,
}

/// An icon that is the design of a whole card: a pictogram, and places for the
/// label and the description.
pub struct IconDef {
    width: f64,
    height: f64,
    /// The drawing without the places for the texts.
    body: String,
    pictogram: &'static str,
    pub label: TextSlot,
    pub description: TextSlot,
}

/// How far from the corner of the card its pictogram is.
const PICTOGRAM_OFFSET: Point = Point { x: 6.0, y: 4.0 };

pub fn icon_def(name: &str) -> Option<&'static IconDef> {
    static ICONS: LazyLock<HashMap<&str, IconDef>> = LazyLock::new(|| {
        let icons = BUILTIN_ICONS.iter();
        icons
            .filter_map(|&(name, _, svg)| Some((name, parse_icon(svg)?)))
            .collect()
    });
    ICONS.get(name)
}

fn parse_icon(svg: &'static str) -> Option<IconDef> {
    let (root, rest) = svg.split_once("<svg ")?.1.split_once('>')?;
    let content = rest.rsplit_once("</svg>")?.0;
    let view_box = attribute(root, "viewBox")?;
    let mut size = view_box.split_whitespace().skip(2).map(str::parse);
    let label = tag_of_class(content, "<text ", "krs-label")?;
    let description = tag_of_class(content, "<text ", "krs-description")?;
    let pictogram = tag_of_class(content, "<g ", "krs-pictogram")?;
    let pictogram = content.split_once(pictogram)?.1.split_once("</g>")?.0;
    let body = content.replacen(label, "", 1).replacen(description, "", 1);
    Some(IconDef {
        width: size.next()?.ok()?,
        height: size.next()?.ok()?,
        body: body.trim().to_string(),
        pictogram: pictogram.trim(),
        label: text_slot(label)?,
        description: text_slot(description)?,
    })
}

/// The opening tag that starts with `start` and has the class.
fn tag_of_class<'a>(svg: &'a str, start: &str, class: &str) -> Option<&'a str> {
    let tags = svg.match_indices(start).filter_map(|(at, _)| {
        let tag = &svg[at..];
        Some(&tag[..=tag.find('>')?])
    });
    tags.into_iter()
        .find(|tag| attribute(tag, "class") == Some(class))
}

fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let value = tag.split_once(&format!("{name}=\""))?.1;
    Some(value.split_once('"')?.0)
}

fn text_slot(tag: &'static str) -> Option<TextSlot> {
    let number = |name| attribute(tag, name)?.parse().ok();
    Some(TextSlot {
        at: Point {
            x: number(" x")?,
            y: number(" y")?,
        },
        anchor: attribute(tag, "text-anchor").unwrap_or("middle"),
    })
}

impl IconDef {
    /// The whole drawing, stretched to `area`. The colours of the style go into the
    /// drawing as they are, as in TypeScript: it does not escape them here.
    pub fn draw_body(&self, area: &Rect, style: &NodeStyle) -> String {
        let body = self
            .body
            .replace("{{color}}", &style.color)
            .replace("{{fill}}", &style.background_color)
            .replace("{{stroke}}", &style.border_color)
            .replace("{{strokeWidth}}", &number(style.border_width));
        format!(
            r#"<g transform="translate({}, {}) scale({}, {})">{body}</g>"#,
            coordinate(area.x),
            coordinate(area.y),
            scale(area.width / self.width),
            scale(area.height / self.height),
        )
    }

    /// The pictogram alone, in its own size in the corner of `card`. The colour is
    /// not escaped, as in [`Self::draw_body`].
    pub fn draw_pictogram(&self, card: &Rect, color: &str) -> String {
        format!(
            r#"<g transform="translate({}, {})">{}</g>"#,
            coordinate(card.x + PICTOGRAM_OFFSET.x),
            coordinate(card.y + PICTOGRAM_OFFSET.y),
            self.pictogram.replace("{{color}}", color),
        )
    }

    /// The place of a slot on the drawing stretched to `area`.
    pub fn place(&self, slot: &TextSlot, area: &Rect) -> Point {
        Point {
            x: area.x + slot.at.x * area.width / self.width,
            y: area.y + slot.at.y * area.height / self.height,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_built_in_icon_is_the_design_of_a_card() {
        for (name, _, _) in BUILTIN_ICONS {
            let icon = icon_def(name).unwrap_or_else(|| panic!("{name} is not read"));
            assert!(!icon.pictogram.is_empty(), "{name}");
            assert!(!icon.body.contains("<text"), "{name}");
        }
        assert!(icon_def("box").is_none());
    }

    #[test]
    fn the_colour_of_the_text_goes_into_the_drawing() {
        let icon = icon_def("user-card").unwrap();
        let card = Rect {
            x: 10.0,
            ..Rect::default()
        };
        let drawn = icon.draw_pictogram(&card, "#abc");
        assert!(drawn.starts_with(r#"<g transform="translate(16, 4)"><circle "#));
        assert!(drawn.contains(r##"fill="#abc""##) && !drawn.contains("{{"));
    }
}
