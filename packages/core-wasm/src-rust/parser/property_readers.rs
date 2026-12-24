//! The readers of property values, shared by every block
//! (`packages/core/src/parser/property-readers.ts`).

use super::node_path::{
    end_line, is_id_or_string, opens_edge_on_later_line, read_node_id_path_tail,
};
use super::parse_context::ParseContext;
use super::rejected_construct::{reject_construct, reject_property, unexpected};
use crate::ast::{ChildRef, LinkEntry, PathTarget};
use crate::diagnostic::{Params, Severity, params};
use crate::spec::operations::is_recognized_resource_operation;
use crate::tokens::{SourceLocation, Token, TokenType};

/// An entry of `operations` before the resource it is on judges it.
pub struct ParsedOperation<'t> {
    pub verb: &'t str,
    /// What follows `:`, and where the verb is. Empty when nothing does.
    pub decoration: Option<(Vec<DecorationItem<'t>>, SourceLocation)>,
}

pub struct DecorationItem<'t> {
    pub value: &'t str,
    pub recognized: bool,
}

/// Reads the value that `after` requires, or consumes nothing when it is
/// missing: the next token is of another kind, or opens an edge on a later line.
pub fn read_value_after<'t>(
    ctx: &mut ParseContext<'t>,
    after: &Token<'t>,
    kinds: &[TokenType],
) -> Option<&'t Token<'t>> {
    let there = kinds.contains(&ctx.peek().kind) && !opens_edge_on_later_line(ctx, after, 0);
    there.then(|| ctx.advance())
}

pub const ID: &[TokenType] = &[TokenType::Identifier, TokenType::StringLiteral];
pub const STRING: &[TokenType] = &[TokenType::StringLiteral];

/// Reports a missing value from `start` through the token read last, which is
/// where the value has to be written.
pub fn report_missing_value<'t>(
    ctx: &mut ParseContext<'t>,
    start: SourceLocation,
    code: &'static str,
    params: Params<'t>,
) {
    let end = ctx.previous().map(Token::end_or_loc);
    let loc = ctx.range(start, end);
    reject_construct(ctx, loc, code, params);
}

/// Reads the string `property` requires, its keyword having just been consumed.
pub fn read_string_value<'t>(
    ctx: &mut ParseContext<'t>,
    keyword: &'t Token<'t>,
    property: &'static str,
) -> Option<&'t str> {
    let value = read_value_after(ctx, keyword, STRING);
    if value.is_none() {
        let params = params!["property" => property];
        report_missing_value(ctx, keyword.loc, "expected-string-after", params);
    }
    value.map(|value| &*value.value)
}

/// A missing description is reported and is the empty string.
pub fn parse_description_value<'t>(ctx: &mut ParseContext<'t>, keyword: &'t Token<'t>) -> &'t str {
    let kinds = [TokenType::TripleQuote, TokenType::StringLiteral];
    if let Some(value) = read_value_after(ctx, keyword, &kinds) {
        return &value.value;
    }
    let params = params!["property" => "description"];
    report_missing_value(ctx, keyword.loc, "expected-string-after", params);
    ""
}

/// Reads the label of an edge or a link. One on a later line that opens no edge
/// is reported, and is still the label.
pub fn read_optional_label<'t>(
    ctx: &mut ParseContext<'t>,
    after: &'t Token<'t>,
    construct: &'static str,
) -> Option<&'t Token<'t>> {
    let label = read_value_after(ctx, after, STRING)?;
    if label.loc.line > end_line(after) {
        let loc = ctx.range(label.loc, Some(label.end_or_loc()));
        let params = params!["construct" => construct];
        reject_construct(ctx, loc, "label-on-later-line", params);
    }
    Some(label)
}

/// Reads a link after its keyword. A URL the host refuses is a warning, and the
/// link stays in the model. The host adds the scheme to the diagnostic.
pub fn parse_link<'t>(ctx: &mut ParseContext<'t>, keyword: &'t Token<'t>) -> Option<LinkEntry<'t>> {
    let start = ctx.peek().loc;
    let Some(url) = read_value_after(ctx, keyword, STRING) else {
        let params = params!["property" => "link"];
        report_missing_value(ctx, keyword.loc, "expected-string-after", params);
        return None;
    };
    let label = read_optional_label(ctx, url, "link");
    let loc = ctx.range(start, Some(label.unwrap_or(url).loc));
    if !(ctx.is_safe_link_url)(&url.value) {
        ctx.report(
            Severity::Warning,
            "link-url-scheme-not-allowed",
            params!["url" => url.text()],
            loc,
        );
    }
    Some(LinkEntry {
        url: &url.value,
        label: label.map(|label| &*label.value),
        loc,
    })
}

