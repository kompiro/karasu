//! What each property takes (`property-schema.ts`), and whether a value is that
//! (`satisfiesPropertySchema` of `value-validator.ts`).

use super::css_named_colors::is_css_named_color;
use crate::style_ast::ValueNode;

/// The properties karasu knows. The core ignores all others.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Property {
    Color,
    BackgroundColor,
    BorderColor,
    BorderWidth,
    BorderStyle,
    BorderRadius,
    Opacity,
    StrokeWidth,
    StrokeStyle,
    FontSize,
    FontWeight,
    FontFamily,
    Direction,
    Column,
    GridColumns,
    LabelPosition,
    LabelOffset,
    LabelMaxChars,
    LabelDisplay,
    Shape,
    BadgeColor,
    BadgeIcon,
    BadgeLabel,
}

pub const PROPERTY_COUNT: usize = Property::BadgeLabel as usize + 1;

enum ValueSpec {
    IdentOf(&'static [&'static str]),
    NamedColor,
    Ident,
    Hex,
    Number {
        min: f64,
        max: f64,
        integer: bool,
    },
    /// In `px`, or a `0` without a unit.
    Length {
        min: f64,
    },
    String,
    Url,
    ListOf(&'static ValueSpec),
    /// One atom, or several separated by spaces.
    SequenceOf {
        item: &'static ValueSpec,
        max_items: usize,
    },
    Union(&'static [ValueSpec]),
}

use ValueSpec::*;

const COLOR: ValueSpec = Union(&[Hex, NamedColor]);
const LENGTH: ValueSpec = Length {
    min: f64::NEG_INFINITY,
};
const NON_NEGATIVE_LENGTH: ValueSpec = Length { min: 0.0 };
const LINE_STYLE: ValueSpec = IdentOf(&["solid", "dashed", "dotted"]);
const SHARE: ValueSpec = Number {
    min: 0.0,
    max: 1.0,
    integer: false,
};
const COUNT: ValueSpec = Number {
    min: 1.0,
    max: f64::INFINITY,
    integer: true,
};
const FONT_NAME: ValueSpec = Union(&[
    String,
    SequenceOf {
        item: &Ident,
        max_items: usize::MAX,
    },
]);

impl Property {
    pub fn named(name: &str) -> Option<Self> {
        Some(match name {
            "color" => Self::Color,
            "background-color" => Self::BackgroundColor,
            "border-color" => Self::BorderColor,
            "border-width" => Self::BorderWidth,
            "border-style" => Self::BorderStyle,
            "border-radius" => Self::BorderRadius,
            "opacity" => Self::Opacity,
            "stroke-width" => Self::StrokeWidth,
            "stroke-style" => Self::StrokeStyle,
            "font-size" => Self::FontSize,
            "font-weight" => Self::FontWeight,
            "font-family" => Self::FontFamily,
            "direction" => Self::Direction,
            "column" => Self::Column,
            "grid-columns" => Self::GridColumns,
            "label-position" => Self::LabelPosition,
            "label-offset" => Self::LabelOffset,
            "label-max-chars" => Self::LabelMaxChars,
            "label-display" => Self::LabelDisplay,
            "shape" => Self::Shape,
            "badge-color" => Self::BadgeColor,
            "badge-icon" => Self::BadgeIcon,
            "badge-label" => Self::BadgeLabel,
            _ => return None,
        })
    }

    pub fn accepts(self, value: &ValueNode) -> bool {
        self.schema().accepts(value)
    }

    fn schema(self) -> &'static ValueSpec {
        match self {
            Self::Color | Self::BackgroundColor | Self::BorderColor | Self::BadgeColor => &COLOR,
            Self::BorderWidth | Self::BorderRadius | Self::StrokeWidth | Self::FontSize => {
                &NON_NEGATIVE_LENGTH
            }
            Self::BorderStyle | Self::StrokeStyle => &LINE_STYLE,
            Self::Opacity => &SHARE,
            Self::FontWeight => &IdentOf(&["normal", "bold"]),
            Self::FontFamily => &ListOf(&FONT_NAME),
            Self::Direction => &IdentOf(&["auto", "up", "down", "left", "right"]),
            Self::Column => &IdentOf(&["left", "center", "right"]),
            Self::GridColumns => &COUNT,
            Self::LabelPosition => &Union(&[IdentOf(&["start", "middle", "end"]), SHARE]),
            Self::LabelOffset => &SequenceOf {
                item: &LENGTH,
                max_items: 2,
            },
            Self::LabelMaxChars => &Union(&[IdentOf(&["none"]), COUNT]),
            Self::LabelDisplay => &IdentOf(&["always", "auto", "hover"]),
            Self::Shape => &Union(&[
                IdentOf(&["box", "user", "cylinder", "queue", "hexagon", "cloud"]),
                Url,
            ]),
            Self::BadgeIcon | Self::BadgeLabel => &String,
        }
    }
}

