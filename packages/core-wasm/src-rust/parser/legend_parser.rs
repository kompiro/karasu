//! `packages/core/src/parser/legend-parser.ts`

use super::kebab_name::stitch_kebab_tail;
use super::parse_context::ParseContext;
use super::rejected_construct::{reject_edge, unexpected};
use crate::ast::{LegendBlock, LegendEntry, LegendRefTarget};
use crate::diagnostic::params;
use crate::tokens::TokenType;

/// Reports a `legend` inside a block once and skips it whole. The skip stops
/// before a `}` when no `{` came first, so the enclosing block still closes.
pub fn handle_nested_legend<'t>(ctx: &mut ParseContext<'t>, parent_kind: &'t str) {
    ctx.error("legend-not-top-level", params!["parentKind" => parent_kind]);
    ctx.advance();
    while !ctx.at(TokenType::LeftBrace) && !ctx.at_block_end() {
        ctx.advance();
    }
    if !ctx.at(TokenType::LeftBrace) {
        return;
    }
    let mut depth = 0_usize;
    while !ctx.at(TokenType::Eof) {
        match ctx.advance().kind {
            TokenType::LeftBrace => depth += 1,
            TokenType::RightBrace => {
                depth -= 1;
                if depth == 0 {
                    break;
                }
            }
            _ => {}
        }
    }
}

pub fn parse_legend_block<'t>(ctx: &mut ParseContext<'t>) -> LegendBlock<'t> {
    let start = ctx.advance();
    let scope = parse_legend_scope(ctx);
    let title = ctx
        .at(TokenType::StringLiteral)
        .then(|| &*ctx.advance().value);
    ctx.expect(TokenType::LeftBrace);

    let mut entries = Vec::new();
    while !ctx.at_block_end() {
        let token = ctx.peek();
        match token.kind {
            TokenType::Swatch => entries.push(parse_legend_swatch(ctx)),
            TokenType::Ref => entries.extend(parse_legend_ref(ctx)),
            _ => {
                if !reject_edge(ctx, "legend") {
                    ctx.error("unexpected-token-in-block", unexpected("legend", token));
                    ctx.advance();
                }
            }
        }
    }
    let end = ctx.expect(TokenType::RightBrace);
    LegendBlock {
        scope,
        title,
        entries,
        loc: ctx.range(start.loc, Some(end.loc)),
    }
}

fn parse_legend_scope(ctx: &mut ParseContext<'_>) -> Option<&'static str> {
    let next = ctx.peek();
    let scope = match next.kind {
        TokenType::System => "system",
        TokenType::Service => "service",
        TokenType::Domain => "domain",
        TokenType::Deploy => "deploy",
        TokenType::Identifier if next.value == "org" => "org",
        _ => return None,
    };
    ctx.advance();
    Some(scope)
}

fn parse_legend_swatch<'t>(ctx: &mut ParseContext<'t>) -> LegendEntry<'t> {
    let start = ctx.advance();
    let color = ctx.expect(TokenType::Identifier);
    let label = ctx.expect(TokenType::StringLiteral);
    LegendEntry::Swatch {
        color: &color.value,
        label: &label.value,
        loc: ctx.range(start.loc, Some(label.loc)),
    }
}

fn parse_legend_ref<'t>(ctx: &mut ParseContext<'t>) -> Option<LegendEntry<'t>> {
    let start = ctx.advance();
    let Some(target) = parse_legend_ref_target(ctx) else {
        ctx.eat(TokenType::StringLiteral);
        return None;
    };
    let label = ctx.expect(TokenType::StringLiteral);
    Some(LegendEntry::Ref {
        target,
        label: &label.value,
        loc: ctx.range(start.loc, Some(label.loc)),
    })
}

fn parse_legend_ref_target<'t>(ctx: &mut ParseContext<'t>) -> Option<LegendRefTarget<'t>> {
    let token = ctx.peek();
    match token.kind {
        TokenType::At => {
            ctx.advance();
            let first = ctx.expect(TokenType::Identifier);
            let (name, _) = stitch_kebab_tail(ctx, first);
            Some(LegendRefTarget::Annotation { name })
        }
        TokenType::LeftBracket => {
            ctx.advance();
            let first = ctx.expect(TokenType::Identifier);
            let (name, _) = stitch_kebab_tail(ctx, first);
            ctx.expect(TokenType::RightBracket);
            Some(LegendRefTarget::Tag { name })
        }
        TokenType::Dot => {
            ctx.advance();
            let name = ctx.expect(TokenType::Identifier);
            Some(LegendRefTarget::Selector {
                selector: format!(".{}", name.value).into(),
            })
        }
        TokenType::Identifier => Some(LegendRefTarget::Selector {
            selector: ctx.advance().text(),
        }),
        kind if is_type_selector_keyword(kind) => Some(LegendRefTarget::Selector {
            selector: ctx.advance().text(),
        }),
        kind => {
            let params = params!["got" => kind, "value" => token.text()];
            ctx.error("expected-identifier", params);
            ctx.advance();
            None
        }
    }
}

fn is_type_selector_keyword(kind: TokenType) -> bool {
    matches!(
        kind,
        TokenType::System
            | TokenType::Service
            | TokenType::Domain
            | TokenType::Usecase
            | TokenType::Resource
            | TokenType::User
            | TokenType::Client
            | TokenType::Database
            | TokenType::Queue
            | TokenType::Storage
            | TokenType::Table
            | TokenType::Bucket
            | TokenType::Team
            | TokenType::Member
            | TokenType::Organization
    )
}
