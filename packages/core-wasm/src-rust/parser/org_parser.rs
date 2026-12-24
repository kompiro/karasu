//! `organization`, `team` and `member`, and the groupings that cut across
//! views: `boundary` and `facet` (`packages/core/src/parser/org-parser.ts`).

use std::collections::HashSet;

use super::annotation_parser::parse_annotations;
use super::legend_parser::handle_nested_legend;
use super::node_parser::{MISSING_ID, try_parse_node_decl};
use super::node_path::{opens_edge_on_later_line, read_node_id_path_tail};
use super::parse_context::ParseContext;
use super::property_readers::{
    CommaSeparated, ID, parse_description_value, parse_id_or_string, parse_link, read_string_value,
    read_value_after, reject_misplaced_property, report_missing_value,
};
use super::rejected_construct::{reject_construct, reject_edge, reject_node, unexpected};
use crate::ast::{
    AnnotationParams, BoundaryBlock, CommonProperties, FacetBlock, MemberNode, MemberProperties,
    NodeIdPath, OrgNode, OrganizationBlock, SourceRange, TeamNode, TeamProperties,
};
use crate::diagnostic::params;
use crate::tokens::{Token, TokenType};

/// What stands before the `{` of one of these blocks.
struct BlockHead<'t> {
    start: &'t Token<'t>,
    id: &'t str,
    /// The range of a declaration that stops at its keyword: the id is missing
    /// and the next line opens an edge, so there is no body to read.
    keyword_only: Option<SourceRange<'t>>,
}

fn parse_block_head<'t>(ctx: &mut ParseContext<'t>, construct: &'static str) -> BlockHead<'t> {
    let start = ctx.advance();
    let id = parse_id_or_string(ctx, construct, start.loc);
    let stops = id.is_none() && opens_next_edge(ctx);
    BlockHead {
        start,
        id: id.map_or(MISSING_ID, |id| &id.value),
        keyword_only: stops.then(|| ctx.range(start.loc, Some(start.end_or_loc()))),
    }
}

/// Whether the next token is the source of an edge on a later line.
fn opens_next_edge(ctx: &ParseContext<'_>) -> bool {
    ctx.previous()
        .is_some_and(|last| opens_edge_on_later_line(ctx, last, 0))
}

/// Reports and consumes the label form `<kw> <id> "<label>"`, which was removed.
fn parse_retired_positional_label<'t>(
    ctx: &mut ParseContext<'t>,
    construct: &'static str,
) -> Option<&'t str> {
    if !ctx.at(TokenType::StringLiteral) || opens_next_edge(ctx) {
        return None;
    }
    ctx.error(
        "positional-label-removed",
        params!["construct" => construct],
    );
    Some(&ctx.advance().value)
}

/// Reads a `label`, `description` or `link`. Returns false when none is next.
fn parse_common_property<'t>(
    ctx: &mut ParseContext<'t>,
    label: &mut Option<&'t str>,
    properties: &mut CommonProperties<'t>,
) -> bool {
    let token = ctx.peek();
    if ctx.eat(TokenType::Label) {
        *label = read_string_value(ctx, token, "label").or(*label);
    } else if ctx.eat(TokenType::Description) {
        properties.description = Some(parse_description_value(ctx, token));
    } else if ctx.eat(TokenType::Link) {
        properties.links.extend(parse_link(ctx, token));
    } else {
        return false;
    }
    true
}

/// Reports the next token as one the block does not take. An edge goes whole.
fn reject_entry(ctx: &mut ParseContext<'_>, block_kind: &'static str) {
    if !reject_edge(ctx, block_kind) {
        let params = unexpected(block_kind, ctx.peek());
        ctx.error("unexpected-token-in-block", params);
        ctx.advance();
    }
}

/// Reads the reference after `owns` or `contains`. One with a dangling dot is
/// reported and not recorded.
fn parse_reference_line<'t>(
    ctx: &mut ParseContext<'t>,
    property: &'static str,
) -> Option<NodeIdPath<'t>> {
    let keyword = ctx.advance();
    let params = params!["property" => property];
    let Some(first) = read_value_after(ctx, keyword, ID) else {
        report_missing_value(ctx, keyword.loc, "expected-id-after", params);
        return None;
    };
    let tail = read_node_id_path_tail(ctx, first, true);
    if tail.dangling.is_some() {
        ctx.error("expected-id-after", params);
        return None;
    }
    Some(tail.segments)
}

