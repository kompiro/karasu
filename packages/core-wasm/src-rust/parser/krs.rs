//! `Parser.parse`: the top level of a file (`packages/core/src/parser/parser.ts`).

use super::deploy_parser::parse_deploy_block;
use super::edge_parser::{is_edge_start, parse_edge};
use super::infra_parser::parse_infra_block;
use super::legend_parser::parse_legend_block;
use super::node_parser::parse_node_decl;
use super::node_path::read_node_id_path_tail;
use super::org_parser::{parse_boundary_block, parse_facet_block, parse_organization_block};
use super::parse_context::{LinkCheck, ParseContext};
use super::property_readers::STRING;
use super::rejected_construct::reject_construct;
use super::{finalize_file, parse_context};
use crate::ast::{ImportDeclaration, KrsFile, NodeKind, PathTarget};
use crate::diagnostic::{Diagnostic, params};
use crate::lexer::krs::tokenize;
use crate::tokens::TokenType;
use serde::Serialize;

#[derive(Serialize)]
pub struct ParseResult<'a, 't> {
    value: &'a KrsFile<'t>,
    indexes: finalize_file::Indexes<'a>,
    diagnostics: Vec<Diagnostic<'t>>,
}

/// The declarations stand inside each other deeper than the parser follows.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TooDeep {
    pub too_deep_after: usize,
}

/// Parses `source` and hands the result to `done`, which it borrows from.
pub fn parse<T>(
    source: &str,
    file_path: Option<&str>,
    is_safe_link_url: LinkCheck,
    done: impl FnOnce(&ParseResult<'_, '_>) -> T,
) -> Result<T, TooDeep> {
    let tokens = tokenize(source);
    let mut ctx = ParseContext::new(&tokens, file_path, is_safe_link_url);
    let too_deep = TooDeep {
        too_deep_after: parse_context::MAX_DEPTH,
    };
    let file = parse_file(&mut ctx);
    if ctx.is_too_deep() {
        return Err(too_deep);
    }
    let mut diagnostics = ctx.into_diagnostics();
    let indexes = finalize_file::finalize_file(&file, &mut diagnostics);
    Ok(done(&ParseResult {
        value: &file,
        indexes,
        diagnostics,
    }))
}

fn parse_file<'t>(ctx: &mut ParseContext<'t>) -> KrsFile<'t> {
    let mut file = KrsFile::default();
    while !ctx.at(TokenType::Eof) {
        let token = ctx.peek();
        match token.kind {
            TokenType::AtImport => {
                ctx.advance();
                let path = ctx.expect(TokenType::StringLiteral);
                file.style_imports.push(&path.value);
            }
            TokenType::Import => file.node_imports.push(parse_node_import(ctx)),
            TokenType::System => file.systems.push(*parse_node_decl(ctx, NodeKind::System)),
            TokenType::Service => file.services.push(*parse_node_decl(ctx, NodeKind::Service)),
            TokenType::Client => file.clients.push(*parse_node_decl(ctx, NodeKind::Client)),
            TokenType::Domain => file.domains.push(*parse_node_decl(ctx, NodeKind::Domain)),
            TokenType::Database => {
                ctx.advance();
                let node = parse_infra_block(ctx, token, NodeKind::Database);
                file.databases.push(*node);
            }
            TokenType::Queue => {
                ctx.advance();
                let node = parse_infra_block(ctx, token, NodeKind::Queue);
                file.queues.push(*node);
            }
            TokenType::Storage => {
                ctx.advance();
                let node = parse_infra_block(ctx, token, NodeKind::Storage);
                file.storages.push(*node);
            }
            TokenType::Deploy => file.deploys.push(parse_deploy_block(ctx)),
            TokenType::Organization => file.organizations.push(parse_organization_block(ctx)),
            TokenType::Boundary => file.boundaries.push(parse_boundary_block(ctx)),
            TokenType::Facet => file.facets.push(parse_facet_block(ctx)),
            TokenType::Legend => file.legends.push(parse_legend_block(ctx)),
            // Declarations of a block's inside are read whole and dropped with one error.
            TokenType::User => {
                ctx.error("top-level-declaration", params!["construct" => "user"]);
                parse_node_decl(ctx, NodeKind::User);
            }
            TokenType::Entity => {
                let loc = parse_node_decl(ctx, NodeKind::Entity).loc;
                let params = params!["parentKind" => "top level"];
                reject_construct(ctx, loc, "entity-not-in-domain", params);
            }
            _ if is_edge_start(ctx) => {
                ctx.error("top-level-declaration", params!["construct" => "edge"]);
                parse_edge(ctx, None);
            }
            kind => {
                let params = params!["tokenType" => kind, "value" => token.text()];
                ctx.error("unexpected-token-root", params);
                ctx.advance();
            }
        }
    }
    file
}

