//! The body of a logical node block (`packages/core/src/parser/block-contents.ts`).

use super::edge_parser::{is_edge_start, parse_edge};
use super::kebab_name::stitch_kebab_tail;
use super::legend_parser::handle_nested_legend;
use super::node_parser::try_parse_node_decl;
use super::node_path::{end_line, is_arrow, opens_edge_on_later_line};
use super::org_parser::{parse_boundary_block, parse_facets_list, reject_nested_facet_block};
use super::parse_context::ParseContext;
use super::property_readers::{
    ParsedOperation, STRING, parse_delivers_list, parse_description_value, parse_handles_list,
    parse_link, parse_operations_list, read_string_value, read_table_ref, read_value_after,
    reject_misplaced_property, report_missing_value,
};
use super::rejected_construct::{
    consume_rejected, reject_construct, reject_edge, reject_node, unexpected,
};
use crate::ast::{ClientCapability, ClientResource, KrsNode, NodeKind};
use crate::builtins::reference_data::can_contain;
use crate::diagnostic::params;
use crate::lexer::keywords::is_keyword_type;
use crate::tokens::{Token, TokenType};

/// Whether a scoped `boundary` may stand in a kind: where a canvas is drawn.
fn hosts_boundary(kind: NodeKind) -> bool {
    kind.is_infra()
        || matches!(
            kind,
            NodeKind::System | NodeKind::Service | NodeKind::Domain | NodeKind::Usecase
        )
}

/// Reads a body into `node`, up to its `}`. `parent_id` is the id every edge of
/// the block has to start at, for the kinds with that rule.
pub fn parse_block_contents<'t>(
    ctx: &mut ParseContext<'t>,
    node: &mut KrsNode<'t>,
    parent_id: Option<&'t str>,
    operations: &mut Vec<ParsedOperation<'t>>,
) {
    while !ctx.at_block_end() {
        let token = ctx.peek();
        if token.kind == TokenType::Boundary {
            place_boundary(ctx, node);
        } else if parse_property(ctx, node, operations)
            || parse_block_edge(ctx, node, parent_id)
            || parse_client_entry(ctx, node)
        {
            // Read by the condition.
        } else if let Some(child) = try_parse_node_decl(ctx) {
            place_child(ctx, node, child, token);
        } else {
            ctx.error("unexpected-token-in-block", unexpected("", token));
            ctx.advance();
        }
    }
}

/// Reads a property, or rejects what stands in the place of one. Returns false
/// when the next token is neither.
#[inline(never)] // Keeps its locals out of the frame of the recursion.
fn parse_property<'t>(
    ctx: &mut ParseContext<'t>,
    node: &mut KrsNode<'t>,
    operations: &mut Vec<ParsedOperation<'t>>,
) -> bool {
    let token = ctx.peek();
    let kind = node.kind;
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
        TokenType::Role if kind == NodeKind::User => {
            ctx.advance();
            let role = &mut node.properties.role;
            *role = read_string_value(ctx, token, "role").or(*role);
        }
        TokenType::Handles if matches!(kind, NodeKind::Client | NodeKind::Service) => {
            ctx.advance();
            let targets = parse_handles_list(ctx, token);
            node.properties.handles.extend(targets);
        }
        TokenType::Operations if kind == NodeKind::Resource => {
            ctx.advance();
            operations.extend(parse_operations_list(ctx, token));
        }
        TokenType::Delivers if kind == NodeKind::Service => {
            ctx.advance();
            let clients = parse_delivers_list(ctx, token, kind.name());
            node.properties.delivers.extend(clients);
        }
        TokenType::Role | TokenType::Handles | TokenType::Operations | TokenType::Delivers => {
            reject_misplaced_property(ctx, kind.name());
        }
        TokenType::Table if kind == NodeKind::Entity => {
            ctx.advance();
            node.table_ref = read_table_ref(ctx, token).or(node.table_ref);
        }
        TokenType::Table => {
            let loc = consume_rejected(ctx, read_table_ref);
            let params = unexpected(kind.name(), token);
            reject_construct(ctx, loc, "unexpected-token-in-block", params);
        }
        TokenType::Team => {
            // Its value goes with it, unless it is the source of the next line's edge.
            let loc = ctx.range(token.loc, None);
            reject_construct(ctx, loc, "team-property-removed", params![]);
            ctx.advance();
            read_value_after(ctx, token, STRING);
        }
        TokenType::Legend => handle_nested_legend(ctx, kind.name()),
        TokenType::Facet => reject_nested_facet_block(ctx, kind.name()),
        _ => return false,
    }
    true
}

