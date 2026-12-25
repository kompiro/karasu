//! What a card, an edge or a frame is drawn with, from the properties its rules set
//! together (the second half of `style-resolver.ts`).

use crate::builtins::icons::BUILTIN_ICONS;
use crate::formatter::quote_string::unquote_string;
use crate::lexer::char_classes::is_js_space;
use crate::render::resolved_styles::{
    Column, EdgeDirection, EdgeStyle, FrameStyle, LabelDisplay, LayoutHints, NodeStyle,
    PaintedColors, Shape,
};
use crate::style::cascade::Merged;
use crate::style::property_schema::Property;

pub fn default_node_style() -> NodeStyle {
    NodeStyle {
        background_color: "#374151".into(),
        color: "#F9FAFB".into(),
        border_color: "#4B5563".into(),
        border_width: 2.0,
        border_style: "solid".into(),
        border_radius: 8.0,
        font_size: 13.0,
        font_weight: "bold".into(),
        font_family: "sans-serif".into(),
        opacity: 1.0,
        shape: Shape::default(),
        ..NodeStyle::default()
    }
}

fn set(field: &mut String, text: Option<&str>) {
    if let Some(text) = text {
        *field = text.into();
    }
}

fn set_number(field: &mut f64, text: Option<&str>) {
    if let Some(number) = text.and_then(leading_number) {
        *field = number;
    }
}

pub fn node_style_of(own: &Merged) -> NodeStyle {
    let mut style = default_node_style();
    set(
        &mut style.background_color,
        own.text(Property::BackgroundColor),
    );
    set(&mut style.color, own.text(Property::Color));
    set(&mut style.border_color, own.text(Property::BorderColor));
    set_number(&mut style.border_width, own.text(Property::BorderWidth));
    set(&mut style.border_style, own.text(Property::BorderStyle));
    set_number(&mut style.border_radius, own.text(Property::BorderRadius));
    set_number(&mut style.font_size, own.text(Property::FontSize));
    set(&mut style.font_weight, own.text(Property::FontWeight));
    set(&mut style.font_family, own.text(Property::FontFamily));
    set_number(&mut style.opacity, own.text(Property::Opacity));
    if let Some(shape) = own.text(Property::Shape).and_then(shape_of) {
        style.shape = shape;
    }
    style.badge_color = own.text(Property::BadgeColor).map(String::from);
    style.badge_icon = own.text(Property::BadgeIcon).map(unquote_string);
    style.badge_label = own.text(Property::BadgeLabel).map(unquote_string);
    style
}

fn shape_of(text: &str) -> Option<Shape> {
    if text.starts_with("url(") {
        return Some(url_argument(text).map_or_else(Shape::default, |url| Shape::Icon { url }));
    }
    match text {
        "box" | "user" | "cylinder" | "queue" | "hexagon" | "cloud" => {
            Some(Shape::BuiltIn(text.into()))
        }
        // No parser lets another word through. One that a host registered an icon for
        // is not known here.
        _ => {
            let is_icon = BUILTIN_ICONS.iter().any(|(name, ..)| *name == text);
            is_icon.then(|| Shape::Icon { url: text.into() })
        }
    }
}

/// The first match of `/url\(("(?:[^"\\]|\\.)+")\)/`, read back.
fn url_argument(text: &str) -> Option<String> {
    let starts = text.match_indices("url(\"");
    let mut literals = starts.filter_map(|(at, start)| {
        let literal = &text[at + start.len() - 1..];
        let mut chars = literal.char_indices().skip(1);
        while let Some((end, ch)) = chars.next() {
            match ch {
                '"' if end == 1 => return None,
                '"' => {
                    return literal[end + 1..]
                        .starts_with(')')
                        .then_some(&literal[..=end]);
                }
                '\\' if matches!(
                    chars.next(),
                    None | Some((_, '\n' | '\r' | '\u{2028}' | '\u{2029}'))
                ) =>
                {
                    return None;
                }
                _ => {}
            }
        }
        None
    });
    literals.next().map(unquote_string)
}

/// The colours of a frame some rule names, if one does.
pub fn painted_of(own: &Merged) -> Option<PaintedColors> {
    let painted = PaintedColors {
        color: own.text(Property::Color).is_some(),
        border_color: own.text(Property::BorderColor).is_some(),
    };
    (painted.color || painted.border_color).then_some(painted)
}

pub fn layout_hints_of(own: &Merged) -> LayoutHints {
    LayoutHints {
        column: match own.get(Property::Column) {
            Some("left") => Some(Column::Left),
            Some("center") => Some(Column::Center),
            Some("right") => Some(Column::Right),
            _ => None,
        },
        grid_columns: own.get(Property::GridColumns).and_then(whole_number),
    }
}

pub fn frame_style_of(own: &Merged) -> FrameStyle {
    let text = |property| own.text(property).map(String::from);
    FrameStyle {
        border_color: text(Property::BorderColor),
        background_color: text(Property::BackgroundColor),
        color: text(Property::Color),
        border_width: own.text(Property::BorderWidth).and_then(leading_number),
        border_style: text(Property::BorderStyle),
    }
}

