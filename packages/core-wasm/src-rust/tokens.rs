//! The tokens both lexers produce (`packages/core/src/types/tokens.ts`).
//!
//! A field the TypeScript object may lack is left out of the JSON, not `null`.

use std::borrow::Cow;

use serde::Serialize;

/// Serialized as the variant's name, which is also the TypeScript enum's value.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
pub enum TokenType {
    // Structural
    LeftBrace,
    RightBrace,
    LeftBracket,
    RightBracket,
    LeftParen,
    RightParen,
    Comma,

    // Keywords (logical)
    System,
    Service,
    Domain,
    Usecase,
    Entity,
    Resource,
    Capability,
    User,
    Client,

    // Keywords (infra resources)
    Database,
    Queue,
    Storage,
    Table,
    Bucket,

    // Keywords (physical)
    Deploy,
    War,
    Jar,
    Oci,
    Lambda,
    Function,
    Assets,
    Job,
    Artifact,

    // Properties
    Runtime,
    Realizes,
    Delivers,
    Schedule,
    Image,
    Type,
    Handles,
    Operations,

    // Keywords (org)
    Organization,
    Member,
    Owns,
    Slack,
    Github,

    // Keywords (boundary, facet, legend)
    Boundary,
    Contains,
    Facet,
    Facets,
    Legend,
    Swatch,
    Ref,

    // Properties (logical)
    Label,
    Role,
    Description,
    Team,
    Link,
    TripleQuote,

    // Imports
    AtImport,
    Import,
    From,

    // Edges
    Arrow,
    DashedArrow,

    // Literals
    StringLiteral,
    Identifier,
    /// A word that starts with a digit (`2026`, `2026abc`).
    Number,
    /// A character no other token takes, with the word characters after it.
    Unknown,

    At,
    Dot,

    // Style-specific
    Hash,
    Colon,
    Semicolon,
    Equals,

    // Comments (only when the caller keeps them)
    LineComment,
    BlockComment,

    #[serde(rename = "EOF")]
    Eof,
}

/// `line` and `column` start at 1. `column` and `offset` count UTF-16 units,
/// as LSP positions and JavaScript strings do.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct SourceLocation {
    pub line: u32,
    pub column: u32,
    pub offset: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct TriviaRange {
    pub start: SourceLocation,
    pub end: SourceLocation,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum TriviaKind {
    BlockComment,
    LineComment,
    BlankLine,
}

/// A comment or a run of blank lines, kept for round-trip formatting.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Trivia<'a> {
    pub kind: TriviaKind,
    /// The source text with its comment markers; empty for blank lines.
    pub text: &'a str,
    pub loc: TriviaRange,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Token<'a> {
    #[serde(rename = "type")]
    pub kind: TokenType,
    /// The decoded text: a string literal has lost its quotes and escapes.
    pub value: Cow<'a, str>,
    pub loc: SourceLocation,
    /// Just past the last character. The `.krs` lexer sets it on all but the
    /// end-of-file token, the style lexer only on string literals.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<SourceLocation>,
    /// Only the style lexer collects trivia; `None` is a token without the field.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leading_trivia: Option<Vec<Trivia<'a>>>,
    /// An arrow with a head at both ends (`<->`), which no edge has.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub two_way: bool,
}

impl<'a> Token<'a> {
    pub fn new(kind: TokenType, value: impl Into<Cow<'a, str>>, loc: SourceLocation) -> Self {
        Self {
            kind,
            value: value.into(),
            loc,
            end: None,
            leading_trivia: None,
            two_way: false,
        }
    }

    pub fn text(&'a self) -> Cow<'a, str> {
        Cow::Borrowed(&self.value)
    }

    /// Where the token ends, or where it starts when that was not recorded.
    pub fn end_or_loc(&self) -> SourceLocation {
        self.end.unwrap_or(self.loc)
    }
}
