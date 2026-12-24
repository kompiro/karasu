//! What the entry points in `lib.rs` answer, before it becomes JSON.

use serde::Serialize;

use crate::lexer::char_classes::{is_bare_word, is_ident_part, is_ident_start, is_whitespace};
use crate::lexer::keywords::KEYWORDS;
use crate::lexer::krs;
use crate::parser::{ParseResult, TooDeep};
use crate::tokens::{Token, TokenType};

#[derive(Serialize)]
pub struct Probe {
    bytes: usize,
    utf16: usize,
    chars: usize,
}

/// The input's length in UTF-8 bytes, UTF-16 units and characters.
pub fn probe(text: &str) -> Probe {
    Probe {
        bytes: text.len(),
        utf16: text.encode_utf16().count(),
        chars: text.chars().count(),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CharClasses {
    /// Per character: whitespace 1, starts a word 2, continues a word 4.
    classes: Vec<u8>,
    bare_word: bool,
    keywords: Vec<&'static str>,
    keyword_types: Vec<TokenType>,
}

pub fn char_classes(text: &str) -> CharClasses {
    let bits = |ch| {
        u8::from(is_whitespace(ch))
            | u8::from(is_ident_start(ch)) << 1
            | u8::from(is_ident_part(ch)) << 2
    };
    CharClasses {
        classes: text.chars().map(bits).collect(),
        bare_word: is_bare_word(text),
        keywords: KEYWORDS.iter().map(|&(name, _)| name).collect(),
        keyword_types: KEYWORDS.iter().map(|&(_, kind)| kind).collect(),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KrsTokens<'a> {
    tokens: Vec<Token<'a>>,
    with_comments: Vec<Token<'a>>,
}

pub fn krs_tokens(source: &str) -> KrsTokens<'_> {
    KrsTokens {
        tokens: krs::tokenize(source),
        with_comments: krs::tokenize_with_comments(source),
    }
}

/// What `parse_krs` answers.
#[derive(Serialize)]
#[serde(untagged)]
pub enum KrsParse<'a, 't> {
    Parsed(&'a ParseResult<'a, 't>),
    TooDeep(TooDeep),
}

#[cfg(test)]
mod tests {
    use super::probe;

    #[test]
    fn counts_an_emoji_in_each_unit() {
        assert_eq!(
            serde_json::to_string(&probe("a鴉🐦")).unwrap(),
            r#"{"bytes":8,"utf16":4,"chars":3}"#
        );
    }
}