pub fn parse_organization_block<'t>(ctx: &mut ParseContext<'t>) -> OrganizationBlock<'t> {
    let head = parse_block_head(ctx, "organization");
    let mut organization = OrganizationBlock {
        id: head.id,
        label: None,
        properties: CommonProperties::default(),
        teams: Vec::new(),
        loc: ctx.range(head.start.loc, None),
    };
    if let Some(loc) = head.keyword_only {
        organization.loc = loc;
        return organization;
    }
    organization.label = parse_retired_positional_label(ctx, "organization");
    ctx.expect(TokenType::LeftBrace);
    while !ctx.at_block_end() {
        let OrganizationBlock {
            label, properties, ..
        } = &mut organization;
        if parse_common_property(ctx, label, properties) {
            continue;
        }
        match ctx.peek().kind {
            TokenType::Team => organization.teams.push(parse_team_block(ctx)),
            TokenType::Legend => handle_nested_legend(ctx, "organization"),
            _ => reject_entry(ctx, "organization"),
        }
    }
    organization.loc.end = ctx.expect(TokenType::RightBrace).loc;
    report_repeated_team_ids(ctx, &organization);
    organization
}

pub fn parse_boundary_block<'t>(ctx: &mut ParseContext<'t>) -> BoundaryBlock<'t> {
    ctx.nested(|ctx| {
        let head = parse_block_head(ctx, "boundary");
        let mut block = BoundaryBlock {
            kind: "boundary",
            id: head.id,
            label: None,
            properties: CommonProperties::default(),
            contains: Vec::new(),
            loc: ctx.range(head.start.loc, None),
        };
        if let Some(loc) = head.keyword_only {
            block.loc = loc;
            return block;
        }
        // Unlike the organization blocks, the value is dropped.
        parse_retired_positional_label(ctx, "boundary");
        ctx.expect(TokenType::LeftBrace);
        while !ctx.at_block_end() {
            if !parse_common_property(ctx, &mut block.label, &mut block.properties) {
                parse_boundary_entry(ctx, &mut block.contains);
            }
        }
        block.loc.end = ctx.expect(TokenType::RightBrace).loc;
        block
    })
}

/// Reads a `contains`, or drops a declaration written in its place whole.
fn parse_boundary_entry<'t>(ctx: &mut ParseContext<'t>, contains: &mut Vec<NodeIdPath<'t>>) {
    let token = ctx.peek();
    if token.kind == TokenType::Contains {
        contains.extend(parse_reference_line(ctx, "contains"));
    } else if token.kind == TokenType::Boundary {
        let loc = parse_boundary_block(ctx).loc;
        let params = unexpected("boundary", token);
        reject_construct(ctx, loc, "unexpected-token-in-block", params);
    } else if let Some(node) = try_parse_node_decl(ctx) {
        reject_node(ctx, &node, "boundary");
    } else if !reject_misplaced_property(ctx, "boundary") {
        reject_entry(ctx, "boundary");
    }
}

pub fn parse_facet_block<'t>(ctx: &mut ParseContext<'t>) -> FacetBlock<'t> {
    let head = parse_block_head(ctx, "facet");
    let mut block = FacetBlock {
        kind: "facet",
        id: head.id,
        label: None,
        properties: CommonProperties::default(),
        loc: ctx.range(head.start.loc, None),
    };
    if let Some(loc) = head.keyword_only {
        block.loc = loc;
        return block;
    }
    parse_retired_positional_label(ctx, "facet");
    ctx.expect(TokenType::LeftBrace);
    while !ctx.at_block_end() {
        if parse_common_property(ctx, &mut block.label, &mut block.properties)
            || reject_edge(ctx, "facet")
        {
            continue;
        }
        // One error for the whole clause: it runs to the next property.
        let params = unexpected("facet", ctx.peek());
        ctx.error("unexpected-token-in-block", params);
        ctx.advance();
        while !matches!(
            ctx.peek().kind,
            TokenType::Label
                | TokenType::Description
                | TokenType::Link
                | TokenType::RightBrace
                | TokenType::Eof
        ) {
            ctx.advance();
        }
    }
    block.loc.end = ctx.expect(TokenType::RightBrace).loc;
    block
}

