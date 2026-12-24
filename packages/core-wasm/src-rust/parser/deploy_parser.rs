//! `packages/core/src/parser/deploy-parser.ts`

use super::legend_parser::handle_nested_legend;
use super::parse_context::ParseContext;
use super::parser_keywords::is_deploy_keyword;
use super::property_readers::{
    CommaSeparated, read_reference_path_element, read_value_after, report_missing_value,
};
use super::rejected_construct::{reject_edge, unexpected};
use crate::ast::{DeployBlock, DeployNode, DeployNodeProperties, PathTarget};
use crate::diagnostic::params;
use crate::tokens::{Token, TokenType};

pub fn parse_deploy_block<'t>(ctx: &mut ParseContext<'t>) -> DeployBlock<'t> {
    let start = ctx.advance();
    let id = expect_id(ctx);
    ctx.expect(TokenType::LeftBrace);

    let mut nodes = Vec::new();
    let mut label = None;
    while !ctx.at_block_end() {
        let token = ctx.peek();
        // Compared by value, so a quoted "label" is the keyword too.
        if token.value == "label" {
            ctx.advance();
            label = read_property_value(ctx, token).or(label);
        } else if is_deploy_keyword(&token.value) {
            nodes.push(parse_deploy_node(ctx));
        } else {
            reject_entry(ctx, "deploy", "deploy");
        }
    }
    let end = ctx.expect(TokenType::RightBrace);
    DeployBlock {
        id,
        label,
        nodes,
        loc: ctx.range(start.loc, Some(end.loc)),
    }
}

/// Where the id is missing, the token in its place is the id and stays unread.
fn expect_id<'t>(ctx: &mut ParseContext<'t>) -> &'t str {
    if ctx.at(TokenType::Identifier) {
        return &ctx.advance().value;
    }
    &ctx.expect(TokenType::StringLiteral).value
}

fn reject_entry<'t>(ctx: &mut ParseContext<'t>, block_kind: &'static str, kind: &'t str) {
    if ctx.at(TokenType::Legend) {
        handle_nested_legend(ctx, kind);
    } else if !reject_edge(ctx, block_kind) {
        let params = unexpected(block_kind, ctx.peek());
        ctx.error("unexpected-token-in-block", params);
        ctx.advance();
    }
}

fn read_property_value<'t>(ctx: &mut ParseContext<'t>, keyword: &'t Token<'t>) -> Option<&'t str> {
    let kinds = [TokenType::StringLiteral, TokenType::Identifier];
    let value = read_value_after(ctx, keyword, &kinds);
    if value.is_none() {
        let params = params!["propName" => keyword.text()];
        report_missing_value(ctx, keyword.loc, "expected-property-value", params);
    }
    value.map(|value| &*value.value)
}

fn parse_deploy_node<'t>(ctx: &mut ParseContext<'t>) -> DeployNode<'t> {
    let start = ctx.advance();
    let kind = &*start.value;
    let id = expect_id(ctx);
    ctx.expect(TokenType::LeftBrace);

    let mut properties = DeployNodeProperties::default();
    let mut label = None;
    while !ctx.at_block_end() {
        let token = ctx.peek();
        let slot = match &*token.value {
            "label" => &mut label,
            "runtime" => &mut properties.runtime,
            "schedule" => &mut properties.schedule,
            "image" => &mut properties.image,
            "type" => &mut properties.kind,
            "realizes" => {
                ctx.advance();
                parse_realizes_list(ctx, token, &mut properties.realizes);
                continue;
            }
            _ => {
                reject_entry(ctx, "deploy node", kind);
                continue;
            }
        };
        ctx.advance();
        if let Some(value) = read_property_value(ctx, token) {
            *slot = Some(value);
        }
    }
    let end = ctx.expect(TokenType::RightBrace);
    DeployNode {
        kind,
        id,
        label,
        properties,
        loc: ctx.range(start.loc, Some(end.loc)),
    }
}

/// Appends the targets of one `realizes` line. A target named before is dropped.
fn parse_realizes_list<'t>(
    ctx: &mut ParseContext<'t>,
    keyword: &'t Token<'t>,
    targets: &mut Vec<PathTarget<'t>>,
) {
    let mut list = CommaSeparated::new(keyword, "realizes");
    while let Some(first) = list.next(ctx) {
        if let Some(target) = read_reference_path_element(ctx, first, "realizes")
            && !targets.iter().any(|known| known.path == target.path)
        {
            targets.push(target);
        }
    }
}