/// Reads an edge, with or without its source. Returns false when none is next.
#[inline(never)]
fn parse_block_edge<'t>(
    ctx: &mut ParseContext<'t>,
    node: &mut KrsNode<'t>,
    parent_id: Option<&'t str>,
) -> bool {
    if is_arrow(ctx.peek()) && parent_id.is_some() {
        node.edges
            .extend(parse_edge(ctx, parent_id).map(|edge| *edge));
    } else if is_edge_start(ctx) {
        parse_explicit_edge(ctx, node, parent_id);
    } else {
        return false;
    }
    true
}

/// Reads the storage and capability lines only a client has. Returns false when
/// none is next.
#[inline(never)]
fn parse_client_entry<'t>(ctx: &mut ParseContext<'t>, node: &mut KrsNode<'t>) -> bool {
    if node.kind != NodeKind::Client {
        return false;
    }
    let properties = &mut node.properties;
    if ctx.at(TokenType::Resource) && opens_client_resource(ctx) {
        let resource = parse_client_resource(ctx);
        properties.resources.get_or_insert_default().push(resource);
    } else if ctx.at(TokenType::Capability) {
        let capability = parse_client_capability(ctx);
        let capabilities = properties.capabilities.get_or_insert_default();
        capabilities.extend(capability);
    } else {
        return false;
    }
    true
}

#[inline(never)]
fn place_boundary<'t>(ctx: &mut ParseContext<'t>, node: &mut KrsNode<'t>) {
    let block = parse_boundary_block(ctx);
    if hosts_boundary(node.kind) {
        node.boundaries.push(block);
    } else {
        let params = params!["parentKind" => node.kind.name()];
        reject_construct(ctx, block.loc, "boundary-not-in-context", params);
    }
}

/// An edge from another source is reported, and stays in the model.
fn parse_explicit_edge<'t>(
    ctx: &mut ParseContext<'t>,
    node: &mut KrsNode<'t>,
    parent_id: Option<&'t str>,
) {
    let Some(edge) = parse_edge(ctx, None) else {
        return;
    };
    if let Some(parent_id) = parent_id.filter(|&id| id != edge.from) {
        let params = params!["from" => edge.from, "parentId" => parent_id];
        reject_construct(ctx, edge.loc, "edge-source-mismatch", params);
    }
    node.edges.push(*edge);
}

/// Attaches a child that was read whole, or reports it and drops it with its
/// subtree where the kind has no place in the block.
#[inline(never)]
fn place_child<'t>(
    ctx: &mut ParseContext<'t>,
    parent: &mut KrsNode<'t>,
    child: Box<KrsNode<'t>>,
    keyword: &'t Token<'t>,
) {
    let kind = parent.kind;
    let in_system_only = child.kind.is_infra() && kind != NodeKind::System;
    let in_domain_only = child.kind == NodeKind::Entity && kind != NodeKind::Domain;
    if in_system_only || in_domain_only {
        reject_node(ctx, &child, kind.name());
    } else if kind == NodeKind::Entity {
        let params = unexpected("entity", keyword);
        reject_construct(ctx, child.loc, "unexpected-token-in-block", params);
    } else if can_contain(kind, child.kind) {
        parent.children.push(*child);
    } else {
        reject_node(ctx, &child, kind.name());
    }
}

fn is_client_resource_kind(value: &str) -> bool {
    matches!(
        value,
        "localStorage" | "sessionStorage" | "indexedDB" | "opfs" | "file" | "keychain"
    )
}