/// Appends the ids of one `facets` line. A repeated id counts once.
pub fn parse_facets_list<'t>(
    ctx: &mut ParseContext<'t>,
    keyword: &'t Token<'t>,
    facets: &mut Vec<&'t str>,
) {
    let mut list = CommaSeparated::new(keyword, "facets");
    while let Some(facet) = list.next(ctx) {
        if !facets.contains(&&*facet.value) {
            facets.push(&facet.value);
        }
    }
}

/// Reads a `facet` block inside a node block whole and reports its place only.
pub fn reject_nested_facet_block(ctx: &mut ParseContext<'_>, block_kind: &'static str) {
    let token = ctx.peek();
    let loc = ctx.discard_diagnostics(parse_facet_block).loc;
    let params = unexpected(block_kind, token);
    reject_construct(ctx, loc, "unexpected-token-in-block", params);
}

fn parse_team_block<'t>(ctx: &mut ParseContext<'t>) -> TeamNode<'t> {
    ctx.nested(|ctx| {
        let head = parse_block_head(ctx, "team");
        let mut team = TeamNode {
            kind: "team",
            id: head.id,
            label: None,
            annotations: Vec::new(),
            annotation_params: AnnotationParams::default(),
            properties: TeamProperties::default(),
            children: Vec::new(),
            loc: ctx.range(head.start.loc, None),
        };
        if let Some(loc) = head.keyword_only {
            team.loc = loc;
            return team;
        }
        team.label = parse_retired_positional_label(ctx, "team");
        (team.annotations, team.annotation_params) = parse_annotations(ctx);
        ctx.expect(TokenType::LeftBrace);
        while !ctx.at_block_end() {
            if parse_common_property(ctx, &mut team.label, &mut team.properties.common) {
                continue;
            }
            match ctx.peek().kind {
                TokenType::Owns => {
                    let owned = parse_reference_line(ctx, "owns");
                    team.properties.owns.extend(owned);
                }
                TokenType::Member => {
                    team.children.push(OrgNode::Member(parse_member_block(ctx)));
                }
                TokenType::Team => team.children.push(OrgNode::Team(parse_team_block(ctx))),
                TokenType::Legend => handle_nested_legend(ctx, "team"),
                _ => reject_entry(ctx, "team"),
            }
        }
        team.loc.end = ctx.expect(TokenType::RightBrace).loc;
        team
    })
}

fn parse_member_block<'t>(ctx: &mut ParseContext<'t>) -> MemberNode<'t> {
    let head = parse_block_head(ctx, "member");
    let mut member = MemberNode {
        kind: "member",
        id: head.id,
        label: None,
        properties: MemberProperties::default(),
        children: [],
        loc: ctx.range(head.start.loc, None),
    };
    if let Some(loc) = head.keyword_only {
        member.loc = loc;
        return member;
    }
    member.label = parse_retired_positional_label(ctx, "member");
    ctx.expect(TokenType::LeftBrace);
    let properties = &mut member.properties;
    while !ctx.at_block_end() {
        let token = ctx.peek();
        if parse_common_property(ctx, &mut member.label, &mut properties.common) {
            continue;
        }
        if ctx.eat(TokenType::Slack) {
            properties.slack = read_string_value(ctx, token, "slack").or(properties.slack);
        } else if ctx.eat(TokenType::Github) {
            properties.github = read_string_value(ctx, token, "github").or(properties.github);
        } else if token.kind == TokenType::Legend {
            handle_nested_legend(ctx, "member");
        } else {
            reject_entry(ctx, "member");
        }
    }
    member.loc.end = ctx.expect(TokenType::RightBrace).loc;
    member
}

/// Reports each team whose id an earlier team of the organization has.
fn report_repeated_team_ids<'t>(ctx: &mut ParseContext<'t>, organization: &OrganizationBlock<'t>) {
    let mut seen = HashSet::new();
    for team in organization.all_teams() {
        if !seen.insert(team.id) {
            let params = params!["teamId" => team.id];
            reject_construct(ctx, team.loc, "duplicate-team-id", params);
        }
    }
}
