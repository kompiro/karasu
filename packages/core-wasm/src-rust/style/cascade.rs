//! Which of several rules sets a property (`cascade.ts`).

use std::fmt;
use std::marker::PhantomData;

use serde::de::{IgnoredAny, MapAccess, Visitor};
use serde::{Deserialize, Deserializer};

use super::property_schema::{PROPERTY_COUNT, Property};
use crate::ast::Text;
use crate::builtins::tool_vocabulary::{is_tool_annotation, is_tool_tag};
use crate::style_ast::{RuleSet, StyleParse, StyleSelector, ValueNode};

/// A parsed `.krs.style` sheet, with what the drawing reads of it.
#[derive(Debug, Deserialize)]
pub struct StyleSheet {
    rules: Vec<StyleRule>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StyleRule {
    selector: StyleSelector<'static>,
    specificity: f64,
    sheet_id: Option<String>,
    properties: Declarations<String>,
    /// The same properties as they were written; none for a rule that no parser made.
    value_nodes: Option<Declarations<ValueNode<'static>>>,
}

/// The known properties of a rule, each once.
#[derive(Debug)]
struct Declarations<T>(Vec<(Property, T)>);

impl<T> Declarations<T> {
    fn get(&self, property: Property) -> Option<&T> {
        let mut own = self.0.iter();
        own.find(|(name, _)| *name == property)
            .map(|(_, value)| value)
    }
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Declarations<T> {
    fn deserialize<D: Deserializer<'de>>(input: D) -> Result<Self, D::Error> {
        struct Known<T>(PhantomData<T>);

        impl<'de, T: Deserialize<'de>> Visitor<'de> for Known<T> {
            type Value = Declarations<T>;

            fn expecting(&self, out: &mut fmt::Formatter) -> fmt::Result {
                out.write_str("the properties of a rule")
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut own = Vec::new();
                while let Some(name) = map.next_key::<Text>()? {
                    match Property::named(&name) {
                        Some(property) => own.push((property, map.next_value()?)),
                        None => {
                            map.next_value::<IgnoredAny>()?;
                        }
                    }
                }
                Ok(Declarations(own))
            }
        }

        input.deserialize_map(Known(PhantomData))
    }
}

impl StyleSheet {
    /// A sheet karasu ships. Its values are not checked, so what they were written as is
    /// left out.
    pub fn shipped(parsed: &StyleParse, sheet_id: &str) -> Self {
        Self::of(parsed, Some(sheet_id), |_, _| true)
    }

    /// A sheet of the author's. Its values are checked here, so what they were written as
    /// is left out, too.
    pub fn authored(parsed: &StyleParse) -> Self {
        Self::of(parsed, None, |set, property| {
            let mut nodes = set.value_nodes.0.iter();
            let node = nodes.find(|(name, _)| Property::named(name) == Some(property));
            node.is_some_and(|(_, node)| property.accepts(node))
        })
    }

    fn of(
        parsed: &StyleParse,
        sheet_id: Option<&str>,
        is_valid: impl Fn(&RuleSet, Property) -> bool,
    ) -> Self {
        let properties_of = |set: &RuleSet| {
            let own = set.properties.0.iter();
            let known = own.filter_map(|(name, text)| Some((Property::named(name)?, text)));
            let valid = known.filter(|(property, _)| is_valid(set, *property));
            Declarations(valid.map(|(name, text)| (name, text.clone())).collect())
        };
        let rules = parsed.rule_sets.iter().flat_map(|set| {
            let rules = set.selectors.iter().zip(&set.specificities);
            rules.map(|(selector, &specificity)| StyleRule {
                selector: selector.to_static(),
                specificity: specificity as f64,
                sheet_id: sheet_id.map(String::from),
                properties: properties_of(set),
                value_nodes: None,
            })
        });
        Self {
            rules: rules.collect(),
        }
    }
}

pub const BUILTIN_SHEET_ID: &str = "<builtin>";
pub const ICON_THEME_SHEET_ID: &str = "<icon-theme>";

