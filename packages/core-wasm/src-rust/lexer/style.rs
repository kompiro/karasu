//! The `.krs.style` lexer (`packages/core/src/lexer/style-lexer.ts`).

use super::char_classes::{is_ident_part, is_ident_start, is_whitespace, word_part};
use super::cursor::Cursor;
use super::krs::read_string;
use crate::tokens::{SourceLocation, Token, TokenType, Trivia, TriviaKind, TriviaRange};

/// The tokens, each with the comments and blank lines before it.
///
/// What stands before a dropped character is dropped with it.
pub fn tokenize(source: &str) -> Vec<Token<'_>> {
    let mut cursor = Cursor::new(source);
    let mut tokens = Vec::new();
    loop {
        let trivia = collect_trivia(&mut cursor);
        let ended = cursor.peek().is_none();
        let token = if ended {
            Some(Token::new(TokenType::Eof, "", cursor.loc()))
        } else {
            read_token(&mut cursor)
        };
        if let Some(mut token) = token {
            token.leading_trivia = Some(trivia);
            tokens.push(token);
        }
        if ended {
            return tokens;
        }
    }
}

/// Consumes whitespace and comments. Two line feeds or more with nothing but
/// whitespace between them are one `blank-line`.
fn collect_trivia<'a>(cursor: &mut Cursor<'a>) -> Vec<Trivia<'a>> {
    let mut trivia = Vec::new();
    loop {
        let mut line_feeds = 0;
        let mut first = cursor.loc();
        while let Some(ch) = cursor.peek().filter(|&ch| is_whitespace(ch)) {
            if ch == '\n' {
                if line_feeds == 0 {
                    first = cursor.loc();
                }
                line_feeds += 1;
            }
            cursor.advance();
        }
        let start = cursor.loc();
        if line_feeds >= 2 {
            trivia.push(Trivia {
                kind: TriviaKind::BlankLine,
                text: "",
                loc: TriviaRange {
                    start: first,
                    end: start,
                },
            });
        }
        let before = cursor.rest();
        let Some(kind) = skip_comment(cursor) else {
            return trivia;
        };
        trivia.push(Trivia {
            kind,
            text: cursor.since(before),
            loc: TriviaRange {
                start,
                end: cursor.loc(),
            },
        });
    }
}

/// Consumes the comment at the cursor, if there is one. A block comment that is
/// not closed runs to the end of the source.
fn skip_comment(cursor: &mut Cursor<'_>) -> Option<TriviaKind> {
    if cursor.eat("//") {
        cursor.advance_while(|ch| ch != '\n');
        Some(TriviaKind::LineComment)
    } else if cursor.eat("/*") {
        while !cursor.starts_with("*/") && cursor.advance().is_some() {}
        cursor.eat("*/");
        Some(TriviaKind::BlockComment)
    } else {
        None
    }
}

/// Reads the token at the cursor. `None` means a character was dropped: the
/// parser never learns it was there.
fn read_token<'a>(cursor: &mut Cursor<'a>) -> Option<Token<'a>> {
    let loc = cursor.loc();
    let rest = cursor.rest();
    let punctuation = match cursor.peek()? {
        '{' => TokenType::LeftBrace,
        '}' => TokenType::RightBrace,
        '[' => TokenType::LeftBracket,
        ']' => TokenType::RightBracket,
        '(' => TokenType::LeftParen,
        ')' => TokenType::RightParen,
        ',' => TokenType::Comma,
        ':' => TokenType::Colon,
        ';' => TokenType::Semicolon,
        '=' => TokenType::Equals,
        '@' => TokenType::At,
        '#' if is_hex_color(cursor) => {
            cursor.eat("#");
            cursor.advance_while(|ch| ch.is_ascii_hexdigit());
            return Some(Token::new(TokenType::Identifier, cursor.since(rest), loc));
        }
        '#' => TokenType::Hash,
        '"' => {
            let mut token = read_string(cursor, loc);
            token.end = Some(cursor.loc());
            return Some(token);
        }
        ch if is_ident_start(ch) => return Some(read_identifier(cursor, loc)),
        _ if starts_number(rest) => return Some(read_value(cursor, loc)),
        '-' => return Some(read_arrow(cursor, loc)),
        ch if !ch.is_ascii() => {
            return Some(Token::new(TokenType::Unknown, cursor.word(), loc));
        }
        _ => {
            cursor.advance();
            return None;
        }
    };
    cursor.advance();
    Some(Token::new(punctuation, cursor.since(rest), loc))
}

