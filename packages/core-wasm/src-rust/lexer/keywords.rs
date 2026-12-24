//! The words the `.krs` lexer reserves.

use crate::tokens::TokenType;

/// In the order of the TypeScript table, which `KRS_KEYWORD_NAMES` exposes.
pub const KEYWORDS: &[(&str, TokenType)] = &[
    ("system", TokenType::System),
    ("service", TokenType::Service),
    ("domain", TokenType::Domain),
    ("usecase", TokenType::Usecase),
    ("entity", TokenType::Entity),
    ("resource", TokenType::Resource),
    ("capability", TokenType::Capability),
    ("user", TokenType::User),
    ("client", TokenType::Client),
    ("deploy", TokenType::Deploy),
    ("war", TokenType::War),
    ("jar", TokenType::Jar),
    ("oci", TokenType::Oci),
    ("lambda", TokenType::Lambda),
    ("function", TokenType::Function),
    ("assets", TokenType::Assets),
    ("job", TokenType::Job),
    ("artifact", TokenType::Artifact),
    ("runtime", TokenType::Runtime),
    ("realizes", TokenType::Realizes),
    ("handles", TokenType::Handles),
    ("operations", TokenType::Operations),
    ("delivers", TokenType::Delivers),
    ("schedule", TokenType::Schedule),
    ("image", TokenType::Image),
    ("type", TokenType::Type),
    ("label", TokenType::Label),
    ("role", TokenType::Role),
    ("description", TokenType::Description),
    ("team", TokenType::Team),
    ("link", TokenType::Link),
    ("organization", TokenType::Organization),
    ("member", TokenType::Member),
    ("owns", TokenType::Owns),
    ("boundary", TokenType::Boundary),
    ("contains", TokenType::Contains),
    ("facet", TokenType::Facet),
    ("facets", TokenType::Facets),
    ("slack", TokenType::Slack),
    ("github", TokenType::Github),
    ("import", TokenType::Import),
    ("from", TokenType::From),
    ("database", TokenType::Database),
    ("queue", TokenType::Queue),
    ("storage", TokenType::Storage),
    ("table", TokenType::Table),
    ("bucket", TokenType::Bucket),
    ("legend", TokenType::Legend),
    ("swatch", TokenType::Swatch),
    ("ref", TokenType::Ref),
];

pub fn keyword(word: &str) -> Option<TokenType> {
    KEYWORDS
        .iter()
        .find(|(name, _)| *name == word)
        .map(|&(_, kind)| kind)
}

/// Whether the token is a reserved word.
pub fn is_keyword_type(token: TokenType) -> bool {
    KEYWORDS.iter().any(|&(_, kind)| kind == token)
}
