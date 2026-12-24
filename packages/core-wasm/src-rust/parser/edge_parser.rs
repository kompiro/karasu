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
use crate::ast::{EdgeKind, KrsEdge, LinkEntry, Text};
use crate::diagnostic::params;
use crate::tokens::{SourceLocation, TokenType};

/// Whether the next token is the written source of an edge.
pub fn is_edge_start(ctx: &ParseContext<'_>) -> bool {
    is_id_or_string(ctx.peek()) && is_arrow(ctx.peek_at(1))
}

/// Reads an edge if one starts here. The inner `None` is an edge without a
/// target, which was read whole and reported.
pub fn try_parse_edge<'t>(ctx: &mut ParseContext<'t>) -> Option<Option<KrsEdge<'t>>> {
    is_edge_start(ctx).then(|| parse_edge(ctx, None))
}

/// Reads an edge. With `implicit_from` the arrow comes first and the enclosing
/// block is the source. An edge without a target is reported and dropped.
pub fn parse_edge<'t>(
    ctx: &mut ParseContext<'t>,
    implicit_from: Option<&'t str>,
) -> Option<KrsEdge<'t>> {
    let start = ctx.peek().loc;
    let from = implicit_from.unwrap_or_else(|| &ctx.advance().value);
    let arrow = ctx.advance();
    if arrow.two_way {
        let written = &*arrow.value;
        let loc = ctx.range(arrow.loc, Some(arrow.end_or_loc()));
        let params = params!["written" => written, "arrow" => &written[1..]];
        reject_construct(ctx, loc, "two-way-edge", params);
    }
    let Some(target) = parse_id_or_string(ctx, "edge target", start) else {
        // Read the rest, or its block would be read as the enclosing one's.
        parse_tags(ctx);
        parse_author_id_suffix(ctx);
        parse_edge_block(ctx, false);
        return None;
    };

    let mut to = target.text();
    let mut to_path = None;
    let mut to_end = target.loc;
    if ctx.at(TokenType::Dot) {
        let mut tail = read_node_id_path_tail(ctx, target, true);
        to_end = tail.end.loc;
        if let Some(dangling) = &tail.dangling {
            let params = params!["context" => "qualified edge target"];
            ctx.error("expected-id-or-string", params);
            // The token after the dot is joined to the target and left unread.
            tail.segments.push(&dangling.next.value);
            to_end = dangling.next.loc;
        }
        to = Text::Owned(tail.segments.join("."));
        to_path = Some(tail.segments);
    }

    let after = ctx.previous().unwrap_or(target);
    let label = read_optional_label(ctx, after, "edge").map(|label| &*label.value);
    let tags = parse_tags(ctx);
    let author_id = parse_author_id_suffix(ctx);
    let block = parse_edge_block(ctx, label.is_some());

    Some(KrsEdge {
        from,
        to,
        to_path,
        target: OnceCell::new(),
        label: block.label.or(label),
        kind: if arrow.kind == TokenType::DashedArrow {
            EdgeKind::Async
        } else {
            EdgeKind::Sync
        },
        tags,
        cyclic: Cell::new(false),
        loc: ctx.range(start, Some(block.close.unwrap_or(to_end))),
        author_id,
        description: block.description,
        links: block.links,
        facets: block.facets,
    })
}

#[derive(Default)]
struct EdgeBlock<'t> {
    label: Option<&'t str>,
    description: Option<&'t str>,
    links: Vec<LinkEntry<'t>>,
    facets: Vec<&'t str>,
    /// Where the closing `}` is.
    close: Option<SourceLocation>,
}

/// Reads the optional `{ ... }` of an edge. A `label` in it is an error when the
/// edge has a label already, which is the one that stays.
fn parse_edge_block<'t>(ctx: &mut ParseContext<'t>, has_label: bool) -> EdgeBlock<'t> {
    let mut block = EdgeBlock::default();
    if !ctx.eat(TokenType::LeftBrace) {
        return block;
    }
    while !ctx.at_block_end() {
        let token = ctx.peek();
        match token.kind {
            TokenType::Label => {
                ctx.advance();
                let Some(value) = read_value_after(ctx, token, STRING) else {
                    let params = params!["property" => "label"];
                    report_missing_value(ctx, token.loc, "expected-string-after", params);
                    continue;
                };
                if has_label {
                    let loc = ctx.range(value.loc, None);
                    let params = params!["label" => value.text()];
                    reject_construct(ctx, loc, "duplicate-edge-label", params);
                } else {
                    block.label = Some(&value.value);
                }
            }
            TokenType::Description => {
                ctx.advance();
                block.description = Some(parse_description_value(ctx, token));
            }
            TokenType::Link => {
                ctx.advance();
                block.links.extend(parse_link(ctx, token));
            }
            TokenType::Facets => {
                ctx.advance();
                parse_facets_list(ctx, token, &mut block.facets);
            }
            _ => {
                if !reject_edge(ctx, "edge") {
                    ctx.error("unexpected-token-in-block", unexpected("edge", token));
                    ctx.advance();
                }
            }
        }
    }
    block.close = Some(ctx.expect(TokenType::RightBrace).loc);
    block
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
