//! `packages/core/src/parser/node-path.ts`

use super::parse_context::ParseContext;
use crate::ast::NodeIdPath;
use crate::formatter::quote_id::push_quoted_id;
use crate::tokens::{Token, TokenType};

/// Whether the token `ahead` of the cursor is the source of an edge that starts
/// on a later line than `after` ends on, with its arrow on the line it ends on.
///
/// The lexer drops newlines, so a reader of an optional or missing value would
/// otherwise take the first word of the next statement.
pub fn opens_edge_on_later_line(ctx: &ParseContext<'_>, after: &Token<'_>, ahead: usize) -> bool {
    let next = ctx.peek_at(ahead);
    let arrow = ctx.peek_at(ahead + 1);
    next.loc.line > end_line(after)
        && is_id_or_string(next)
        && is_arrow(arrow)
        && arrow.loc.line == end_line(next)
}

/// Accepts an identifier or a string literal wherever an id may be written.
pub fn is_id_or_string(token: &Token<'_>) -> bool {
    matches!(token.kind, TokenType::Identifier | TokenType::StringLiteral)
}

pub fn is_arrow(token: &Token<'_>) -> bool {
    matches!(token.kind, TokenType::Arrow | TokenType::DashedArrow)
}

pub fn end_line(token: &Token<'_>) -> u32 {
    token.end_or_loc().line
}

pub struct NodeIdPathTail<'t> {
    pub segments: NodeIdPath<'t>,
    /// The last segment's token.
    pub end: &'t Token<'t>,
    pub dangling: Option<Dangling<'t>>,
}

/// A `.` that no segment follows.
pub struct Dangling<'t> {
    /// The token after it, which is not consumed.
    pub next: &'t Token<'t>,
    pub dot: &'t Token<'t>,
}

/// Reads `.B.C` after `first`. A segment may be a string only where the caller
/// says so. How a dangling dot is reported differs per caller, so it is
/// returned and not reported.
pub fn read_node_id_path_tail<'t>(
    ctx: &mut ParseContext<'t>,
    first: &'t Token<'t>,
    accept_strings: bool,
) -> NodeIdPathTail<'t> {
    let mut segments = vec![&*first.value];
    let mut end = first;
    while ctx.at(TokenType::Dot) {
        let dot = ctx.advance();
        let next = ctx.peek();
        let is_segment = next.kind == TokenType::Identifier
            || (accept_strings && next.kind == TokenType::StringLiteral);
        if !is_segment || opens_edge_on_later_line(ctx, dot, 0) {
            return NodeIdPathTail {
                segments,
                end,
                dangling: Some(Dangling { next, dot }),
            };
        }
        ctx.advance();
        segments.push(&next.value);
        end = next;
    }
    NodeIdPathTail {
        segments,
        end,
        dangling: None,
    }
}

impl<'t> NodeIdPathTail<'t> {
    /// Whether an `<Infra>.<Leaf>` reference goes on past its leaf.
    pub fn is_past_leaf(&self) -> bool {
        self.segments.len() > 2 || (self.segments.len() == 2 && self.dangling.is_some())
    }

    /// The dangling dot, or the last segment.
    pub fn last(&self) -> &'t Token<'t> {
        self.dangling
            .as_ref()
            .map_or(self.end, |dangling| dangling.dot)
    }
}

/// The dotted join, for messages only: two paths can have the same one.
pub fn node_path_key<S: AsRef<str>>(segments: &[S]) -> String {
    let mut key = String::new();
    for (at, segment) in segments.iter().enumerate() {
        if at > 0 {
            key.push('.');
        }
        key.push_str(segment.as_ref());
    }
    key
}

/// The join that names one path only: a segment that would blur it is quoted.
pub fn node_path_ref_id<S: AsRef<str>>(segments: &[S]) -> String {
    let mut key = String::new();
    for (at, segment) in segments.iter().enumerate() {
        if at > 0 {
            key.push('.');
        }
        let segment = segment.as_ref();
        if segment.is_empty() || segment.contains(['"', '\\', '.']) {
            push_quoted_id(&mut key, segment);
        } else {
            key.push_str(segment);
        }
    }
    key
}

/// The path [`node_path_ref_id`] made the text of.
pub fn parse_node_path_ref_id(text: &str) -> Vec<String> {
    let mut segments = Vec::new();
    let mut chars = text.chars().peekable();
    while chars.peek().is_some() {
        let mut segment = String::new();
        if chars.next_if_eq(&'"').is_some() {
            while let Some(ch) = chars.next().filter(|&ch| ch != '"') {
                segment.push(match ch {
                    '\\' => chars.next().unwrap_or(ch),
                    _ => ch,
                });
            }
        }
        // A quoted segment ends at the dot already.
        while let Some(ch) = chars.next().filter(|&ch| ch != '.') {
            segment.push(ch);
        }
        segments.push(segment);
    }
    segments
}

#[cfg(test)]
mod tests {
    use super::{node_path_ref_id, parse_node_path_ref_id};

    #[test]
    fn a_path_is_read_back_from_its_text() {
        for path in [
            &["Shop", "Api"][..],
            &["a.b", "c"],
            &["", "say \"hi\"", "back\\slash."],
            &[],
        ] {
            assert_eq!(parse_node_path_ref_id(&node_path_ref_id(path)), path);
        }
    }
}