pub fn edge_style_of(own: &Merged) -> EdgeStyle {
    let mut style = EdgeStyle {
        color: "#94A3B8".into(),
        stroke_width: 1.5,
        stroke_style: "solid".into(),
        font_size: 11.0,
        direction: EdgeDirection::Auto,
        label_position: 0.5,
        label_offset_x: 0.0,
        label_offset_y: 0.0,
        label_max_chars: Some(48.0),
        label_display: LabelDisplay::Auto,
    };
    set(&mut style.color, own.text(Property::Color));
    set_number(&mut style.stroke_width, own.text(Property::StrokeWidth));
    set_number(&mut style.font_size, own.text(Property::FontSize));
    // `stroke-style` is the name for an edge and goes before the older `border-style`.
    for property in [Property::BorderStyle, Property::StrokeStyle] {
        let line = own.get(property);
        let line = line.filter(|line| matches!(*line, "solid" | "dashed" | "dotted"));
        set(&mut style.stroke_style, line);
    }
    style.direction = match own.get(Property::Direction) {
        Some("up") => EdgeDirection::Up,
        Some("down") => EdgeDirection::Down,
        Some("left") => EdgeDirection::Left,
        Some("right") => EdgeDirection::Right,
        _ => EdgeDirection::Auto,
    };
    match own.get(Property::LabelPosition) {
        Some("start") => style.label_position = 0.0,
        Some("middle") => style.label_position = 0.5,
        Some("end") => style.label_position = 1.0,
        position => set_number(&mut style.label_position, position),
    }
    if let Some((dx, dy)) = own.text(Property::LabelOffset).and_then(offset_of) {
        style.label_offset_x = dx;
        style.label_offset_y = dy;
    }
    let trimmed = |property| {
        own.text(property)
            .map(|text| text.trim_matches(is_js_space))
    };
    match trimmed(Property::LabelMaxChars) {
        Some("none") => style.label_max_chars = None,
        Some(count) => style.label_max_chars = whole_number(count).or(style.label_max_chars),
        None => {}
    }
    match trimmed(Property::LabelDisplay) {
        Some("always") => style.label_display = LabelDisplay::Always,
        Some("hover") => style.label_display = LabelDisplay::Hover,
        _ => {}
    }
    style
}

/// `<dy>` or `<dx> <dy>`.
fn offset_of(text: &str) -> Option<(f64, f64)> {
    let mut parts = text.split(is_js_space).filter(|part| !part.is_empty());
    match (parts.next(), parts.next(), parts.next()) {
        (Some(dy), None, _) => Some((0.0, leading_number(dy)?)),
        (Some(dx), Some(dy), None) => Some((leading_number(dx)?, leading_number(dy)?)),
        _ => None,
    }
}

/// `parseFloat`, unless that is NaN or infinite.
fn leading_number(text: &str) -> Option<f64> {
    let text = text.trim_start_matches(is_js_space);
    finite(&text[..number_end(text)])
}

/// `Number()` of a decimal number, unless that is NaN or infinite.
fn whole_number(text: &str) -> Option<f64> {
    let text = text.trim_matches(is_js_space);
    match text.is_empty() {
        true => Some(0.0),
        false => finite(text).filter(|_| number_end(text) == text.len()),
    }
}

fn finite(text: &str) -> Option<f64> {
    let number: f64 = text.parse().ok()?;
    number.is_finite().then_some(number)
}

/// Where the decimal number `text` starts with ends: at 0 if it starts with none.
fn number_end(text: &str) -> usize {
    let bytes = text.as_bytes();
    let after_digits = |from: usize| {
        let digits = bytes[from..]
            .iter()
            .take_while(|byte| byte.is_ascii_digit());
        from + digits.count()
    };
    let is_sign = |at: usize| matches!(bytes.get(at), Some(b'+' | b'-'));
    let start = usize::from(is_sign(0));
    let mut end = after_digits(start);
    let mut digits = end - start;
    if bytes.get(end) == Some(&b'.') {
        let fraction = after_digits(end + 1);
        digits += fraction - end - 1;
        end = fraction;
    }
    if digits == 0 {
        return 0;
    }
    if matches!(bytes.get(end), Some(b'e' | b'E')) {
        let power = end + 1 + usize::from(is_sign(end + 1));
        let power_end = after_digits(power);
        if power_end > power {
            end = power_end;
        }
    }
    end
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_is_read_as_javascript_reads_it() {
        for (text, number) in [
            ("2", Some(2.0)),
            ("0.5px", Some(0.5)),
            (" -4px", Some(-4.0)),
            ("1em", Some(1.0)),
            ("1e2px", Some(100.0)),
            (".5", Some(0.5)),
            ("5.", Some(5.0)),
            ("px", None),
            ("-", None),
            (".", None),
            ("", None),
        ] {
            assert_eq!(leading_number(text), number, "{text}");
        }
        assert_eq!(leading_number(&"9".repeat(400)), None);
        for (text, number) in [
            ("3", Some(3.0)),
            ("3px", None),
            ("inf", None),
            ("", Some(0.0)),
        ] {
            assert_eq!(whole_number(text), number, "{text}");
        }
    }

    #[test]
    fn a_url_is_the_name_of_an_icon() {
        let icon = |url: &str| Some(Shape::Icon { url: url.into() });
        assert_eq!(shape_of(r#"url("a \"b\"")"#), icon("a \"b\""));
        assert_eq!(shape_of(r#"url("")"#), Some(Shape::default()));
        assert_eq!(shape_of("url(\"a\\\nb\")"), Some(Shape::default()));
        assert_eq!(shape_of("cloud"), Some(Shape::BuiltIn("cloud".into())));
        assert_eq!(shape_of("client-web"), icon("client-web"));
        assert_eq!(shape_of("star"), None);
    }

    #[test]
    fn an_offset_has_one_or_two_lengths() {
        assert_eq!(offset_of("8px"), Some((0.0, 8.0)));
        assert_eq!(offset_of(" 4px  -8px "), Some((4.0, -8.0)));
        assert_eq!(offset_of("1px 2px 3px"), None);
        assert_eq!(offset_of("a 2px"), None);
    }
}