/// Whether a number starts here: `5`, `.5`, `-5` or `-.5`. Only `0` to `9` count.
fn starts_number(rest: &str) -> bool {
    let digits = rest.strip_prefix('-').unwrap_or(rest);
    digits
        .strip_prefix('.')
        .unwrap_or(digits)
        .starts_with(|ch: char| ch.is_ascii_digit())
}

/// Whether the `#` at the cursor starts a color: 3, 4, 6 or 8 hex digits that
/// are the whole word. In `#add-on` and `#Feed.Items` they start an id.
fn is_hex_color(cursor: &Cursor<'_>) -> bool {
    let mut probe = cursor.clone();
    probe.eat("#");
    let word = probe.rest();
    let digits = word.bytes().take_while(u8::is_ascii_hexdigit).count();
    if !matches!(digits, 3 | 4 | 6 | 8) {
        return false;
    }
    read_token(&mut probe);
    probe.since(word).len() == digits
}

/// Reads `->` or `-->`. A `-` or `--` that starts no arrow is an Unknown token,
/// so that the parser refuses it.
fn read_arrow<'a>(cursor: &mut Cursor<'a>, loc: SourceLocation) -> Token<'a> {
    let (kind, value) = if cursor.eat("-->") {
        (TokenType::DashedArrow, "-->")
    } else if cursor.eat("--") {
        (TokenType::Unknown, "--")
    } else if cursor.eat("->") {
        (TokenType::Arrow, "->")
    } else {
        cursor.eat("-");
        (TokenType::Unknown, "-")
    };
    Token::new(kind, value, loc)
}

/// Reads a word with its hyphens and dots (`font-family`, `OrderDB.Orders`). It
/// ends before an arrow, and before a `.` that no word follows.
fn read_identifier<'a>(cursor: &mut Cursor<'a>, loc: SourceLocation) -> Token<'a> {
    read_word(cursor, loc, None, |mark, after| match mark {
        '-' => !after.starts_with('>') && !after.starts_with("->"),
        _ => after.starts_with(is_ident_start),
    })
}

/// Reads a number with its unit (`-1.5px`, `50%`), and the rest of a word that
/// merely starts with a digit (`3d-secure`). The number may hold any dots.
fn read_value<'a>(cursor: &mut Cursor<'a>, loc: SourceLocation) -> Token<'a> {
    let before = cursor.rest();
    cursor.eat("-");
    cursor.advance_while(|ch| ch.is_ascii_digit() || ch == '.');
    cursor.advance_while(|ch| ch.is_ascii_alphabetic() || ch == '%');
    let prev = cursor.since(before).chars().next_back();
    read_word(cursor, loc, prev, |mark, after| {
        mark == '-' && after.starts_with(is_ident_part)
    });
    Token::new(TokenType::Identifier, cursor.since(before), loc)
}