/// Whether `resource` opens a client's storage line: a storage kind follows, or
/// a misspelt one with a name after it or after an id on the same line.
fn opens_client_resource(ctx: &ParseContext<'_>) -> bool {
    let [kind, second, third] = [1, 2, 3].map(|ahead| ctx.peek_at(ahead));
    let second_is_id = (second.kind == TokenType::Identifier || is_keyword_type(second.kind))
        && second.loc.line == kind.loc.line;
    kind.kind == TokenType::Identifier
        && !opens_edge_on_later_line(ctx, ctx.peek(), 1)
        && (is_client_resource_kind(&kind.value)
            || second.kind == TokenType::StringLiteral
            || (second_is_id && third.kind == TokenType::StringLiteral))
}

/// Reads `resource <storageKind> [<Id>] "<name>"`.
fn parse_client_resource<'t>(ctx: &mut ParseContext<'t>) -> ClientResource<'t> {
    let start = ctx.expect(TokenType::Resource);
    let storage_kind = ctx.expect(TokenType::Identifier);
    let mut last = storage_kind;

    let mut id = None;
    let next = ctx.peek();
    // A quoted id needs its name on the line: a lone string is the name.
    let is_quoted_id = next.kind == TokenType::StringLiteral
        && ctx.peek_at(1).kind == TokenType::StringLiteral
        && ctx.peek_at(1).loc.line == end_line(next);
    if (next.kind == TokenType::Identifier || is_quoted_id)
        && !opens_edge_on_later_line(ctx, last, 0)
    {
        id = Some(&*ctx.advance().value);
        last = next;
    } else if is_keyword_type(next.kind) && next.loc.line == end_line(last) {
        // A keyword is no id. It is consumed, so the name after it is still read.
        let params = params!["got" => next.kind, "value" => next.text()];
        ctx.error("expected-identifier", params);
        ctx.advance();
        last = next;
    }

    let name = read_value_after(ctx, last, STRING);
    if name.is_none() {
        let params = params!["property" => "resource"];
        report_missing_value(ctx, start.loc, "expected-string-after", params);
    }
    let loc = ctx.range(start.loc, Some(name.unwrap_or(last).end_or_loc()));
    let name = name.map_or("", |name| &*name.value);
    let storage_kind = &*storage_kind.value;
    if !is_client_resource_kind(storage_kind) {
        let params = params!["kind" => storage_kind, "name" => name];
        reject_construct(ctx, loc, "client-resource-invalid-kind", params);
    }
    ClientResource {
        storage_kind,
        id,
        name,
        loc,
    }
}

/// Reads `capability <name>` and its optional block. Without a name it is read
/// whole and dropped.
fn parse_client_capability<'t>(ctx: &mut ParseContext<'t>) -> Option<ClientCapability<'t>> {
    let start = ctx.expect(TokenType::Capability);
    let first = read_value_after(ctx, start, &[TokenType::Identifier]);
    if first.is_none() {
        let params = params!["property" => "capability"];
        report_missing_value(ctx, start.loc, "expected-id-after", params);
    }
    let stitched = first.map(|first| stitch_kebab_tail(ctx, first));
    let mut end = stitched.as_ref().map_or(start, |&(_, end)| end);
    let mut label = None;
    let mut description = None;
    if ctx.eat(TokenType::LeftBrace) {
        while !ctx.at_block_end() {
            let token = ctx.peek();
            if ctx.eat(TokenType::Label) {
                label = read_string_value(ctx, token, "label").or(label);
            } else if ctx.eat(TokenType::Description) {
                description = Some(parse_description_value(ctx, token));
            } else if !reject_edge(ctx, "capability") {
                let params = unexpected("capability", token);
                ctx.error("unexpected-token-in-block", params);
                ctx.advance();
            }
        }
        end = ctx.expect(TokenType::RightBrace);
    }
    stitched.map(|(name, _)| ClientCapability {
        name,
        label,
        description,
        loc: ctx.range(start.loc, Some(end.loc)),
    })
}
