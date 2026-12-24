//! `packages/core/src/parser/parser-keywords.ts`

use crate::ast::NodeKind;
use crate::tokens::TokenType;

/// The kind a token declares, for the keywords that open a logical node or an
/// infra block. `table` and `bucket` are none: only an infra block holds them.
pub fn logical_kind(token: TokenType) -> Option<NodeKind> {
    Some(match token {
        TokenType::System => NodeKind::System,
        TokenType::Service => NodeKind::Service,
        TokenType::Domain => NodeKind::Domain,
        TokenType::Usecase => NodeKind::Usecase,
        TokenType::Entity => NodeKind::Entity,
        TokenType::Resource => NodeKind::Resource,
        TokenType::User => NodeKind::User,
        TokenType::Client => NodeKind::Client,
        TokenType::Database => NodeKind::Database,
        TokenType::Queue => NodeKind::Queue,
        TokenType::Storage => NodeKind::Storage,
        _ => return None,
    })
}

/// Whether the parameter has a meaning on the annotation (`ANNOTATION_PARAM_KEYS`).
pub fn is_annotation_param(annotation: &str, key: &str) -> bool {
    matches!(
        (annotation, key),
        ("deprecated" | "experimental", "until")
            | ("migration_target", "from")
            | ("draft", "confidence")
    )
}

/// `DEPLOY_KEYWORDS`. `store` is an identifier to the lexer, so these are
/// compared by value.
pub fn is_deploy_keyword(value: &str) -> bool {
    matches!(
        value,
        "war" | "jar" | "oci" | "lambda" | "function" | "assets" | "job" | "artifact" | "store"
    )
}