/// Consumes word characters, and each `-` or `.` that `joins` accepts given
/// the text after it. `prev` is the character before the cursor in this word.
fn read_word<'a>(
    cursor: &mut Cursor<'a>,
    loc: SourceLocation,
    mut prev: Option<char>,
    joins: impl Fn(char, &str) -> bool,
) -> Token<'a> {
    let before = cursor.rest();
    loop {
        let rest = cursor.rest();
        let goes_on = match cursor.peek() {
            Some(mark @ ('-' | '.')) => joins(mark, &rest[1..]),
            _ => word_part(rest, prev).is_some(),
        };
        if !goes_on {
            return Token::new(TokenType::Identifier, cursor.since(before), loc);
        }
        prev = cursor.advance();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use TokenType::*;

    fn read(source: &str) -> Vec<(TokenType, String)> {
        let mut tokens = tokenize(source);
        assert_eq!(tokens.pop().map(|token| token.kind), Some(Eof));
        tokens
            .into_iter()
            .map(|token| (token.kind, token.value.into_owned()))
            .collect()
    }

    fn words(source: &str) -> Vec<String> {
        read(source).into_iter().map(|(_, value)| value).collect()
    }

    /// The trivia before each token, as `kind:text@start-end` offsets.
    fn trivia(source: &str) -> Vec<Vec<String>> {
        let show = |t: &Trivia<'_>| {
            let (start, end) = (t.loc.start.offset, t.loc.end.offset);
            format!("{:?}:{}@{start}-{end}", t.kind, t.text)
        };
        tokenize(source)
            .iter()
            .map(|token| token.leading_trivia.iter().flatten().map(show).collect())
            .collect()
    }

    #[test]
    fn a_hex_run_is_a_color_only_as_a_whole_word() {
        assert_eq!(read("#face"), [(Identifier, "#face".into())]);
        for id in [
            "add-on",
            "Feed.Items",
            "123.4",
            "cafe\u{301}",
            "ab",
            "abcde",
        ] {
            assert_eq!(
                read(&format!("#{id}")),
                [(Hash, "#".into()), (Identifier, id.into())]
            );
        }
        assert_eq!(words("#abc->#def"), ["#abc", "->", "#def"]);
        assert_eq!(words("#abc--d"), ["#", "abc--d"]);
    }

    #[test]
    fn a_word_keeps_hyphens_and_dots_but_no_arrow() {
        assert_eq!(
            words("font-family a-->b a->b"),
            ["font-family", "a", "-->", "b", "a", "->", "b"]
        );
        assert_eq!(words("A.B A.1 a-"), ["A.B", "A", ".1", "a-"]);
    }

    #[test]
    fn a_number_keeps_its_sign_and_unit() {
        assert_eq!(
            words("-20px -.5 1.2.3 5. 50% 3d-secure 2- 1->"),
            [
                "-20px",
                "-.5",
                "1.2.3",
                "5.",
                "50%",
                "3d-secure",
                "2",
                "-",
                "1",
                "->"
            ]
        );
        assert_eq!(
            read("- --"),
            [(Unknown, "-".into()), (Unknown, "--".into())]
        );
    }

    #[test]
    fn a_digit_outside_ascii_starts_no_number() {
        assert_eq!(read("٣px"), [(Unknown, "٣px".into())]);
        assert_eq!(read("-٣"), [(Unknown, "-".into()), (Unknown, "٣".into())]);
    }

    #[test]
    fn trivia_is_split_into_comments_and_runs_of_blank_lines() {
        assert_eq!(
            trivia("// a\r\n \n\n/* b */x // c"),
            [
                vec![
                    "LineComment:// a\r@0-5",
                    "BlankLine:@5-9",
                    "BlockComment:/* b */@9-16"
                ],
                vec!["LineComment:// c@18-22"],
            ]
        );
        assert_eq!(trivia("a\nb"), [[""; 0], [], []]);
        assert_eq!(trivia("/*/ x"), [["BlockComment:/*/ x@0-5"]]);
    }

    #[test]
    fn trivia_before_a_dropped_character_is_lost() {
        assert_eq!(trivia("// a\n!x"), [[""; 0], []]);
    }

    #[test]
    fn only_a_string_records_its_end() {
        let tokens = tokenize("a \"b\\\"\"");
        assert_eq!(tokens[0].end, None);
        assert_eq!(tokens[1].end.map(|end| end.offset), Some(7));
    }
}