impl ValueSpec {
    fn accepts(&self, node: &ValueNode) -> bool {
        match (self, node) {
            (IdentOf(values), ValueNode::Ident { value, .. }) => values.contains(&&**value),
            (NamedColor, ValueNode::Ident { value, .. }) => is_css_named_color(value),
            (Ident, ValueNode::Ident { .. }) => true,
            (Hex, ValueNode::Hex { value, .. }) => is_hex_color(value),
            (Number { min, max, integer }, ValueNode::Number { value, raw, .. }) => {
                let value = finite_or_infinite(*value, raw);
                (*min..=*max).contains(&value) && !(*integer && value.fract() != 0.0)
            }
            (Length { .. }, ValueNode::Number { value, .. }) => *value == 0.0,
            (
                Length { min },
                ValueNode::Length {
                    value, unit, raw, ..
                },
            ) => unit == "px" && finite_or_infinite(*value, raw) >= *min,
            (String, ValueNode::String { .. }) => true,
            (Url, ValueNode::Function { name, .. }) => name == "url",
            (ListOf(item), ValueNode::List { items, .. }) => {
                items.iter().all(|node| item.accepts(node))
            }
            (ListOf(item), _) => item.accepts(node),
            (SequenceOf { .. }, ValueNode::List { .. }) => false,
            (SequenceOf { item, max_items }, ValueNode::Sequence { items, .. }) => {
                (1..=*max_items).contains(&items.len())
                    && items.iter().all(|node| item.accepts(node))
            }
            (SequenceOf { item, .. }, _) => item.accepts(node),
            (Union(specs), _) => specs.iter().any(|spec| spec.accepts(node)),
            _ => false,
        }
    }
}

/// The value of a node the host sent: see [`ValueNode`]. No infinity is an integer, and
/// its `fract` is NaN.
fn finite_or_infinite(value: f64, raw: &str) -> f64 {
    match value.is_nan() {
        true if raw.starts_with('-') => f64::NEG_INFINITY,
        true => f64::INFINITY,
        false => value,
    }
}

fn is_hex_color(value: &str) -> bool {
    let digits = value.strip_prefix('#').unwrap_or_default().as_bytes();
    matches!(digits.len(), 3 | 4 | 6 | 8) && digits.iter().all(u8::is_ascii_hexdigit)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::style::parse;

    /// Whether the value of the one declaration in `text` is accepted, as it was parsed
    /// and as the host sends it.
    fn is_valid(text: &str) -> bool {
        parse(&format!("a {{ {text}; }}"), None, |parsed| {
            let (name, node) = &parsed.rule_sets[0].value_nodes.0[0];
            let sent = serde_json::to_string(node).unwrap();
            let property = Property::named(name).unwrap();
            let is_valid = property.accepts(&serde_json::from_str(&sent).unwrap());
            assert_eq!(property.accepts(node), is_valid, "{text}");
            is_valid
        })
    }

    #[test]
    fn a_value_is_of_the_kind_and_in_the_bounds() {
        let huge = "9".repeat(400);
        for valid in [
            "color: #abc",
            "color: red",
            "border-width: 0",
            "border-width: 0.5px",
            "opacity: 1",
            "grid-columns: 3.0",
            "label-position: end",
            "label-position: 0.25",
            "label-offset: -4px",
            "label-offset: 0 8px",
            "label-max-chars: none",
            "shape: url(\"x\")",
            "font-family: Noto Sans, \"A b\", serif",
            "badge-icon: \"\"",
            &format!("border-width: {huge}px"),
            &format!("label-offset: -{huge}px"),
        ] {
            assert!(is_valid(valid), "{valid}");
        }
        for invalid in [
            "color: #abcde",
            "color: Red",
            "border-width: 2",
            "border-width: -1px",
            "border-width: 1em",
            "opacity: 1.5",
            "grid-columns: 0",
            "grid-columns: 2.5",
            "label-offset: 4px, 8px",
            "label-offset: 1px 2px 3px",
            "font-family: Noto 12px",
            "shape: star",
            "shape: src(\"x\")",
            "badge-label: new",
            &format!("grid-columns: {huge}"),
            &format!("border-width: -{huge}px"),
        ] {
            assert!(!is_valid(invalid), "{invalid}");
        }
    }

    #[test]
    fn the_properties_are_those_of_the_core() {
        let core = include_str!("../../../core/src/style/property-schema.ts");
        let table = core.split_once("PROPERTY_SCHEMAS: Record<string, ValueSpec> = {");
        let table = table.unwrap().1.split_once("\n};").unwrap().0;
        let entries = table.lines().filter_map(|line| line.strip_prefix("  "));
        let names = entries
            .filter(|line| line.starts_with(|ch: char| ch == '"' || ch.is_ascii_lowercase()));
        let names: Vec<_> = names
            .map(|line| line.split_once(':').unwrap().0.trim_matches('"'))
            .collect();
        assert_eq!(names.len(), PROPERTY_COUNT);
        assert!(
            names.iter().all(|name| Property::named(name).is_some()),
            "{names:?}"
        );
    }

    /// What each property takes is written by hand above, so this holds the text it was
    /// ported from. When it fails, port what changed there and then set the new number.
    #[test]
    fn what_each_property_takes_is_as_ported() {
        let core = include_str!("../../../core/src/style/property-schema.ts");
        let specs = core.split_once("const COLOR_SPEC").unwrap().1;
        let specs = specs.split_once("export function").unwrap().0;
        let code = specs.lines().map(str::trim);
        let code = code.filter(|line| !line.starts_with(['/', '*']));
        let bytes = code.flat_map(str::bytes);
        // FNV-1a.
        let sum = bytes.fold(0xcbf2_9ce4_8422_2325_u64, |sum, byte| {
            (sum ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
        });
        assert_eq!(sum, 0x4010_10db_13dd_758e, "{sum:#x}");
    }
}
