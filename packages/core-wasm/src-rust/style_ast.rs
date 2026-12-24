//! The `.krs.style` sheet (`packages/core/src/types/style.ts` and `value-node.ts`).

use serde::{Serialize, Serializer};

use crate::ast::{SourceRange, Text};
use crate::diagnostic::Diagnostic;
use crate::tokens::Trivia;

/// `StyleParser.parse`'s answer. The host turns each set into one rule per selector.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StyleParse<'t> {
    pub rule_sets: Vec<RuleSet<'t>>,
    /// What follows the last rule.
    pub trailing_trivia: Vec<Trivia<'t>>,
    pub diagnostics: Vec<Diagnostic<'t>>,
}

/// `a, b { ... }`: what its rules have in common, held once.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleSet<'t> {
    pub selectors: Vec<StyleSelector<'t>>,
    /// Of each selector.
    pub specificities: Vec<usize>,
    pub loc: SourceRange<'t>,
    pub properties: Record<'t, String>,
    pub value_nodes: Record<'t, ValueNode<'t>>,
    pub declaration_locs: Record<'t, SourceRange<'t>>,
    /// Belongs to the first rule only, like `leading_trivia`.
    pub declaration_trivia: Record<'t, DeclarationTrivia<'t>>,
    pub leading_trivia: Vec<Trivia<'t>>,
    /// Belongs to the last rule only.
    pub trailing_trivia: Vec<Trivia<'t>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StyleSelector<'t> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node_type: Option<Text<'t>>,
    pub tags: Vec<Text<'t>>,
    pub annotations: Vec<Text<'t>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<Text<'t>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub edge_id: Option<Text<'t>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boundary_id: Option<Text<'t>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub edge_from: Option<Text<'t>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub edge_to: Option<Text<'t>>,
    pub facets: Vec<Text<'t>>,
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Default, Serialize)]
pub struct DeclarationTrivia<'t> {
    pub leading: Vec<Trivia<'t>>,
    pub trailing: Vec<Trivia<'t>>,
}

/// An object keyed by property names, in the order they were first set. The
/// host's `JSON.parse` moves integer-like names to the front, as setting them
/// one by one does.
#[derive(Debug)]
pub struct Record<'t, V>(pub Vec<(&'t str, V)>);

impl<V: Serialize> Serialize for Record<'_, V> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        // Setting `__proto__` on a JavaScript object adds no property to it,
        // while `JSON.parse` would.
        let own = self.0.iter().filter(|(name, _)| *name != "__proto__");
        serializer.collect_map(own.map(|(name, value)| (name, value)))
    }
}

/// A property's value. A number past the range of `f64` is infinite, which JSON
/// writes as `null`; the host puts the infinity back.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ValueNode<'t> {
    Ident {
        value: Text<'t>,
        loc: SourceRange<'t>,
    },
    Hex {
        value: Text<'t>,
        loc: SourceRange<'t>,
    },
    Number {
        value: f64,
        raw: Text<'t>,
        loc: SourceRange<'t>,
    },
    /// `raw` is the number without the unit.
    Length {
        value: f64,
        unit: Text<'t>,
        raw: Text<'t>,
        loc: SourceRange<'t>,
    },
    String {
        value: Text<'t>,
        loc: SourceRange<'t>,
    },
    Function {
        name: Text<'t>,
        #[serde(rename = "argRaw")]
        arg_raw: String,
        loc: SourceRange<'t>,
    },
    /// Items separated by commas.
    List {
        items: Vec<ValueNode<'t>>,
        loc: SourceRange<'t>,
    },
    /// Two atoms or more separated by spaces.
    Sequence {
        items: Vec<ValueNode<'t>>,
        loc: SourceRange<'t>,
    },
}

impl<'t> ValueNode<'t> {
    pub fn loc(&self) -> SourceRange<'t> {
        match self {
            Self::Ident { loc, .. }
            | Self::Hex { loc, .. }
            | Self::Number { loc, .. }
            | Self::Length { loc, .. }
            | Self::String { loc, .. }
            | Self::Function { loc, .. }
            | Self::List { loc, .. }
            | Self::Sequence { loc, .. } => *loc,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Record;

    #[test]
    fn a_record_has_no_property_named_proto() {
        let record = Record(vec![("b", 1), ("__proto__", 2), ("a", 3)]);
        assert_eq!(serde_json::to_string(&record).unwrap(), r#"{"b":1,"a":3}"#);
    }
}
