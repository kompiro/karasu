//! Edge endpoints as `.krs.style` writes them
//! (`packages/core/src/style/edge-endpoint-literal.ts`).

use crate::formatter::quote_id::push_quoted_id;
use crate::lexer::char_classes::is_bare_word;
use crate::lexer::style::tokenize;
use crate::tokens::TokenType;

/// `<from><arrow><to>`, the base form of an edge's canonical id.
pub fn edge_base_form(from: &str, arrow: &str, to: &str) -> String {
    let mut out = String::with_capacity(from.len() + arrow.len() + to.len());
    push_style_endpoint(&mut out, from);
    out.push_str(arrow);
    push_style_endpoint(&mut out, to);
    out
}

/// Appends `endpoint` so that the style lexer reads it back as the same value:
/// bare when it is one identifier, as a string literal otherwise.
fn push_style_endpoint(out: &mut String, endpoint: &str) {
    if is_style_identifier(endpoint) {
        out.push_str(endpoint);
    } else {
        push_quoted_id(out, endpoint);
    }
}

/// An arrow after a last `-` would swallow it, and a first `#` reads as a color.
fn is_style_identifier(endpoint: &str) -> bool {
    if is_bare_word(endpoint) {
        return true;
    }
    if endpoint.ends_with('-') || endpoint.starts_with('#') {
        return false;
    }
    match tokenize(endpoint).as_slice() {
        [only, _eof] => only.kind == TokenType::Identifier && only.value == endpoint,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::edge_base_form;

    #[test]
    fn an_endpoint_is_quoted_unless_it_is_one_identifier() {
        assert_eq!(edge_base_form("A.B", "->", "3d-x"), "A.B->3d-x");
        assert_eq!(edge_base_form("a b", "-->", "a-"), r#""a b"-->"a-""#);
        assert_eq!(edge_base_form("#abc", "->", ""), r##""#abc"->"""##);
        assert_eq!(edge_base_form("a\"\\", "->", " a"), r#""a\"\\"->" a""#);
    }
}