/// A rule among those of all sheets.
#[derive(Debug)]
pub struct FlatRule<'a> {
    pub selector: &'a StyleSelector<'static>,
    pub specificity: f64,
    /// Whether karasu ships it and no author wrote it.
    pub is_shipped: bool,
    declarations: Vec<(Property, &'a str)>,
}

/// The rules of all sheets in the order they are declared, without those for a tag or an
/// annotation karasu does not know, and without the author's values that are none. The
/// sheets karasu ships are not checked.
pub fn flatten_sheets_in_cascade_order<'a>(
    sheets: impl IntoIterator<Item = &'a StyleSheet>,
) -> Vec<FlatRule<'a>> {
    let rules = sheets.into_iter().flat_map(|sheet| &sheet.rules);
    let known = rules.filter(|StyleRule { selector, .. }| {
        selector.tags.iter().all(|tag| is_tool_tag(tag))
            && selector
                .annotations
                .iter()
                .all(|own| is_tool_annotation(own))
    });
    known.map(StyleRule::flat).collect()
}

impl StyleRule {
    fn flat(&self) -> FlatRule<'_> {
        let is_shipped = matches!(
            self.sheet_id.as_deref(),
            Some(BUILTIN_SHEET_ID | ICON_THEME_SHEET_ID)
        );
        let written = self.value_nodes.as_ref().filter(|_| !is_shipped);
        let is_valid = |property: Property| {
            written.is_none_or(|nodes| {
                let node = nodes.get(property);
                node.is_some_and(|node| property.accepts(node))
            })
        };
        let own = self.properties.0.iter();
        let valid = own.filter(|(property, _)| is_valid(*property));
        FlatRule {
            selector: &self.selector,
            specificity: self.specificity,
            is_shipped,
            declarations: valid.map(|(name, text)| (*name, text.as_str())).collect(),
        }
    }
}

/// What several rules set together, as the author wrote it.
pub struct Merged<'a>([Option<&'a str>; PROPERTY_COUNT]);

impl<'a> Merged<'a> {
    pub fn get(&self, property: Property) -> Option<&'a str> {
        self.0[property as usize]
    }

    /// The value, unless it is empty.
    pub fn text(&self, property: Property) -> Option<&'a str> {
        self.get(property).filter(|text| !text.is_empty())
    }
}

/// Each property from the strongest of `rules` that sets it, and from the last of equally
/// strong ones. The rules come in the order they are declared, or sorted by their strength.
pub fn merge_in_cascade_order<'a: 'r, 'r>(
    rules: impl Iterator<Item = &'r FlatRule<'a>>,
) -> Merged<'a> {
    let mut rules: Vec<&FlatRule> = rules.collect();
    rules.sort_by(|a, b| a.specificity.total_cmp(&b.specificity));
    let mut merged = Merged([None; PROPERTY_COUNT]);
    for &(property, text) in rules.iter().flat_map(|rule| &rule.declarations) {
        merged.0[property as usize] = Some(text);
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn sheet(id: &str, rules: &[(f64, &str, Value)]) -> StyleSheet {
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

    fn background(sheets: &[StyleSheet]) -> Option<String> {
        let rules = flatten_sheets_in_cascade_order(sheets);
        let merged = merge_in_cascade_order(rules.iter());
        merged.get(Property::BackgroundColor).map(String::from)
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

    #[test]
    fn a_sheet_of_the_author_has_only_values_a_property_takes() {
        use crate::parser::style::parse;
        let source = "a { background-color: #fff; border-width: red; none: 1px; }";
        let own = |shipped: bool| {
            let sheet = parse(source, None, |parsed| match shipped {
                true => StyleSheet::shipped(parsed, "own"),
                false => StyleSheet::authored(parsed),
            });
            sheet.rules[0].properties.0.len()
        };
        assert_eq!((own(true), own(false)), (2, 1));
    }
}
