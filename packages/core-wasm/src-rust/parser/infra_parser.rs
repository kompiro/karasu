//! `database`, `queue` and `storage` blocks and their leaves
//! (`packages/core/src/parser/infra-parser.ts`).

use super::edge_parser::{is_edge_start, parse_edge};
use super::legend_parser::handle_nested_legend;
use super::node_parser::{parse_node_head, try_parse_node_decl};
use super::org_parser::{parse_boundary_block, parse_facets_list, reject_nested_facet_block};
use super::parse_context::ParseContext;
use super::property_readers::{
    parse_description_value, parse_link, read_string_value, reject_misplaced_property,
};
use super::rejected_construct::{reject_construct, reject_node, unexpected};
use crate::ast::{KrsNode, NodeKind};
use crate::diagnostic::params;
use crate::tokens::{Token, TokenType};

/// Reads an infra block whose keyword `start` has been consumed.
pub fn parse_infra_block<'t>(
    ctx: &mut ParseContext<'t>,
    start: &'t Token<'t>,
    kind: NodeKind,
) -> Box<KrsNode<'t>> {
    parse_infra_node(ctx, start, kind, parse_infra_block_contents)
}

fn parse_infra_sub_node<'t>(ctx: &mut ParseContext<'t>, kind: NodeKind) -> Box<KrsNode<'t>> {
    ctx.nested(|ctx| {
        let start = ctx.advance();
        parse_infra_node(ctx, start, kind, parse_leaf_node_contents)
    })
}

fn parse_infra_node<'t>(
    ctx: &mut ParseContext<'t>,
    start: &'t Token<'t>,
    kind: NodeKind,
    parse_contents: fn(&mut ParseContext<'t>, &mut KrsNode<'t>),
) -> Box<KrsNode<'t>> {
    let mut node = parse_node_head(ctx, start, kind);
    if ctx.eat(TokenType::LeftBrace) {
        parse_contents(ctx, &mut node);
        node.loc.end = ctx.expect(TokenType::RightBrace).loc;
    }
    node
}

/// Reads what every infra body takes. Returns false when the next token is none of it.
#[inline(never)] // Keeps its locals out of the frame of the recursion.
fn parse_shared_entry<'t>(ctx: &mut ParseContext<'t>, node: &mut KrsNode<'t>) -> bool {
    let token = ctx.peek();
    match token.kind {
        TokenType::Label => {
            ctx.advance();
            node.label = read_string_value(ctx, token, "label").or(node.label);
        }
        TokenType::Description => {
            ctx.advance();
            node.properties.description = Some(parse_description_value(ctx, token));
        }
        TokenType::Link => {
            ctx.advance();
            node.properties.links.extend(parse_link(ctx, token));
        }
        TokenType::Facets => {
            ctx.advance();
            parse_facets_list(ctx, token, &mut node.facets);
        }
        TokenType::Facet => reject_nested_facet_block(ctx, node.kind.name()),
        _ if is_edge_start(ctx) => {
            node.edges.extend(parse_edge(ctx, None).map(|edge| *edge));
        }
        _ => return false,
    }
    true
}

fn parse_infra_block_contents<'t>(ctx: &mut ParseContext<'t>, node: &mut KrsNode<'t>) {
    let kind = node.kind.name();
    while !ctx.at_block_end() {
        if parse_shared_entry(ctx, node) {
            continue;
        }
        let token = ctx.peek();
        let leaf = match (node.kind, token.kind) {
            (NodeKind::Database, TokenType::Table) => Some(NodeKind::Table),
            (NodeKind::Queue, TokenType::Queue) => Some(NodeKind::QueueItem),
            (NodeKind::Storage, TokenType::Bucket) => Some(NodeKind::Bucket),
            _ => None,
        };
        if let Some(leaf) = leaf {
            node.children.push(*parse_infra_sub_node(ctx, leaf));
        } else if token.kind == TokenType::Legend {
            handle_nested_legend(ctx, kind);
        } else if token.kind == TokenType::Boundary {
            node.boundaries.push(parse_boundary_block(ctx));
        } else {
            reject_entry(ctx, kind, kind);
        }
    }
}

/// A leaf takes properties and edges, and no declaration of any kind.
fn parse_leaf_node_contents<'t>(ctx: &mut ParseContext<'t>, node: &mut KrsNode<'t>) {
    let kind = node.kind.name();
    while !ctx.at_block_end() {
        if parse_shared_entry(ctx, node) {
            continue;
        }
        if ctx.at(TokenType::Boundary) {
            let block = parse_boundary_block(ctx);
            let params = params!["parentKind" => kind];
            reject_construct(ctx, block.loc, "boundary-not-in-context", params);
        } else {
            reject_entry(ctx, kind, "sub-resource");
        }
    }
}

fn reject_entry(ctx: &mut ParseContext<'_>, parent_kind: &'static str, block_kind: &'static str) {
    if !reject_misplaced_property(ctx, parent_kind)
        && !reject_misplaced_decl(ctx, parent_kind, block_kind)
    {
        let params = unexpected(block_kind, ctx.peek());
        ctx.error("unexpected-token-in-block", params);
        ctx.advance();
    }
}

/// Reads a declaration the body does not take whole and reports it once.
/// Returns false when the next token opens none.
fn reject_misplaced_decl(
    ctx: &mut ParseContext<'_>,
    parent_kind: &'static str,
    block_kind: &'static str,
) -> bool {
    let token = ctx.peek();
    if let Some(node) = try_parse_node_decl(ctx) {
        reject_node(ctx, &node, parent_kind);
        return true;
    }
    let leaf = match token.kind {
        TokenType::Table => NodeKind::Table,
        TokenType::Bucket => NodeKind::Bucket,
        _ => return false,
    };
    let loc = parse_infra_sub_node(ctx, leaf).loc;
    let params = unexpected(block_kind, token);
    reject_construct(ctx, loc, "unexpected-token-in-block", params);
    true
}
