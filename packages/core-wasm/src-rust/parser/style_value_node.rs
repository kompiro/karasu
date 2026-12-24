//! The structured form of a value (`packages/core/src/parser/style-value-node.ts`).

use super::style_source_range::{Word, is_adjacent_identifier};
use crate::ast::{SourceRange, Text};
use crate::style_ast::ValueNode;
use crate::tokens::{Token, TokenType};

/// A color, a number, a number with a unit, or a plain word. The style lexer
/// reads all of them as identifiers.
pub fn classify_ident_atom<'t>(value: Text<'t>, loc: SourceRange<'t>) -> ValueNode<'t> {
    if value.starts_with('#') {
        return ValueNode::Hex { value, loc };
    }
    let Some((number, unit_at)) = read_number(&value) else {
        return ValueNode::Ident { value, loc };
    };
    let (raw, unit) = match value {
        Text::Borrowed(text) => {
            let (raw, unit) = text.split_at(unit_at);
            (raw.into(), unit.into())
        }
        Text::Owned(mut raw) => {
            let unit = raw.split_off(unit_at);
            (raw.into(), Text::Owned(unit))
        }
    };
    if unit.is_empty() {
        return ValueNode::Number {
            value: number,
            raw,
            loc,
        };
    }
    ValueNode::Length {
        value: number,
        unit,
        raw,
        loc,
    }
}

/// The number at the start of `text` and where its unit starts, when `text` is
/// a number and a unit of letters and `%`. `5.` and `1e3` are not: a number
/// has no exponent here, and a digit after its dot.
fn read_number(text: &str) -> Option<(f64, usize)> {
    let digits = |from: usize| {
        let count = text.as_bytes()[from..]
            .iter()
            .take_while(|b| b.is_ascii_digit());
        from + count.count()
    };
    let start = usize::from(text.starts_with('-'));
    let mut end = digits(start);
    if text[end..].starts_with('.') {
        let fraction = digits(end + 1);
        if fraction == end + 1 {
            return None;
        }
        end = fraction;
    }
    let is_unit = text[end..]
        .bytes()
        .all(|b| b.is_ascii_alphabetic() || b == b'%');
    if end == start || !is_unit {
        return None;
    }
    Some((text[..end].parse().ok()?, end))
}

/// The word that `dash` and `next` spell when `dash` is a `-` right before an
/// identifier (`-apple-system`).
pub fn dashed_identifier<'t>(dash: &Token<'_>, next: &'t Token<'t>) -> Option<Word<'t>> {
    let is_dashed = dash.kind == TokenType::Unknown
        && dash.value == "-"
        && is_adjacent_identifier(dash, next)
        && !next.value.starts_with('#');
    is_dashed.then(|| Word::joined(dash, next))
}

/// The node of a value from its comma-separated items, none of which is empty.
pub fn build_value_node(items: Vec<Vec<ValueNode<'_>>>) -> Option<ValueNode<'_>> {
    let items = items
        .into_iter()
        .map(|atoms| one_or(atoms, |items, loc| ValueNode::Sequence { items, loc }))
        .collect::<Option<_>>()?;
    one_or(items, |items, loc| ValueNode::List { items, loc })
}

/// The only node, or `group` of several and the range they span.
fn one_or<'t>(
    mut nodes: Vec<ValueNode<'t>>,
    group: impl FnOnce(Vec<ValueNode<'t>>, SourceRange<'t>) -> ValueNode<'t>,
) -> Option<ValueNode<'t>> {
    let last = nodes.pop()?;
    let Some(first) = nodes.first() else {
        return Some(last);
    };
    let loc = SourceRange {
        end: last.loc().end,
        ..first.loc()
    };
    nodes.push(last);
    Some(group(nodes, loc))
}

#[cfg(test)]
mod tests {
    use super::read_number;

    #[test]
    fn a_number_is_read_as_javascript_reads_it() {
        assert_eq!(read_number("007"), Some((7.0, 3)));
        assert_eq!(read_number("-.5px"), Some((-0.5, 3)));
        assert_eq!(
            read_number("9007199254740993"),
            Some((9007199254740992.0, 16))
        );
        assert!(read_number("-0").is_some_and(|(n, _)| n == 0.0 && n.is_sign_negative()));
        assert_eq!(read_number(&"9".repeat(400)), Some((f64::INFINITY, 400)));
        for word in ["5.", "1e3", "1.2.3", "px", "-", ".", "", "5é", "2-3"] {
            assert_eq!(read_number(word), None, "{word}");
        }
    }
}