/// Walks `<element>[, <element>]*` after a keyword. [`next`](Self::next) returns
/// the token that opens each element, and the caller consumes the rest of the
/// element before it asks again.
///
/// Every separator and element sits on the line where the element before it
/// ended, so the list never takes the next line. A separator without an element
/// is reported once, and the list goes on after it.
pub struct CommaSeparated<'t> {
    keyword: &'t Token<'t>,
    property: &'static str,
    line: u32,
    state: ListState<'t>,
}

enum ListState<'t> {
    First,
    InElement,
    AfterComma(&'t Token<'t>),
    Done,
}

impl<'t> CommaSeparated<'t> {
    pub fn new(keyword: &'t Token<'t>, property: &'static str) -> Self {
        Self {
            keyword,
            property,
            line: keyword.loc.line,
            state: ListState::First,
        }
    }

    pub fn next(&mut self, ctx: &mut ParseContext<'t>) -> Option<&'t Token<'t>> {
        if let ListState::InElement = self.state {
            self.line = ctx.previous().unwrap_or(self.keyword).loc.line;
            self.state = self.eat_comma(ctx);
        }
        let after_comma = match self.state {
            ListState::Done => return None,
            ListState::AfterComma(comma) => Some(comma),
            _ => None,
        };
        if !self.at_element(ctx) {
            let leading = ctx.peek();
            let anchor = after_comma.unwrap_or(if self.at_comma(ctx) {
                leading
            } else {
                self.keyword
            });
            let loc = ctx.range(anchor.loc, anchor.end);
            let params = params!["property" => self.property];
            reject_construct(ctx, loc, "expected-id-after", params);
            let mut swallowed = false;
            while self.at_comma(ctx) {
                ctx.advance();
                swallowed = true;
            }
            if !swallowed || !self.at_element(ctx) {
                self.state = ListState::Done;
                return None;
            }
        }
        self.state = ListState::InElement;
        Some(ctx.advance())
    }

    fn eat_comma(&self, ctx: &mut ParseContext<'t>) -> ListState<'t> {
        if self.at_comma(ctx) {
            ListState::AfterComma(ctx.advance())
        } else {
            ListState::Done
        }
    }

    fn at_comma(&self, ctx: &ParseContext<'t>) -> bool {
        ctx.at(TokenType::Comma) && ctx.peek().loc.line == self.line
    }

    fn at_element(&self, ctx: &ParseContext<'t>) -> bool {
        is_id_or_string(ctx.peek()) && ctx.peek().loc.line == self.line
    }
}

/// Reads the rest of a reference whose first segment has been consumed. One
/// with a dangling dot is reported and dropped.
pub fn read_reference_path_element<'t>(
    ctx: &mut ParseContext<'t>,
    first: &'t Token<'t>,
    property: &'static str,
) -> Option<PathTarget<'t>> {
    let tail = read_node_id_path_tail(ctx, first, true);
    let loc = ctx.range(first.loc, Some(tail.last().end_or_loc()));
    if tail.dangling.is_some() {
        let params = params!["property" => property];
        reject_construct(ctx, loc, "expected-id-after", params);
        return None;
    }
    Some(PathTarget {
        path: tail.segments,
        loc,
    })
}

/// Reads `verb` and `verb:crud[,crud]*` entries. What is wrong with a
/// decoration is reported by the resource, which has the id the message needs.
pub fn parse_operations_list<'t>(
    ctx: &mut ParseContext<'t>,
    keyword: &'t Token<'t>,
) -> Vec<ParsedOperation<'t>> {
    let mut operations = Vec::new();
    let mut list = CommaSeparated::new(keyword, "operations");
    while let Some(verb) = list.next(ctx) {
        operations.push(parse_one_operation(ctx, verb));
    }
    operations
}

fn parse_one_operation<'t>(
    ctx: &mut ParseContext<'t>,
    verb_token: &'t Token<'t>,
) -> ParsedOperation<'t> {
    let verb = &*verb_token.value;
    if !ctx.at(TokenType::Colon) {
        return ParsedOperation {
            verb,
            decoration: None,
        };
    }
    let colon = ctx.advance();
    let mut items = Vec::new();
    if is_id_or_string(ctx.peek()) && !opens_edge_on_later_line(ctx, colon, 0) {
        items.push(consume_decoration_item(ctx));
        // The comma belongs to the decoration unless a decorated verb follows it.
        while ctx.at(TokenType::Comma)
            && is_id_or_string(ctx.peek_at(1))
            && ctx.peek_at(2).kind != TokenType::Colon
            && !opens_edge_on_later_line(ctx, ctx.peek(), 1)
        {
            ctx.advance();
            items.push(consume_decoration_item(ctx));
        }
    }
    ParsedOperation {
        verb,
        decoration: Some((items, verb_token.loc)),
    }
}

