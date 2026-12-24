//! `A -> B`, `A --> B` and their property block (`packages/core/src/parser/edge-parser.ts`).

use std::cell::{Cell, OnceCell};

use super::annotation_parser::parse_tags;
use super::node_path::{
    is_arrow, is_id_or_string, opens_edge_on_later_line, read_node_id_path_tail,
};
use super::org_parser::parse_facets_list;
use super::parse_context::ParseContext;
use super::property_readers::{
    STRING, parse_description_value, parse_id_or_string, parse_link, read_optional_label,
    read_value_after, report_missing_value,
};
use super::rejected_construct::{reject_construct, reject_edge, unexpected};
use crate::ast::{EdgeKind, KrsEdge, Text};
use crate::diagnostic::params;
use crate::tokens::{Token, TokenType};

/// Whether the next token is the written source of an edge.
pub fn is_edge_start(ctx: &ParseContext<'_>) -> bool {
    is_id_or_string(ctx.peek()) && is_arrow(ctx.peek_at(1))
}

/// Reads an edge if one starts here. The inner `None` is an edge without a
/// target, which was read whole and reported.
pub fn try_parse_edge<'t>(ctx: &mut ParseContext<'t>) -> Option<Option<Box<KrsEdge<'t>>>> {
    is_edge_start(ctx).then(|| parse_edge(ctx, None))
}

/// Reads an edge. With `implicit_from` the arrow comes first and the enclosing
/// block is the source. An edge without a target is reported and dropped. Boxed,
/// so that a level of nesting takes little of the stack.
pub fn parse_edge<'t>(
    ctx: &mut ParseContext<'t>,
    implicit_from: Option<&'t str>,
) -> Option<Box<KrsEdge<'t>>> {
    let (mut edge, has_target) = parse_edge_head(ctx, implicit_from);
    // Without a target too, or the block would be read as the enclosing one's.
    if ctx.eat(TokenType::LeftBrace) {
        ctx.nested(|ctx| parse_edge_block(ctx, &mut edge));
    }
    has_target.then_some(edge)
}

/// Reads an edge up to its block, and whether it has a target.
#[inline(never)] // Keeps its locals out of the frame of the recursion.
fn parse_edge_head<'t>(
    ctx: &mut ParseContext<'t>,
    implicit_from: Option<&'t str>,
) -> (Box<KrsEdge<'t>>, bool) {
    let start = ctx.peek().loc;
    let from = implicit_from.unwrap_or_else(|| &ctx.advance().value);
    let arrow = ctx.advance();
    if arrow.two_way {
        let written = &*arrow.value;
        let loc = ctx.range(arrow.loc, Some(arrow.end_or_loc()));
        let params = params!["written" => written, "arrow" => &written[1..]];
        reject_construct(ctx, loc, "two-way-edge", params);
    }
    let mut edge = Box::new(KrsEdge {
        from,
        to: "".into(),
        to_path: None,
        target: OnceCell::new(),
        label: None,
        kind: if arrow.kind == TokenType::DashedArrow {
            EdgeKind::Async
        } else {
            EdgeKind::Sync
        },
        tags: Vec::new(),
        cyclic: Cell::new(false),
        loc: ctx.range(start, None),
        author_id: None,
        description: None,
        links: Vec::new(),
        facets: Vec::new(),
    });
    let target = parse_id_or_string(ctx, "edge target", start);
    if let Some(target) = target {
        parse_edge_target(ctx, target, &mut edge);
        let after = ctx.previous().unwrap_or(target);
        edge.label = read_optional_label(ctx, after, "edge").map(|label| &*label.value);
    }
    edge.tags = parse_tags(ctx);
    edge.author_id = parse_author_id_suffix(ctx);
    (edge, target.is_some())
}

/// Reads the rest of a target whose first segment has been consumed.
fn parse_edge_target<'t>(ctx: &mut ParseContext<'t>, first: &'t Token<'t>, edge: &mut KrsEdge<'t>) {
    edge.to = first.text();
    edge.loc.end = first.loc;
    if !ctx.at(TokenType::Dot) {
        return;
    }
    let mut tail = read_node_id_path_tail(ctx, first, true);
    edge.loc.end = tail.end.loc;
    if let Some(dangling) = &tail.dangling {
        let params = params!["context" => "qualified edge target"];
        ctx.error("expected-id-or-string", params);
        // The token after the dot is joined to the target and left unread.
        tail.segments.push(&dangling.next.value);
        edge.loc.end = dangling.next.loc;
    }
    edge.to = Text::Owned(tail.segments.join("."));
    edge.to_path = Some(tail.segments);
}

/// Reads the block of an edge after its `{`. A `label` in it is an error when
/// the edge has a label already, which is the one that stays.
fn parse_edge_block<'t>(ctx: &mut ParseContext<'t>, edge: &mut KrsEdge<'t>) {
    let has_label = edge.label.is_some();
    while !ctx.at_block_end() {
        if !parse_edge_property(ctx, edge, has_label) && !reject_edge(ctx, "edge") {
            let params = unexpected("edge", ctx.peek());
            ctx.error("unexpected-token-in-block", params);
            ctx.advance();
        }
    }
    edge.loc.end = ctx.expect(TokenType::RightBrace).loc;
}

/// Reads a property of an edge. Returns false when none is next.
#[inline(never)] // Keeps its locals out of the frame of the recursion.
fn parse_edge_property<'t>(
    ctx: &mut ParseContext<'t>,
    edge: &mut KrsEdge<'t>,
    has_label: bool,
) -> bool {
    let token = ctx.peek();
    match token.kind {
        TokenType::Label => {
            ctx.advance();
            let Some(value) = read_value_after(ctx, token, STRING) else {
                let params = params!["property" => "label"];
                report_missing_value(ctx, token.loc, "expected-string-after", params);
                return true;
            };
            if has_label {
                let loc = ctx.range(value.loc, None);
                let params = params!["label" => value.text()];
                reject_construct(ctx, loc, "duplicate-edge-label", params);
            } else {
                edge.label = Some(&value.value);
            }
        }
        TokenType::Description => {
            ctx.advance();
            edge.description = Some(parse_description_value(ctx, token));
        }
        TokenType::Link => {
            ctx.advance();
            edge.links.extend(parse_link(ctx, token));
        }
        TokenType::Facets => {
            ctx.advance();
            parse_facets_list(ctx, token, &mut edge.facets);
        }
        _ => return false,
    }
    true
}

/// Reads the optional `#id` of an edge or a resource, without its `#`.
pub fn parse_author_id_suffix<'t>(ctx: &mut ParseContext<'t>) -> Option<&'t str> {
    let next = ctx.peek();
    if next.kind != TokenType::Identifier {
        return None;
    }
    let id = next.value.strip_prefix('#').filter(|id| !id.is_empty())?;
    if let Some(last) = ctx.previous()
        && opens_edge_on_later_line(ctx, last, 0)
    {
        return None;
    }
    ctx.advance();
    Some(id)
}
