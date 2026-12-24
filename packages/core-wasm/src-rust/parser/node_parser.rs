//! Logical node declarations: the id, tags and annotations, then the block body
//! (`packages/core/src/parser/node-parser.ts`).

use std::collections::HashSet;

use super::annotation_parser::{parse_annotations, parse_tags};
use super::block_contents::parse_block_contents;
use super::edge_parser::parse_author_id_suffix;
use super::infra_parser::parse_infra_block;
use super::node_path::read_node_id_path_tail;
use super::parse_context::ParseContext;
use super::parser_keywords::logical_kind;
use super::property_readers::{ID, ParsedOperation, read_value_after, report_missing_value};
use super::rejected_construct::reject_construct;
use crate::ast::{ChildRef, KrsNode, NodeKind, Text};
use crate::diagnostic::{Severity, params};
use crate::spec::operations::{ResourceOperation, is_recognized_resource_operation};
use crate::tokens::{Token, TokenType};

/// The id a declaration without one is kept under.
pub const MISSING_ID: &str = "__missing_id";

/// Reads the id after the keyword `start`, or reports that it is missing.
/// Returns it with its token, or with the keyword when there is none.
fn parse_node_id<'t>(ctx: &mut ParseContext<'t>, start: &'t Token<'t>) -> (&'t str, &'t Token<'t>) {
    if let Some(id) = read_value_after(ctx, start, ID) {
        return (&id.value, id);
    }
    let params = params!["kind" => start.text()];
    report_missing_value(ctx, start.loc, "expected-node-id", params);
    (MISSING_ID, start)
}

/// Reads the id, tags and annotations after the keyword `start`.
#[inline(never)] // Keeps its locals out of the frame of the recursion.
pub fn parse_node_head<'t>(
    ctx: &mut ParseContext<'t>,
    start: &'t Token<'t>,
    kind: NodeKind,
) -> Box<KrsNode<'t>> {
    let (id, end) = parse_node_id(ctx, start);
    let loc = ctx.range(start.loc, Some(end.loc));
    let mut node = Box::new(KrsNode::new(kind, id.into(), loc));
    node.tags = parse_tags(ctx);
    (node.annotations, node.annotation_params) = parse_annotations(ctx);
    node
}

/// Reads a declaration if the next token is the keyword of one.
pub fn try_parse_node_decl<'t>(ctx: &mut ParseContext<'t>) -> Option<Box<KrsNode<'t>>> {
    let kind = logical_kind(ctx.peek().kind)?;
    Some(parse_node_decl(ctx, kind))
}

/// Reads the declaration of a `kind`, whose keyword is the next token. Boxed, so
/// that a level of nesting takes little of the stack.
pub fn parse_node_decl<'t>(ctx: &mut ParseContext<'t>, kind: NodeKind) -> Box<KrsNode<'t>> {
    ctx.nested(|ctx| {
        let start = ctx.advance();
        match kind {
            _ if kind.is_infra() => parse_infra_block(ctx, start, kind),
            NodeKind::Resource => parse_resource_decl(ctx, start),
            _ => parse_logical_node(ctx, start, kind),
        }
    })
}

fn parse_logical_node<'t>(
    ctx: &mut ParseContext<'t>,
    start: &'t Token<'t>,
    kind: NodeKind,
) -> Box<KrsNode<'t>> {
    let mut node = parse_node_head(ctx, start, kind);
    if kind == NodeKind::Client {
        node.properties.resources = Some(Vec::new());
        node.properties.capabilities = Some(Vec::new());
    }
    if ctx.eat(TokenType::LeftBrace) {
        // Every edge in these blocks starts at the block. An empty id is no source.
        let owns_edges = matches!(
            kind,
            NodeKind::Service | NodeKind::Domain | NodeKind::Entity
        );
        let parent_id = match node.id {
            Text::Borrowed(id) if owns_edges && !id.is_empty() => Some(id),
            _ => None,
        };
        parse_block_contents(ctx, &mut node, parent_id, &mut Vec::new());
        node.loc.end = ctx.expect(TokenType::RightBrace).loc;
    }
    node
}

