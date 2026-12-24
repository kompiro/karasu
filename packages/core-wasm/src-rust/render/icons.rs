//! The icons a style names with `url(…)` (`svg-icon-loader.ts`, and the icon part
//! of `shape-registry.ts`): the built-in ones, and those a host registered.

use std::collections::HashMap;
use std::sync::LazyLock;

use serde::Deserialize;

use super::geometry::{Point, Rect};
use super::resolved_styles::NodeStyle;
use super::shapes::{
    ShapeInsets, ShapePortFrame, render_shape, shape_content_inset, shape_port_frame,
};
use super::svg_number::{coordinate, number};
use crate::builtins::icons::BUILTIN_ICONS;

/// Where a text of the card goes, in the coordinates of the icon.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextSlot {
    x: Option<f64>,
    y: Option<f64>,
    text_anchor: Option<String>,
}

impl TextSlot {
    pub fn anchor(&self) -> &str {
        self.text_anchor.as_deref().unwrap_or("middle")
    }
}

/// A drawing a card can have. With places for the texts it is the design of a whole
/// card. A number that is `None` was none: JSON has no `NaN`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IconDef {
    view_box_width: Option<f64>,
    view_box_height: Option<f64>,
    /// The drawing without the places for the texts.
    body: String,
    #[serde(rename = "labelSlot")]
    pub label: Option<TextSlot>,
    #[serde(rename = "descriptionSlot")]
    pub description: Option<TextSlot>,
    /// Whether the colours of the style go into the drawing.
    takes_colors: bool,
    #[serde(rename = "pictogramBody")]
    pictogram: Option<String>,
}

/// An icon as the host hands it over.
#[derive(Deserialize)]
struct HostIcon {
    name: String,
    #[serde(flatten)]
    icon: IconDef,
}

/// How far from the corner of the card its pictogram is.
const PICTOGRAM_OFFSET: Point = Point { x: 6.0, y: 4.0 };

/// The icons there are: one of the host replaces a built-in icon, and a built-in shape,
/// of its name.
#[derive(Default, Deserialize)]
#[serde(from = "Vec<HostIcon>")]
pub struct Icons(HashMap<String, IconDef>);

impl From<Vec<HostIcon>> for Icons {
    fn from(icons: Vec<HostIcon>) -> Self {
        let named = icons.into_iter().map(|own| (own.name, own.icon));
        Self(named.collect())
    }
}

impl Icons {
    pub fn get(&self, name: &str) -> Option<&IconDef> {
        self.0.get(name).or_else(|| built_in_icon(name))
    }

    /// The drawing of the shape or icon `name`, filling `area`: that of a box where
    /// there is none of this name.
    pub fn render_shape(&self, name: &str, area: Rect, style: &NodeStyle) -> Vec<String> {
        match self.get(name) {
            Some(icon) => vec![icon.draw_body(&area, style)],
            None if is_built_in_shape(name) => render_shape(name, area, style),
            None => match self.0.get("box") {
                Some(icon) => vec![icon.draw_body(&area, style)],
                None => render_shape("box", area, style),
            },
        }
    }

    /// [`shape_content_inset`], which an icon has none of.
    pub fn content_inset(&self, name: &str, width: f64, height: f64) -> Option<ShapeInsets> {
        match self.0.contains_key(name) {
            true => None,
            false => shape_content_inset(name, width, height),
        }
    }

    /// [`shape_port_frame`], which an icon has none of.
    pub fn port_frame(&self, name: &str, width: f64, height: f64) -> Option<ShapePortFrame> {
        match self.0.contains_key(name) {
            true => None,
            false => shape_port_frame(name, width, height),
        }
    }
}

fn is_built_in_shape(name: &str) -> bool {
    matches!(
        name,
        "box" | "user" | "cylinder" | "queue" | "hexagon" | "cloud"
    )
}

fn built_in_icon(name: &str) -> Option<&'static IconDef> {
    static ICONS: LazyLock<HashMap<&str, IconDef>> = LazyLock::new(|| {
        let icons = BUILTIN_ICONS.iter();
        icons
            .filter_map(|&(name, _, svg)| Some((name, parse_icon(svg)?)))
            .collect()
    });
    ICONS.get(name)
}

