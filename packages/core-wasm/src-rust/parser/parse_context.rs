//! The parser's primitives (`parse-context.ts` and the private half of `parser.ts`).

use std::borrow::Cow;

use crate::ast::SourceRange;
use crate::diagnostic::{Diagnostic, Params, Severity};
use crate::tokens::{SourceLocation, Token, TokenType};

/// How many blocks may stand inside each other. With Node's default stack
/// the module gets to about 2,000 when it is called from the top; where the
/// caller left less, the host throws before this and the loader starts over. The
/// TypeScript parser has no limit of its own: its stack ends somewhere between
/// 900 and 5,000 levels, by construct and by how warm the engine is.
pub const MAX_DEPTH: usize = 1500;

/// What is read past the last token, which happens where a reader consumes the
/// end-of-file token itself.
pub(super) static PAST_THE_END: Token<'static> = Token {
    kind: TokenType::Eof,
    value: Cow::Borrowed(""),
    loc: SourceLocation {
        line: 0,
        column: 0,
        offset: 0,
    },
    end: None,
    leading_trivia: None,
    two_way: false,
};

/// Whether a link's URL may be opened. The host answers: the check is a
/// security boundary, and stays in `link-url.ts` alone.
pub type LinkCheck = fn(&str) -> bool;

pub struct ParseContext<'t> {
    tokens: &'t [Token<'t>],
    pos: usize,
    diagnostics: Vec<Diagnostic<'t>>,
    file: Option<&'t str>,
    pub is_safe_link_url: LinkCheck,
    depth: usize,
    too_deep: bool,
}

impl<'t> ParseContext<'t> {
    pub fn new(
        tokens: &'t [Token<'t>],
        file: Option<&'t str>,
        is_safe_link_url: LinkCheck,
    ) -> Self {
        Self {
            tokens,
            pos: 0,
            diagnostics: Vec::new(),
            file,
            is_safe_link_url,
            depth: 0,
            too_deep: false,
        }
    }

    pub fn into_diagnostics(self) -> Vec<Diagnostic<'t>> {
        self.diagnostics
    }

    /// Whether the source nests deeper than [`MAX_DEPTH`]. The parse is then cut short.
    pub fn is_too_deep(&self) -> bool {
        self.too_deep
    }

    /// Runs a parsing function that can reach itself. Past the limit it is run
    /// at the end of the source, where it returns without going deeper.
    pub fn nested<T>(&mut self, parse: impl FnOnce(&mut Self) -> T) -> T {
        if self.depth == MAX_DEPTH {
            self.too_deep = true;
            self.pos = self.tokens.len();
        }
        self.depth += 1;
        let result = parse(self);
        self.depth -= 1;
        result
    }

    pub fn peek(&self) -> &'t Token<'t> {
        self.peek_at(0)
    }

    pub fn peek_at(&self, ahead: usize) -> &'t Token<'t> {
        self.tokens.get(self.pos + ahead).unwrap_or(&PAST_THE_END)
    }

    pub fn at(&self, kind: TokenType) -> bool {
        self.peek().kind == kind
    }

    /// At the brace that closes a block, or where the source ends without it.
    pub fn at_block_end(&self) -> bool {
        matches!(self.peek().kind, TokenType::RightBrace | TokenType::Eof)
    }

    pub fn advance(&mut self) -> &'t Token<'t> {
        let token = self.peek();
        self.pos += 1;
        token
    }

    /// The token consumed last.
    pub fn previous(&self) -> Option<&'t Token<'t>> {
        self.tokens.get(self.pos.checked_sub(1)?)
    }

    /// Consumes a token of `kind`, or reports the one that is there and leaves it.
    pub fn expect(&mut self, kind: TokenType) -> &'t Token<'t> {
        let token = self.peek();
        if token.kind != kind {
            self.error(
                "token-type-mismatch",
                crate::diagnostic::params![
                    "expected" => kind,
                    "got" => token.kind,
                    "value" => token.text(),
                ],
            );
            return token;
        }
        self.advance()
    }

    pub fn eat(&mut self, kind: TokenType) -> bool {
        let found = self.at(kind);
        if found {
            self.advance();
        }
        found
    }

    /// Reports an error at the next token.
    pub fn error(&mut self, code: &'static str, params: Params<'t>) {
        let loc = self.range(self.peek().loc, None);
        self.report(Severity::Error, code, params, loc);
    }

    pub fn report(
        &mut self,
        severity: Severity,
        code: &'static str,
        params: Params<'t>,
        loc: SourceRange<'t>,
    ) {
        self.diagnostics
            .push(Diagnostic::new(severity, code, params, loc));
    }

    /// Without an end the range is the point `start`.
    pub fn range(&self, start: SourceLocation, end: Option<SourceLocation>) -> SourceRange<'t> {
        SourceRange {
            start,
            end: end.unwrap_or(start),
            file: self.file,
        }
    }

    /// Runs `parse` and drops what it reported.
    pub fn discard_diagnostics<T>(&mut self, parse: impl FnOnce(&mut Self) -> T) -> T {
        let before = self.diagnostics.len();
        let result = parse(self);
        self.diagnostics.truncate(before);
        result
    }
}
