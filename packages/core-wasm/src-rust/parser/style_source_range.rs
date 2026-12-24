//! Where tokens stand (`packages/core/src/parser/style-source-range.ts`).

use crate::ast::Text;
use crate::tokens::{SourceLocation, Token, TokenType};

/// What the parser reads as one token: a token, or two joined (`-` + `apple`)
/// or one without its first character (`#face` read as an id).
#[derive(Clone, Debug)]
pub struct Word<'t> {
    pub kind: TokenType,
    pub value: Text<'t>,
    pub start: SourceLocation,
    pub end: SourceLocation,
}

impl<'t> From<&'t Token<'t>> for Word<'t> {
    fn from(token: &'t Token<'t>) -> Self {
        Self {
            kind: token.kind,
            value: token.text(),
            start: token.loc,
            end: token_end(token),
        }
    }
}

impl<'t> Word<'t> {
    /// `mark` and `next`, which follows it with no space, as one identifier.
    pub fn joined(mark: &Token<'_>, next: &'t Token<'t>) -> Self {
        Self {
            value: format!("{}{}", mark.value, next.value).into(),
            start: mark.loc,
            ..Self::from(next)
        }
    }
}

/// Where a token ends. Only a string literal records it; the value of any other
/// token is its source text, which holds no line feed.
pub fn token_end(token: &Token<'_>) -> SourceLocation {
    token.end.unwrap_or_else(|| {
        let units: u32 = token.value.chars().map(|ch| ch.len_utf16() as u32).sum();
        SourceLocation {
            line: token.loc.line,
            column: token.loc.column + units,
            offset: token.loc.offset + units,
        }
    })
}

/// Whether `next` is an identifier right after `mark`, a token of one character.
pub fn is_adjacent_identifier(mark: &Token<'_>, next: &Token<'_>) -> bool {
    next.kind == TokenType::Identifier && next.loc.offset == mark.loc.offset + 1
}
