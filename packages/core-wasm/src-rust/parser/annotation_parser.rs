//! `[tag, ...]` and `@name(key: value, ...)` (`packages/core/src/parser/annotation-parser.ts`).

use super::kebab_name::stitch_kebab_tail;
use super::parse_context::ParseContext;
use super::parser_keywords::is_annotation_param;
use crate::ast::{AnnotationParams, SourceRange, Text};
use crate::builtins::tool_vocabulary::nearest_tool_annotation;
use crate::diagnostic::{Severity, params};
use crate::lexer::char_classes::is_bare_word;
use crate::tokens::{Token, TokenType};

/// Where one parameter value ends. A brace shows that the `)` is missing.
fn is_param_boundary(token: &Token<'_>) -> bool {
    token.kind == TokenType::Comma || is_param_list_end(token)
}

fn is_param_list_end(token: &Token<'_>) -> bool {
    matches!(
        token.kind,
        TokenType::RightParen | TokenType::Eof | TokenType::LeftBrace | TokenType::RightBrace
    )
}

/// A string or a real word: the lexer also reads `-`, `--` and `#...` as identifiers.
fn is_param_value(token: &Token<'_>) -> bool {
    token.kind == TokenType::StringLiteral
        || (token.kind == TokenType::Identifier && is_bare_word(&token.value))
}

/// Any token but a comma is a tag, or the first part of one.
pub fn parse_tags<'t>(ctx: &mut ParseContext<'t>) -> Vec<Text<'t>> {
    let mut tags = Vec::new();
    if !ctx.eat(TokenType::LeftBracket) {
        return tags;
    }
    while !matches!(ctx.peek().kind, TokenType::RightBracket | TokenType::Eof) {
        if ctx.eat(TokenType::Comma) {
            continue;
        }
        let first = ctx.advance();
        tags.push(stitch_kebab_tail(ctx, first).0);
    }
    ctx.expect(TokenType::RightBracket);
    tags
}

pub fn parse_annotations<'t>(ctx: &mut ParseContext<'t>) -> (Vec<Text<'t>>, AnnotationParams<'t>) {
    let mut names: Vec<Text<'t>> = Vec::new();
    let mut all_params = AnnotationParams::default();
    while ctx.eat(TokenType::At) {
        if !ctx.at(TokenType::Identifier) {
            continue;
        }
        let name_token = ctx.advance();
        let (name, name_end) = stitch_kebab_tail(ctx, name_token);
        let loc = ctx.range(name_token.loc, Some(name_end.end_or_loc()));
        if let Some(suggestion) = nearest_tool_annotation(&name) {
            ctx.report(
                Severity::Error,
                "annotation-possible-typo",
                params!["annotation" => name, "suggestion" => suggestion],
                loc,
            );
            skip_param_list(ctx);
            continue;
        }
        if names.contains(&name) {
            ctx.report(
                Severity::Warning,
                "duplicate-annotation",
                params!["annotation" => name.clone()],
                loc,
            );
        }
        names.push(name.clone());
        if ctx.eat(TokenType::LeftParen) {
            parse_param_list(ctx, &name, &mut all_params);
            close_param_list(ctx);
        }
    }
    (names, all_params)
}

fn parse_param_list<'t>(
    ctx: &mut ParseContext<'t>,
    name: &Text<'t>,
    all_params: &mut AnnotationParams<'t>,
) {
    while !is_param_list_end(ctx.peek()) {
        if matches!(ctx.peek().kind, TokenType::Comma | TokenType::Colon) {
            ctx.advance();
            continue;
        }
        let key_token = ctx.advance();
        let key = &*key_token.value;
        ctx.eat(TokenType::Colon);
        let read = read_param_value(ctx, key_token);
        if !is_annotation_param(name, key) {
            let loc = ctx.range(key_token.loc, None);
            ctx.report(
                Severity::Warning,
                "annotation-param-unsupported",
                params!["annotation" => name.clone(), "key" => key],
                loc,
            );
        } else {
            match read {
                Err(loc) => ctx.report(
                    Severity::Warning,
                    "annotation-param-value-unreadable",
                    params!["annotation" => name.clone(), "key" => key],
                    loc,
                ),
                Ok(value) => record_param(ctx, all_params, name, key_token, value),
            }
        }
        ctx.eat(TokenType::Comma);
    }
}

/// Keeps the first value of a key and reports a second one that differs.
fn record_param<'t>(
    ctx: &mut ParseContext<'t>,
    AnnotationParams(all): &mut AnnotationParams<'t>,
    name: &Text<'t>,
    key_token: &'t Token<'t>,
    value_token: &'t Token<'t>,
) {
    let (key, value) = (&*key_token.value, &*value_token.value);
    let Some((_, slot)) = all.iter_mut().find(|(annotation, _)| annotation == name) else {
        all.push((name.clone(), vec![(key, value)]));
        return;
    };
    match slot.iter().find(|(known, _)| *known == key) {
        None => slot.push((key, value)),
        Some(&(_, existing)) if existing != value => {
            let loc = ctx.range(key_token.loc, Some(value_token.end_or_loc()));
            ctx.report(
                Severity::Warning,
                "annotation-param-conflict",
                params![
                    "annotation" => name.clone(),
                    "key" => key,
                    "existing" => existing,
                    "value" => value,
                ],
                loc,
            );
        }
        Some(_) => {}
    }
}

/// Consumes the parameters of a rejected annotation without judging them.
fn skip_param_list(ctx: &mut ParseContext<'_>) {
    if !ctx.eat(TokenType::LeftParen) {
        return;
    }
    while !is_param_list_end(ctx.peek()) {
        ctx.advance();
    }
    close_param_list(ctx);
}

fn close_param_list(ctx: &mut ParseContext<'_>) {
    if !ctx.at(TokenType::Eof) {
        ctx.expect(TokenType::RightParen);
    }
}

/// Reads one token standing alone as the value. Anything else is consumed up
/// to the next parameter, and its range is the error.
fn read_param_value<'t>(
    ctx: &mut ParseContext<'t>,
    key: &'t Token<'t>,
) -> Result<&'t Token<'t>, SourceRange<'t>> {
    let first = ctx.peek();
    if is_param_value(first) && is_param_boundary(ctx.peek_at(1)) {
        return Ok(ctx.advance());
    }
    let mut last = None;
    while !is_param_boundary(ctx.peek()) {
        last = Some(ctx.advance());
    }
    Err(match last {
        None => ctx.range(key.loc, Some(key.end_or_loc())),
        Some(last) => ctx.range(first.loc, Some(last.end_or_loc())),
    })
}
