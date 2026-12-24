//! The `.krs` lexer (`packages/core/src/lexer/lexer.ts`).

use super::char_classes::{is_digit, is_ident_start, is_js_space, is_whitespace, word_part};
use super::cursor::Cursor;
use super::keywords::keyword;
use crate::tokens::{SourceLocation, Token, TokenType};

/// The tokens the parser reads; comments are dropped.
pub fn tokenize(source: &str) -> Vec<Token<'_>> {
    read_all(source, false)
}

/// The same tokens with the comments among them, for the formatter.
pub fn tokenize_with_comments(source: &str) -> Vec<Token<'_>> {
    read_all(source, true)
}

fn read_all(source: &str, keep_comments: bool) -> Vec<Token<'_>> {
    let mut cursor = Cursor::new(source);
    let mut tokens = Vec::new();
    loop {
        cursor.advance_while(is_whitespace);
        let Some(ch) = cursor.peek() else { break };
        let comment = read_comment(&mut cursor);
        let is_comment = comment.is_some();
        let token = comment.or_else(|| read_token(&mut cursor, ch));
        if let Some(mut token) = token
            && (keep_comments || !is_comment)
        {
            token.end = Some(cursor.loc());
            tokens.push(token);
        }
    }
    tokens.push(Token::new(TokenType::Eof, "", cursor.loc()));
    tokens
}

/// Reads the comment at the cursor, if there is one. A block comment that is
/// not closed runs to the end of the source.
fn read_comment<'a>(cursor: &mut Cursor<'a>) -> Option<Token<'a>> {
    let loc = cursor.loc();
    let (kind, text) = if cursor.eat("//") {
        let before = cursor.rest();
        cursor.advance_while(|ch| ch != '\n');
        (TokenType::LineComment, cursor.since(before))
    } else if cursor.eat("/*") {
        let before = cursor.rest();
        while !cursor.starts_with("*/") && cursor.advance().is_some() {}
        let text = cursor.since(before);
        cursor.eat("*/");
        (TokenType::BlockComment, text)
    } else {
        return None;
    };
    Some(Token::new(kind, text.trim_matches(is_js_space), loc))
}

/// Reads the token that starts with `ch`, the character at the cursor. `None`
/// means the character was dropped: the parser never learns it was there.
fn read_token<'a>(cursor: &mut Cursor<'a>, ch: char) -> Option<Token<'a>> {
    let loc = cursor.loc();
    let punctuation = match ch {
        '{' => TokenType::LeftBrace,
        '}' => TokenType::RightBrace,
        '[' => TokenType::LeftBracket,
        ']' => TokenType::RightBracket,
        '(' => TokenType::LeftParen,
        ')' => TokenType::RightParen,
        ',' => TokenType::Comma,
        ':' => TokenType::Colon,
        '.' => TokenType::Dot,
        '"' if cursor.eat("\"\"\"") => return Some(read_triple_quote(cursor, loc)),
        '"' => return Some(read_string(cursor, loc)),
        '-' => {
            let (kind, value) = read_arrow(cursor);
            return Some(Token::new(kind, value, loc));
        }
        '<' => return read_two_way_arrow(cursor, loc),
        '@' => return Some(read_at(cursor, loc)),
        // `#2563EB` or `#NodeId`; the parser tells them apart by the value.
        '#' => return Some(Token::new(TokenType::Identifier, cursor.word(), loc)),
        _ => return read_word(cursor, ch, loc),
    };
    let before = cursor.rest();
    cursor.advance();
    Some(Token::new(punctuation, cursor.since(before), loc))
}

fn read_word<'a>(cursor: &mut Cursor<'a>, ch: char, loc: SourceLocation) -> Option<Token<'a>> {
    if is_ident_start(ch) {
        let word = cursor.word();
        let kind = keyword(word).unwrap_or(TokenType::Identifier);
        return Some(Token::new(kind, word, loc));
    }
    if is_digit(ch) {
        return Some(Token::new(TokenType::Number, cursor.word(), loc));
    }
    if !ch.is_ascii() {
        return Some(Token::new(TokenType::Unknown, cursor.word(), loc));
    }
    cursor.advance();
    None
}