fn consume_decoration_item<'t>(ctx: &mut ParseContext<'t>) -> DecorationItem<'t> {
    let value = &*ctx.advance().value;
    DecorationItem {
        value,
        recognized: is_recognized_resource_operation(value),
    }
}

pub fn parse_handles_list<'t>(
    ctx: &mut ParseContext<'t>,
    keyword: &'t Token<'t>,
) -> Vec<PathTarget<'t>> {
    let mut targets = Vec::new();
    let mut list = CommaSeparated::new(keyword, "handles");
    while let Some(first) = list.next(ctx) {
        targets.extend(read_reference_path_element(ctx, first, "handles"));
    }
    targets
}

/// Reads the id the token read last requires, or reports it missing from `start`.
pub fn parse_id_or_string<'t>(
    ctx: &mut ParseContext<'t>,
    context: &'static str,
    start: SourceLocation,
) -> Option<&'t Token<'t>> {
    let value = ctx
        .previous()
        .and_then(|after| read_value_after(ctx, after, ID));
    if value.is_none() {
        let params = params!["context" => context];
        report_missing_value(ctx, start, "expected-id-or-string", params);
    }
    value
}

/// Reads the `<Infra>.<Leaf>` of an entity's `table`. The id has to start on
/// the keyword's line, and a malformed mapping is one error and no mapping.
pub fn read_table_ref<'t>(
    ctx: &mut ParseContext<'t>,
    keyword: &'t Token<'t>,
) -> Option<ChildRef<'t>> {
    let table = || params!["property" => "table"];
    if !is_id_or_string(ctx.peek()) {
        let params = params!["context" => "entity table infra id"];
        ctx.error("expected-id-or-string", params);
        // A stray `.<id>` belongs to the same mistake.
        if ctx.eat(TokenType::Dot) && is_id_or_string(ctx.peek()) {
            ctx.advance();
        }
        return None;
    }
    if ctx.peek().loc.line != keyword.loc.line {
        let loc = ctx.range(keyword.loc, keyword.end);
        reject_construct(ctx, loc, "expected-id-after", table());
        return None;
    }
    let first = ctx.advance();
    let tail = read_node_id_path_tail(ctx, first, true);
    if tail.is_past_leaf() {
        let loc = ctx.range(keyword.loc, Some(tail.last().end_or_loc()));
        reject_construct(ctx, loc, "infra-path-too-long", table());
        return None;
    }
    if let [parent, child] = tail.segments[..] {
        return Some(ChildRef { parent, child });
    }
    ctx.error("expected-id-after", table());
    None
}

/// Reads the client ids after `delivers`. A dotted path is no client id: it is
/// read whole, reported once and left out.
pub fn parse_delivers_list<'t>(
    ctx: &mut ParseContext<'t>,
    keyword: &'t Token<'t>,
    block_kind: &'static str,
) -> Vec<&'t str> {
    let mut clients = Vec::new();
    let mut list = CommaSeparated::new(keyword, "delivers");
    while let Some(first) = list.next(ctx) {
        let dot = ctx.peek();
        if dot.kind != TokenType::Dot {
            clients.push(&*first.value);
            continue;
        }
        read_node_id_path_tail(ctx, first, true);
        let last = ctx.previous().unwrap_or(first);
        let loc = ctx.range(first.loc, Some(last.end_or_loc()));
        let params = unexpected(block_kind, dot);
        reject_construct(ctx, loc, "unexpected-token-in-block", params);
    }
    clients
}

/// Rejects a `role`, `handles`, `operations` or `delivers` on a kind that does
/// not take it, value included. Returns false when the next token is none.
pub fn reject_misplaced_property(ctx: &mut ParseContext<'_>, node_kind: &'static str) -> bool {
    match ctx.peek().kind {
        TokenType::Role => reject_property(ctx, "role", node_kind, |ctx, keyword| {
            read_value_after(ctx, keyword, STRING);
        }),
        TokenType::Handles => reject_property(ctx, "handles", node_kind, parse_handles_list),
        TokenType::Operations => {
            reject_property(ctx, "operations", node_kind, parse_operations_list);
        }
        TokenType::Delivers => reject_property(ctx, "delivers", node_kind, |ctx, keyword| {
            parse_delivers_list(ctx, keyword, node_kind)
        }),
        _ => return false,
    }
    true
}