/// Reads `import "file"` or `import { A, B.C } from "file"`.
fn parse_node_import<'t>(ctx: &mut ParseContext<'t>) -> ImportDeclaration<'t> {
    let start = ctx.advance();
    let next = ctx.peek();
    if STRING.contains(&next.kind) {
        ctx.advance();
        return ImportDeclaration {
            ids: Vec::new(),
            path: &next.value,
            loc: ctx.range(start.loc, Some(next.loc)),
        };
    }
    if !ctx.eat(TokenType::LeftBrace) {
        let params = params!["got" => next.kind, "value" => next.text()];
        ctx.error("expected-brace-or-string", params);
        return ImportDeclaration {
            ids: Vec::new(),
            path: "",
            loc: ctx.range(start.loc, None),
        };
    }
    let mut ids = Vec::new();
    while !ctx.at_block_end() {
        let first = ctx.peek();
        if !ctx.eat(TokenType::Identifier) {
            let params = params!["got" => first.kind, "value" => first.text()];
            ctx.error("expected-identifier", params);
            ctx.advance();
            continue;
        }
        let tail = read_node_id_path_tail(ctx, first, false);
        let mut last = tail.end;
        if let Some(dangling) = tail.dangling {
            // The token after the dot is skipped, and the entry's range takes it in.
            last = dangling.next;
            let params = params!["got" => last.kind, "value" => last.text()];
            ctx.error("expected-identifier", params);
            ctx.advance();
        }
        ids.push(PathTarget {
            path: tail.segments,
            loc: ctx.range(first.loc, Some(last.end_or_loc())),
        });
        ctx.eat(TokenType::Comma);
    }
    ctx.expect(TokenType::RightBrace);
    ctx.expect(TokenType::From);
    let path = ctx.expect(TokenType::StringLiteral);
    ImportDeclaration {
        ids,
        path: &path.value,
        loc: ctx.range(start.loc, Some(path.loc)),
    }
}

#[cfg(test)]
mod tests {
    use super::parse;
    use crate::parser::parse_context::MAX_DEPTH;

    /// Blocks that can hold themselves, each after what it has to stand in.
    const NESTING: [(&str, &str); 9] = [
        ("", "A -> B { "),
        ("", "A -> { "),
        ("", "system S { "),
        ("system S { ", "resource R { "),
        ("", "entity E { "),
        ("", "database D { "),
        ("storage T { ", "bucket B { "),
        ("", "boundary B { "),
        ("organization O { ", "team T { "),
    ];

    fn is_too_deep((before, block): (&str, &str), depth: usize) -> bool {
        let source = format!("{before}{}", block.repeat(depth));
        parse(&source, None, |_| true, |_| ()).is_err()
    }

    #[test]
    fn every_block_that_can_hold_itself_has_the_depth_limit() {
        let check = || {
            for block in NESTING {
                assert!(!is_too_deep(block, MAX_DEPTH - 1), "{block:?}");
                // A top-level infra block is not counted.
                assert!(is_too_deep(block, MAX_DEPTH + 2), "{block:?}");
                assert!(is_too_deep(block, 20_000), "{block:?}");
            }
        };
        // A build without optimization needs more stack than a test thread has.
        let thread = std::thread::Builder::new().stack_size(256 << 20);
        thread.spawn(check).unwrap().join().unwrap();
    }
}