/// Reads `"..."`, which may span lines and may lack its closing quote. `\n` is
/// a line feed; a backslash before any other character is dropped.
pub(super) fn read_string<'a>(cursor: &mut Cursor<'a>, loc: SourceLocation) -> Token<'a> {
    cursor.eat("\"");
    let mut value = String::new();
    while let Some(ch) = cursor.advance() {
        match ch {
            '"' => break,
            '\\' => match cursor.advance() {
                Some('n') => value.push('\n'),
                Some(escaped) => value.push(escaped),
                None => {}
            },
            _ => value.push(ch),
        }
    }
    Token::new(TokenType::StringLiteral, value, loc)
}

/// Reads the rest of a `"""` string, the opening quotes already consumed.
fn read_triple_quote<'a>(cursor: &mut Cursor<'a>, loc: SourceLocation) -> Token<'a> {
    if !cursor.eat("\n") {
        cursor.eat("\r\n");
    }
    let before = cursor.rest();
    while !cursor.starts_with("\"\"\"") && cursor.advance().is_some() {}
    let raw = cursor.since(before);
    cursor.eat("\"\"\"");
    Token::new(TokenType::TripleQuote, dedent(raw), loc)
}

/// Removes the last line's indentation from every line that starts with it,
/// and the last line itself when it holds nothing else.
fn dedent(raw: &str) -> String {
    let mut lines: Vec<&str> = raw.split('\n').collect();
    let last = lines.last().copied().unwrap_or_default();
    let text = last.trim_start_matches(is_js_space);
    let indent = &last[..last.len() - text.len()];
    if text.is_empty() {
        lines.pop();
    }
    for line in &mut lines {
        *line = line.strip_prefix(indent).unwrap_or(line);
    }
    lines.join("\n")
}

/// Reads `->` or `-->`. A `-` or `--` that starts no arrow is an Identifier.
fn read_arrow(cursor: &mut Cursor<'_>) -> (TokenType, &'static str) {
    if cursor.eat("-->") {
        (TokenType::DashedArrow, "-->")
    } else if cursor.eat("--") {
        (TokenType::Identifier, "--")
    } else if cursor.eat("->") {
        (TokenType::Arrow, "->")
    } else {
        cursor.eat("-");
        (TokenType::Identifier, "-")
    }
}

/// Reads `<->` or `<-->` as one token, so the parser can refuse it. Any other
/// `<` is dropped.
fn read_two_way_arrow<'a>(cursor: &mut Cursor<'a>, loc: SourceLocation) -> Option<Token<'a>> {
    let before = cursor.rest();
    let two_way = cursor.starts_with("<->") || cursor.starts_with("<-->");
    cursor.advance();
    if !two_way {
        return None;
    }
    let (kind, _) = read_arrow(cursor);
    let mut token = Token::new(kind, cursor.since(before), loc);
    token.two_way = true;
    Some(token)
}

/// Reads `@import` when that is the whole word, or `@` alone.
fn read_at<'a>(cursor: &mut Cursor<'a>, loc: SourceLocation) -> Token<'a> {
    cursor.advance();
    let mut ahead = cursor.clone();
    if ahead.eat("import") && word_part(ahead.rest(), Some('t')).is_none() {
        *cursor = ahead;
        return Token::new(TokenType::AtImport, "@import", loc);
    }
    Token::new(TokenType::At, "@", loc)
}

#[cfg(test)]
mod tests {
    use super::*;
    use TokenType::*;

    fn read(source: &str) -> Vec<(TokenType, String)> {
        without_eof(tokenize(source))
    }

    fn without_eof(mut tokens: Vec<Token<'_>>) -> Vec<(TokenType, String)> {
        assert_eq!(tokens.pop().map(|token| token.kind), Some(Eof));
        tokens
            .into_iter()
            .map(|token| (token.kind, token.value.into_owned()))
            .collect()
    }

    fn one(source: &str) -> (TokenType, String) {
        let mut tokens = read(source);
        assert_eq!(tokens.len(), 1, "{source:?} is {tokens:?}");
        tokens.remove(0)
    }

    fn at(line: u32, column: u32, offset: u32) -> SourceLocation {
        SourceLocation {
            line,
            column,
            offset,
        }
    }

    #[test]
    fn positions_count_utf16_units() {
        let tokens = tokenize("\"🐦\" 𠮷 x");
        let spans: Vec<_> = tokens.iter().map(|t| (t.loc, t.end)).collect();
        assert_eq!(
            spans,
            [
                (at(1, 1, 0), Some(at(1, 5, 4))),
                (at(1, 6, 5), Some(at(1, 8, 7))),
                (at(1, 9, 8), Some(at(1, 10, 9))),
                (at(1, 10, 9), None),
            ]
        );
    }

