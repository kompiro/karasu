//! Which of several rules sets a colour (`cascade.ts`). The rest of the cascade is
//! applied before a view is drawn; the legend alone asks here, for colours only.

use serde::Deserialize;
use serde_json::Value;

use super::css_named_colors::is_css_named_color;
use crate::builtins::tool_vocabulary::{is_tool_annotation, is_tool_tag};

/// A style sheet with what of its rules the legend reads.
#[derive(Deserialize)]
pub struct ColorSheet {
    rules: Vec<ColorRule>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ColorRule {
    selector: ColorSelector,
    specificity: f64,
    sheet_id: Option<String>,
    properties: Colors<String>,
    /// The same colours as they were written; none for a rule that no parser made.
    value_nodes: Option<Colors<ValueNode>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorSelector {
    pub node_type: Option<String>,
    pub tags: Vec<String>,
    pub annotations: Vec<String>,
    pub id: Option<String>,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(bound(deserialize = "T: Deserialize<'de>"))]
pub struct Colors<T> {
    #[serde(rename = "background-color")]
    pub background: Option<T>,
    #[serde(rename = "border-color")]
    pub border: Option<T>,
    #[serde(rename = "badge-color")]
    pub badge: Option<T>,
}

#[derive(Deserialize)]
struct ValueNode {
    kind: String,
    value: Option<Value>,
}

impl ValueNode {
    fn is_color(&self) -> bool {
        let value = self.value.as_ref().and_then(Value::as_str);
        value.is_some_and(|value| match self.kind.as_str() {
            "hex" => is_hex_color(value),
            "ident" => is_css_named_color(value),
            _ => false,
        })
    }
}

fn is_hex_color(value: &str) -> bool {
    let digits = value.strip_prefix('#').unwrap_or_default().as_bytes();
    matches!(digits.len(), 3 | 4 | 6 | 8) && digits.iter().all(u8::is_ascii_hexdigit)
}

/// A rule among those of all sheets.
pub struct FlatRule<'a> {
    pub selector: &'a ColorSelector,
    specificity: f64,
    colors: Colors<&'a str>,
}

/// The rules of all sheets in the order they are declared, without those for a tag
/// or an annotation karasu does not know, and without the colours of the author's
/// that are none. The sheets karasu ships are not checked.
pub fn flatten_sheets_in_cascade_order(sheets: &[ColorSheet]) -> Vec<FlatRule<'_>> {
    let rules = sheets.iter().flat_map(|sheet| &sheet.rules);
    let known = rules.filter(|ColorRule { selector, .. }| {
        selector.tags.iter().all(|tag| is_tool_tag(tag))
            && selector
                .annotations
                .iter()
                .all(|own| is_tool_annotation(own))
    });
    known
        .map(|rule| FlatRule {
            selector: &rule.selector,
            specificity: rule.specificity,
            colors: rule.valid_colors(),
        })
        .collect()
}

impl ColorRule {
    fn valid_colors(&self) -> Colors<&str> {
        let is_shipped = matches!(self.sheet_id.as_deref(), Some("<builtin>" | "<icon-theme>"));
        let written = self.value_nodes.as_ref().filter(|_| !is_shipped);
        let own = &self.properties;
        let Some(written) = written else {
            return Colors {
                background: own.background.as_deref(),
                border: own.border.as_deref(),
                badge: own.badge.as_deref(),
            };
        };
        Colors {
            background: valid(&own.background, &written.background),
            border: valid(&own.border, &written.border),
            badge: valid(&own.badge, &written.badge),
        }
    }
}

/// `color`, if it was written as one.
fn valid<'a>(color: &'a Option<String>, written: &Option<ValueNode>) -> Option<&'a str> {
    let is_color = written.as_ref().is_some_and(ValueNode::is_color);
    color.as_deref().filter(|_| is_color)
}

/// The colours `rules` set together: each from the strongest rule that sets it, and
/// from the last of equally strong ones.
pub fn merge_colors<'a: 'r, 'r>(rules: impl Iterator<Item = &'r FlatRule<'a>>) -> Colors<&'a str> {
    let mut rules: Vec<&FlatRule> = rules.collect();
    rules.sort_by(|a, b| b.specificity.total_cmp(&a.specificity));
    // The order within one strength is still that of the declarations.
    let mut merged = Colors {
        background: None,
        border: None,
        badge: None,
    };
    for same in rules.chunk_by(|a, b| a.specificity == b.specificity) {
        for rule in same.iter().rev() {
            merged.background = merged.background.or(rule.colors.background);
            merged.border = merged.border.or(rule.colors.border);
            merged.badge = merged.badge.or(rule.colors.badge);
        }
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sheet(id: &str, rules: &[(f64, &str, Value)]) -> ColorSheet {
        let rules = rules.iter().map(|(specificity, tag, color)| {
            json!({
                "selector": { "tags": [tag], "annotations": [] },
                "specificity": specificity,
                "sheetId": id,
                "properties": { "background-color": color["value"] },
                "valueNodes": { "background-color": color },
            })
        });
        let rules: Vec<Value> = rules.collect();
        serde_json::from_value(json!({ "rules": rules })).unwrap()
    }

    fn background(sheets: &[ColorSheet]) -> Option<String> {
        let rules = flatten_sheets_in_cascade_order(sheets);
        merge_colors(rules.iter()).background.map(String::from)
    }

    fn hex(value: &str) -> Value {
        json!({ "kind": "hex", "value": value })
    }

    #[test]
    fn the_last_of_the_strongest_rules_wins() {
        let shipped = sheet("<builtin>", &[(10.0, "human", hex("#111"))]);
        let own = [(10.0, "human", hex("#222")), (1.0, "human", hex("#333"))];
        assert_eq!(
            background(&[shipped, sheet("a", &own)]),
            Some("#222".into())
        );
    }

    #[test]
    fn an_invalid_colour_and_an_unknown_tag_are_as_good_as_not_written() {
        let own = [
            (1.0, "human", hex("#abc")),
            (2.0, "human", hex("#abcde")),
            (2.0, "human", json!({ "kind": "ident", "value": "blurple" })),
            (3.0, "my-tag", hex("#fff")),
        ];
        assert_eq!(background(&[sheet("a", &own)]), Some("#abc".into()));
        assert_eq!(
            background(&[sheet("<builtin>", &own)]),
            Some("blurple".into())
        );
    }
}
