//! Reads a source character by character and knows the position in the units
//! the TypeScript lexers count.

use std::str::Chars;

use super::char_classes::word_part;
use crate::tokens::SourceLocation;

#[derive(Clone)]
pub struct Cursor<'a> {
    chars: Chars<'a>,
    loc: SourceLocation,
}

impl<'a> Cursor<'a> {
    pub fn new(source: &'a str) -> Self {
        Self {
            chars: source.chars(),
            loc: SourceLocation {
                line: 1,
                column: 1,
                offset: 0,
            },
        }
    }

    pub fn loc(&self) -> SourceLocation {
        self.loc
    }

    /// The source from the cursor on.
    pub fn rest(&self) -> &'a str {
        self.chars.as_str()
    }

    pub fn starts_with(&self, text: &str) -> bool {
        self.rest().starts_with(text)
    }

    pub fn peek(&self) -> Option<char> {
        self.chars.clone().next()
    }

    /// Consumes one character. Only `\n` starts a line; a character outside the
    /// BMP is two UTF-16 units.
    pub fn advance(&mut self) -> Option<char> {
        let ch = self.chars.next()?;
        let units = if u32::from(ch) > 0xFFFF { 2 } else { 1 };
        self.loc.offset += units;
        if ch == '\n' {
            self.loc.line += 1;
            self.loc.column = 1;
        } else {
            self.loc.column += units;
        }
        Some(ch)
    }

    pub fn advance_by(&mut self, count: usize) {
        for _ in 0..count {
            self.advance();
        }
    }

    pub fn advance_while(&mut self, test: impl Fn(char) -> bool) {
        while self.peek().is_some_and(&test) {
            self.advance();
        }
    }

    /// Consumes `text` if the source goes on with it.
    pub fn eat(&mut self, text: &str) -> bool {
        let found = self.starts_with(text);
        if found {
            self.advance_by(text.chars().count());
        }
        found
    }

    /// What was consumed since [`rest`](Self::rest) returned `before`.
    pub fn since(&self, before: &'a str) -> &'a str {
        &before[..before.len() - self.rest().len()]
    }

    /// Consumes one character of any kind and the word characters after it.
    /// Every word-shaped token ends where this stops.
    pub fn word(&mut self) -> &'a str {
        let before = self.rest();
        let mut prev = self.advance();
        while word_part(self.rest(), prev).is_some() {
            prev = self.advance();
        }
        self.since(before)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_utf16_units_and_starts_a_line_only_at_a_line_feed() {
        let mut cursor = Cursor::new("鴉🐦\r\n\u{2028}x");
        let mut seen = Vec::new();
        while cursor.advance().is_some() {
            let SourceLocation {
                line,
                column,
                offset,
            } = cursor.loc();
            seen.push((line, column, offset));
        }
        assert_eq!(
            seen,
            [
                (1, 2, 1),
                (1, 4, 3),
                (1, 5, 4),
                (2, 1, 5),
                (2, 2, 6),
                (2, 3, 7)
            ]
        );
    }
}