    #[test]
    fn a_carriage_return_is_a_column_and_not_a_line() {
        let tokens = tokenize("a\r\nb\rc");
        let starts: Vec<_> = tokens.iter().map(|t| t.loc).collect();
        assert_eq!(starts, [at(1, 1, 0), at(2, 1, 3), at(2, 3, 5), at(2, 4, 6)]);
    }

    #[test]
    fn a_character_no_token_takes_keeps_its_word_when_it_is_not_ascii() {
        assert_eq!(read("😀A"), [(Unknown, "😀A".into())]);
        assert_eq!(read("$A = ;"), [(Identifier, "A".into())]);
        assert_eq!(
            read("A\u{200C}"),
            [(Identifier, "A".into()), (Unknown, "\u{200C}".into())]
        );
    }

    #[test]
    fn a_word_starting_with_any_digit_is_a_number() {
        assert_eq!(one("2026abc"), (Number, "2026abc".into()));
        assert_eq!(one("٣"), (Number, "٣".into()));
        assert_eq!(one("#2563EB"), (Identifier, "#2563EB".into()));
    }

    #[test]
    fn a_string_that_is_not_closed_runs_to_the_end() {
        assert_eq!(one("\"a\n}"), (StringLiteral, "a\n}".into()));
        assert_eq!(one("\"a\\"), (StringLiteral, "a".into()));
        assert_eq!(one("\"\"\"\n  a\n  b"), (TripleQuote, "a\nb".into()));
    }

    #[test]
    fn a_backslash_is_dropped_before_all_but_n() {
        assert_eq!(one(r#""\n\t\"\\\🐦""#), (StringLiteral, "\nt\"\\🐦".into()));
    }

    #[test]
    fn a_triple_quote_loses_the_indent_of_its_last_line() {
        assert_eq!(
            one("\"\"\"\r\n    a\r\n  b\r\n c\r\n  \"\"\""),
            (TripleQuote, "  a\r\nb\r\n c\r".into())
        );
        // Text before the closing quotes keeps the last line.
        assert_eq!(one("\"\"\"  a\n  b\"\"\""), (TripleQuote, "a\nb".into()));
        assert_eq!(one("\"\"\"\"\"\""), (TripleQuote, String::new()));
        // U+0085 is no indentation to JavaScript's `\s`.
        assert_eq!(
            one("\"\"\"a\n\u{85}\"\"\""),
            (TripleQuote, "a\n\u{85}".into())
        );
    }

    #[test]
    fn comments_are_trimmed_and_may_lack_their_end() {
        assert_eq!(read("// a\n/* b */ /* c"), []);
        assert_eq!(
            without_eof(tokenize_with_comments("//  a \r\nx /*/ b */ /* c\n")),
            [
                (LineComment, "a".into()),
                (Identifier, "x".into()),
                (BlockComment, "/ b".into()),
                (BlockComment, "c".into()),
            ]
        );
    }

    #[test]
    fn a_two_way_arrow_is_one_token_and_a_lone_angle_is_dropped() {
        let token = tokenize("<-->").remove(0);
        assert_eq!((token.kind, &*token.value), (DashedArrow, "<-->"));
        assert!(token.two_way);
        assert_eq!(
            read("<--x"),
            [(Identifier, "--".into()), (Identifier, "x".into())]
        );
        assert_eq!(
            read("<--->"),
            [(Identifier, "--".into()), (Arrow, "->".into())]
        );
    }

    #[test]
    fn at_import_needs_the_whole_word() {
        assert_eq!(one("@import"), (AtImport, "@import".into()));
        assert_eq!(
            read("@imports"),
            [(At, "@".into()), (Identifier, "imports".into())]
        );
        assert_eq!(
            read("@ import"),
            [(At, "@".into()), (Import, "import".into())]
        );
    }

    #[test]
    fn a_field_the_typescript_token_lacks_is_absent() {
        assert_eq!(
            serde_json::to_string(&tokenize("")).unwrap(),
            r#"[{"type":"EOF","value":"","loc":{"line":1,"column":1,"offset":0}}]"#
        );
    }
}