fn parse_icon(svg: &str) -> Option<IconDef> {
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
        view_box_width: Some(size.next()?.ok()?),
        view_box_height: Some(size.next()?.ok()?),
        body: body.trim().to_string(),
        label: Some(text_slot(label)?),
        description: Some(text_slot(description)?),
        takes_colors: true,
        pictogram: Some(pictogram.trim().to_string()),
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

fn text_slot(tag: &str) -> Option<TextSlot> {
    let number = |name| attribute(tag, name)?.parse().ok();
    Some(TextSlot {
        x: Some(number(" x")?),
        y: Some(number(" y")?),
        text_anchor: attribute(tag, "text-anchor").map(String::from),
    })
}

/// `text.replace(/pattern/g, value)` of JavaScript, where a `$` in the value can stand
/// for the match and for what is around it.
fn replace_all(text: &str, pattern: &str, value: &str) -> String {
    if !value.contains('$') {
        return text.replace(pattern, value);
    }
    let mut out = String::with_capacity(text.len());
    let mut done = 0;
    for (at, _) in text.match_indices(pattern) {
        out.push_str(&text[done..at]);
        done = at + pattern.len();
        let mut rest = value;
        while let Some((before, after)) = rest.split_once('$') {
            out.push_str(before);
            let (part, length) = match after.chars().next() {
                Some('$') => ("$", 1),
                Some('&') => (pattern, 1),
                Some('`') => (&text[..at], 1),
                Some('\'') => (&text[done..], 1),
                _ => ("$", 0),
            };
            out.push_str(part);
            rest = &after[length..];
        }
        out.push_str(rest);
    }
    out.push_str(&text[done..]);
    out
}

/// A factor as it is, without what the division left where it has four decimals.
fn scale(value: f64) -> String {
    let short = (value * 1e4).round() / 1e4;
    number(if (value - short).abs() < 1e-9 {
        short
    } else {
        value
    })
}

impl IconDef {
    fn size(&self) -> [f64; 2] {
        [self.view_box_width, self.view_box_height].map(|side| side.unwrap_or(f64::NAN))
    }

    /// The whole drawing, stretched to `area`. The colours of the style go into the
    /// drawing as they are, as in TypeScript: it does not escape them here.
    fn draw_body(&self, area: &Rect, style: &NodeStyle) -> String {
        let mut body = self.body.clone();
        if self.takes_colors {
            for (place, value) in [
                ("{{color}}", &style.color),
                ("{{fill}}", &style.background_color),
                ("{{stroke}}", &style.border_color),
                ("{{strokeWidth}}", &number(style.border_width)),
            ] {
                body = replace_all(&body, place, value);
            }
        }
        let [width, height] = self.size();
        format!(
            r#"<g transform="translate({}, {}) scale({}, {})">{body}</g>"#,
            coordinate(area.x),
            coordinate(area.y),
            scale(area.width / width),
            scale(area.height / height),
        )
    }

    /// The pictogram alone, in its own size in the corner of `card`; `None` for an icon
    /// without. The colour is not escaped, as in [`Self::draw_body`].
    pub fn draw_pictogram(&self, card: &Rect, color: &str) -> Option<String> {
        let pictogram = self.pictogram.as_ref().filter(|body| !body.is_empty())?;
        let body = match self.takes_colors {
            true => replace_all(pictogram, "{{color}}", color),
            false => pictogram.clone(),
        };
        Some(format!(
            r#"<g transform="translate({}, {})">{body}</g>"#,
            coordinate(card.x + PICTOGRAM_OFFSET.x),
            coordinate(card.y + PICTOGRAM_OFFSET.y),
        ))
    }

    /// The box in the middle of `card` that the drawing fills in its own proportions; the
    /// card itself for a drawing without a size.
    pub fn fitted(&self, card: &Rect) -> Rect {
        let [width, height] = self.size();
        if !(width > 0.0 && height > 0.0) {
            return *card;
        }
        // Never upwards, or the drawing would leave the card.
        let scale = ((card.width / width).min(card.height / height) * 1e4).floor() / 1e4;
        let (width, height) = (width * scale, height * scale);
        let to_cents = |value: f64| (value * 100.0).round() / 100.0;
        Rect {
            x: to_cents(card.x + (card.width - width) / 2.0),
            y: to_cents(card.y + (card.height - height) / 2.0),
            width,
            height,
        }
    }

    /// The place of a slot on the drawing stretched to `area`.
    pub fn place(&self, slot: &TextSlot, area: &Rect) -> Point {
        let [width, height] = self.size();
        let [x, y] = [slot.x, slot.y].map(|at| at.unwrap_or(f64::NAN));
        Point {
            x: area.x + x * area.width / width,
            y: area.y + y * area.height / height,
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const CARD: Rect = Rect {
        x: 10.0,
        y: 0.0,
        width: 200.0,
        height: 60.0,
    };

    #[test]
    fn every_built_in_icon_is_the_design_of_a_card() {
        for (name, _, _) in BUILTIN_ICONS {
            let icon = built_in_icon(name).unwrap_or_else(|| panic!("{name} is not read"));
            assert!(icon.pictogram.as_ref().is_some_and(|body| !body.is_empty()));
            assert!(!icon.body.contains("<text"), "{name}");
            assert!(!is_built_in_shape(name), "{name}");
        }
        assert!(built_in_icon("box").is_none());
    }

    #[test]
    fn the_colour_of_the_text_goes_into_the_drawing() {
        let icon = built_in_icon("user-card").unwrap();
        let drawn = icon.draw_pictogram(&CARD, "#abc").unwrap();
        assert!(drawn.starts_with(r#"<g transform="translate(16, 4)"><circle "#));
        assert!(drawn.contains(r##"fill="#abc""##) && !drawn.contains("{{"));
    }

    #[test]
    fn a_dollar_in_a_colour_is_read_as_javascript_does() {
        let replaced = |value| replace_all("a#b#c", "#", value);
        assert_eq!(replaced("$$"), "a$b$c");
        assert_eq!(replaced("[$&]"), "a[#]b[#]c");
        assert_eq!(replaced("$`"), "aaba#bc");
        assert_eq!(replaced("$'"), "ab#cbcc");
        assert_eq!(replaced("$1$"), "a$1$b$1$c");
    }

    #[test]
    fn an_icon_of_the_host_replaces_an_icon_and_a_shape() {
        let icon = |name| {
            json!({
                "name": name, "viewBoxWidth": 20, "viewBoxHeight": 10,
                "body": "<path fill=\"{{color}}\"/>", "takesColors": false,
            })
        };
        let icons: Icons = serde_json::from_value(json!([icon("team"), icon("queue")])).unwrap();
        assert!(icons.get("team").unwrap().label.is_none());
        assert!(icons.content_inset("queue", 100.0, 50.0).is_none());
        assert!(icons.port_frame("queue", 100.0, 50.0).is_none());
        assert!(icons.port_frame("cloud", 100.0, 50.0).is_some());
        let drawn = icons.render_shape("queue", CARD, &NodeStyle::default());
        assert_eq!(
            drawn,
            [r#"<g transform="translate(10, 0) scale(10, 6)"><path fill="{{color}}"/></g>"#]
        );
        assert_eq!(
            icons.get("team").unwrap().fitted(&CARD),
            Rect {
                x: 50.0,
                y: 0.0,
                width: 120.0,
                height: 60.0
            }
        );
    }

    #[test]
    fn a_drawing_without_a_size_is_not_fitted() {
        let icon = json!([{
            "name": "a", "viewBoxWidth": null, "viewBoxHeight": 10, "body": "",
            "takesColors": false,
        }]);
        let icons: Icons = serde_json::from_value(icon).unwrap();
        assert_eq!(icons.get("a").unwrap().fitted(&CARD), CARD);
    }
}
