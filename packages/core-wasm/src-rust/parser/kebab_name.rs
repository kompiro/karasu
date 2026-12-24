//! `packages/core/src/parser/kebab-name.ts`

use super::parse_context::ParseContext;
use crate::ast::Text;
use crate::lexer::keywords::is_keyword_type;
use crate::tokens::{Token, TokenType};

/// Puts a kebab-case name back together from `first` and the tokens after it:
/// the `.krs` lexer reads each `-` as a token of its own. Returns the name and
/// its last token.
pub fn stitch_kebab_tail<'t>(
    ctx: &mut ParseContext<'t>,
    first: &'t Token<'t>,
) -> (Text<'t>, &'t Token<'t>) {
    let mut name = first.text();
    let mut end = first;
    while ctx.at(TokenType::Identifier) && ctx.peek().value == "-" && is_word(ctx.peek_at(1)) {
        ctx.advance();
        end = ctx.advance();
        let name = name.to_mut();
        name.push('-');
        name.push_str(&end.value);
    }
    (name, end)
}

/// Whether a token can stand after a `-` in a name: any word, keywords, words
/// starting with a digit and unknown characters included.
fn is_word(token: &Token<'_>) -> bool {
    match token.kind {
        TokenType::Identifier => token.value != "-" && token.value != "--",
        TokenType::Number | TokenType::Unknown => true,
        kind => is_keyword_type(kind),
    }
}