fn parse_resource_decl<'t>(ctx: &mut ParseContext<'t>, start: &'t Token<'t>) -> Box<KrsNode<'t>> {
    let mut node = parse_resource_head(ctx, start);
    if ctx.eat(TokenType::LeftBrace) {
        let mut operations = Vec::new();
        parse_block_contents(ctx, &mut node, None, &mut operations);
        node.loc.end = ctx.expect(TokenType::RightBrace).loc;
        check_operations(ctx, operations, &mut node);
    }
    node
}

/// Reads `resource Order` or `resource OrderDB.Orders` up to its body. The id of
/// the second is both segments, joined.
#[inline(never)] // Keeps its locals out of the frame of the recursion.
fn parse_resource_head<'t>(ctx: &mut ParseContext<'t>, start: &'t Token<'t>) -> Box<KrsNode<'t>> {
    let (id, first) = parse_node_id(ctx, start);
    let loc = ctx.range(start.loc, Some(first.loc));
    let mut node = Box::new(KrsNode::new(NodeKind::Resource, id.into(), loc));
    if ctx.at(TokenType::Dot) {
        let (child, end) = parse_resource_child(ctx, first);
        node.id = format!("{id}.{child}").into();
        node.reference = Some(ChildRef { parent: id, child });
        node.loc.end = end.loc;
    }
    node.tags = parse_tags(ctx);
    (node.annotations, node.annotation_params) = parse_annotations(ctx);
    node.author_id = parse_author_id_suffix(ctx);
    node
}

/// Reads the dotted tail of a resource's id. Returns the child id and the token
/// the reference ends with. A path that is too long keeps its first two
/// segments, and one with a dangling dot takes the token after the dot, unread.
fn parse_resource_child<'t>(
    ctx: &mut ParseContext<'t>,
    first: &'t Token<'t>,
) -> (&'t str, &'t Token<'t>) {
    let tail = read_node_id_path_tail(ctx, first, true);
    if tail.is_past_leaf() {
        let last = tail.last();
        let loc = ctx.range(first.loc, Some(last.end_or_loc()));
        let params = params!["property" => "resource"];
        reject_construct(ctx, loc, "infra-path-too-long", params);
        return (tail.segments[1], last);
    }
    let child = match &tail.dangling {
        Some(dangling) => {
            let params = params!["context" => "resource child id"];
            ctx.error("expected-id-or-string", params);
            dangling.next
        }
        None => tail.end,
    };
    (&child.value, child)
}

/// Judges the operations of a resource now that its id is known. A verb and a
/// CRUD verb count once each.
#[inline(never)]
fn check_operations<'t>(
    ctx: &mut ParseContext<'t>,
    parsed: Vec<ParsedOperation<'t>>,
    resource: &mut KrsNode<'t>,
) {
    let mut operations = Vec::new();
    let mut seen = HashSet::new();
    for ParsedOperation { verb, decoration } in parsed {
        let loc = match &decoration {
            Some((_, at)) => ctx.range(*at, None),
            None => resource.loc,
        };
        let about_verb = || params!["operation" => verb, "resourceId" => resource.id.clone()];
        let about_value = |value: &'t str| {
            params![
                "operation" => verb,
                "value" => value,
                "resourceId" => resource.id.clone(),
            ]
        };
        if !seen.insert(verb) {
            let code = "duplicate-resource-operation";
            ctx.report(Severity::Warning, code, about_verb(), loc);
            continue;
        }
        let decorated_as = decoration.map(|(items, _)| {
            if items.is_empty() {
                ctx.report(Severity::Error, "empty-crud-decoration", about_verb(), loc);
            }
            let mut verbs = Vec::new();
            for item in items {
                let value = item.value;
                if !item.recognized {
                    let code = "invalid-crud-decoration";
                    ctx.report(Severity::Error, code, about_value(value), loc);
                } else if verbs.contains(&value) {
                    let code = "duplicate-crud-decoration-target";
                    ctx.report(Severity::Warning, code, about_value(value), loc);
                } else {
                    verbs.push(value);
                }
            }
            verbs
        });
        if decorated_as.is_none() && !is_recognized_resource_operation(verb) {
            let code = "unknown-resource-operation";
            ctx.report(Severity::Warning, code, about_verb(), loc);
        }
        operations.push(ResourceOperation { verb, decorated_as });
    }
    resource.properties.operations = operations;
}
