//! Reporting a construct that was read whole and is dropped
//! (`packages/core/src/parser/rejected-construct.ts`).

use super::edge_parser::try_parse_edge;
use super::parse_context::ParseContext;
use crate::ast::{KrsNode, NodeKind, SourceRange};
use crate::diagnostic::{Params, Severity, params};
use crate::tokens::Token;

pub fn reject_construct<'t>(
    ctx: &mut ParseContext<'t>,
    loc: SourceRange<'t>,
    code: &'static str,
    params: Params<'t>,
) {
    ctx.report(Severity::Error, code, params, loc);
}

/// The parameters of `unexpected-token-in-block`.
pub fn unexpected<'t>(block_kind: &'t str, token: &'t Token<'t>) -> Params<'t> {
    params!["blockKind" => block_kind, "tokenType" => token.kind, "value" => token.text()]
}

/// Consumes a rejected keyword and its value, and returns the range of both.
/// What the reader reports about the value is dropped.
pub fn consume_rejected<'t, T>(
    ctx: &mut ParseContext<'t>,
    read_value: impl FnOnce(&mut ParseContext<'t>, &'t Token<'t>) -> T,
) -> SourceRange<'t> {
    let keyword = ctx.advance();
    ctx.discard_diagnostics(|ctx| read_value(ctx, keyword));
    let last = ctx.previous().unwrap_or(keyword);
    ctx.range(keyword.loc, Some(last.end_or_loc()))
}

/// Rejects a property on a kind that does not take it.
pub fn reject_property<'t, T>(
    ctx: &mut ParseContext<'t>,
    property: &'static str,
    node_kind: &'static str,
    read_value: impl FnOnce(&mut ParseContext<'t>, &'t Token<'t>) -> T,
) {
    let loc = consume_rejected(ctx, read_value);
    let params = params!["property" => property, "nodeKind" => node_kind];
    reject_construct(ctx, loc, "property-not-for-node-kind", params);
}

/// Rejects an edge in a block that takes none. Returns false when the next
/// token opens no edge. One without a target has been reported for that already.
pub fn reject_edge<'t>(ctx: &mut ParseContext<'t>, block_kind: &'t str) -> bool {
    let token = ctx.peek();
    let Some(read) = try_parse_edge(ctx) else {
        return false;
    };
    if let Some(edge) = read {
        let params = unexpected(block_kind, token);
        reject_construct(ctx, edge.loc, "unexpected-token-in-block", params);
    }
    true
}

/// Rejects a node where its kind has no place, naming the rule it broke.
pub fn reject_node<'t>(ctx: &mut ParseContext<'t>, node: &KrsNode<'t>, parent_kind: &'static str) {
    let kind = node.kind.name();
    let (code, params) = if node.kind.is_infra() {
        (
            "infra-not-in-context",
            params!["infraKind" => kind, "parentKind" => parent_kind],
        )
    } else if node.kind == NodeKind::Entity {
        ("entity-not-in-domain", params!["parentKind" => parent_kind])
    } else {
        (
            "node-not-in-context",
            params!["childKind" => kind, "parentKind" => parent_kind],
        )
    };
    reject_construct(ctx, node.loc, code, params);
}
