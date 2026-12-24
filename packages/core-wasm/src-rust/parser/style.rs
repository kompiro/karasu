//! `StyleParser.parse` (`packages/core/src/parser/style-parser.ts`).

use std::mem::take;

use super::parse_context::PAST_THE_END;
use super::style_source_range::{Word, is_adjacent_identifier, token_end};
use super::style_trivia::split_same_line_trivia;
use super::style_value_node::{build_value_node, classify_ident_atom, dashed_identifier};
use crate::ast::SourceRange;
use crate::diagnostic::{Diagnostic, Param, Params, Severity, params};
use crate::formatter::quote_string::push_quoted_string;
use crate::lexer::style::tokenize;
use crate::ordered_map::OrderedMap;
use crate::style::edge_endpoint_literal::edge_base_form;
use crate::style_ast::{DeclarationTrivia, Record, RuleSet, StyleParse, StyleSelector, ValueNode};
use crate::tokens::{SourceLocation, Token, TokenType, Trivia};

/// Parses `source` and hands the result to `done`, which it borrows from. The
/// host adds the id of the sheet, which nothing here depends on.
pub fn parse<T>(
    source: &str,
    file_path: Option<&str>,
    done: impl FnOnce(&StyleParse<'_>) -> T,
) -> T {
    let mut tokens = tokenize(source);
    let trivia = tokens
        .iter_mut()
        .map(|token| token.leading_trivia.take().unwrap_or_default())
        .collect();
    let mut parser = StyleParser {
        tokens: &tokens,
        trivia,
        pos: 0,
        diagnostics: Vec::new(),
        file: file_path,
    };
    let mut rule_sets = Vec::new();
    while !parser.at(TokenType::Eof) {
        rule_sets.push(parser.parse_rule_set());
    }
    let trailing_trivia = parser.take_trivia();
    done(&StyleParse {
        rule_sets,
        trailing_trivia,
        diagnostics: parser.diagnostics,
    })
}

struct StyleParser<'t> {
    tokens: &'t [Token<'t>],
    /// The trivia before each token, until a construct takes it.
    trivia: Vec<Vec<Trivia<'t>>>,
    pos: usize,
    diagnostics: Vec<Diagnostic<'t>>,
    file: Option<&'t str>,
}

/// The declarations of one rule set, by property name.
#[derive(Default)]
struct Declarations<'t> {
    /// Every declaration, with its place and comments.
    all: OrderedMap<&'t str, (SourceRange<'t>, DeclarationTrivia<'t>)>,
    /// The last value of each property that was not refused. A property can
    /// stand in another place here than in `all`.
    values: OrderedMap<&'t str, (String, ValueNode<'t>)>,
}

impl<'t> StyleParser<'t> {
    fn peek(&self) -> &'t Token<'t> {
        self.peek_at(0)
    }

    fn peek_at(&self, ahead: usize) -> &'t Token<'t> {
        self.tokens.get(self.pos + ahead).unwrap_or(&PAST_THE_END)
    }

    fn at(&self, kind: TokenType) -> bool {
        self.peek().kind == kind
    }

    fn advance(&mut self) -> &'t Token<'t> {
        let token = self.peek();
        self.pos += 1;
        token
    }

    fn eat(&mut self, kind: TokenType) -> bool {
        let found = self.at(kind);
        if found {
            self.advance();
        }
        found
    }

    /// Consumes a token of `kind`, or reports the one that is there and leaves it.
    fn expect(&mut self, kind: TokenType) -> &'t Token<'t> {
        let token = self.peek();
        if token.kind != kind {
            self.report_mismatch(kind, token);
            return token;
        }
        self.advance()
    }

    /// Takes the trivia before the next token, so no other construct gets it.
    fn take_trivia(&mut self) -> Vec<Trivia<'t>> {
        self.trivia.get_mut(self.pos).map(take).unwrap_or_default()
    }

    /// Takes the comments before the next token that stand on `line`.
    fn take_same_line_trivia(&mut self, line: u32) -> Vec<Trivia<'t>> {
        let trivia = self.trivia.get_mut(self.pos);
        trivia.map_or_else(Vec::new, |trivia| split_same_line_trivia(trivia, line))
    }

    fn range(&self, start: SourceLocation, end: SourceLocation) -> SourceRange<'t> {
        SourceRange {
            start,
            end,
            file: self.file,
        }
    }

    fn report(&mut self, code: &'static str, params: Params<'t>, at: &Token<'_>) {
        let loc = self.range(at.loc, token_end(at));
        self.diagnostics
            .push(Diagnostic::new(Severity::Error, code, params, loc));
    }

    fn report_mismatch(&mut self, expected: impl Into<Param<'t>>, token: &'t Token<'t>) {
        let params = params![
            "expected" => expected.into(),
            "got" => token.kind,
            "value" => token.text(),
        ];
        self.report("style-token-type-mismatch", params, token);
    }

    fn parse_rule_set(&mut self) -> RuleSet<'t> {
        let start = self.peek();
        let leading_trivia = self.take_trivia();
        let selectors = self.parse_selector_list();
        self.expect(TokenType::LeftBrace);

        let mut declarations = Declarations::default();
        let mut last_name = None;
        while !self.at(TokenType::RightBrace) && !self.at(TokenType::Eof) {
            last_name = self.parse_declaration(&mut declarations).or(last_name);
        }
        let close = self.peek();
        // Without a declaration to hold them, the comments before `}` are lost.
        let before_brace = self.take_trivia();
        if let Some((_, trivia)) = last_name.and_then(|name| declarations.all.get_mut(&name)) {
            trivia.trailing.extend(before_brace);
        }
        self.expect(TokenType::RightBrace);
        let trailing_trivia = self.take_same_line_trivia(close.loc.line);

        let (names, all): (Vec<_>, Vec<_>) = declarations.all.into_entries().into_iter().unzip();
        let (locs, trivia): (Vec<_>, Vec<_>) = all.into_iter().unzip();
        let (properties, value_nodes) = declarations
            .values
            .into_entries()
            .into_iter()
            .map(|(name, (text, node))| ((name, text), (name, node)))
            .unzip();
        RuleSet {
            specificities: selectors.iter().map(compute_specificity).collect(),
            selectors,
            loc: self.range(start.loc, token_end(close)),
            properties: Record(properties),
            value_nodes: Record(value_nodes),
            declaration_locs: Record(names.iter().copied().zip(locs).collect()),
            declaration_trivia: Record(names.into_iter().zip(trivia).collect()),
            leading_trivia,
            trailing_trivia,
        }
    }

    fn parse_selector_list(&mut self) -> Vec<StyleSelector<'t>> {
        let mut selectors = vec![self.parse_selector()];
        while self.eat(TokenType::Comma) {
            selectors.push(self.parse_selector());
        }
        selectors
    }

    fn parse_selector(&mut self) -> StyleSelector<'t> {
        let start = self.peek();
        let mut selector = StyleSelector {
            node_type: None,
            tags: Vec::new(),
            annotations: Vec::new(),
            id: None,
            edge_id: None,
            boundary_id: None,
            edge_from: None,
            edge_to: None,
            facets: Vec::new(),
            loc: self.range(start.loc, token_end(start)),
        };
        if self.at_hash_id() {
            let id = self.expect_hash_id();
            selector.loc = self.range(start.loc, id.end);
            selector.id = Some(id.value);
            return selector;
        }

        let mut end = token_end(start);
        if self.at(TokenType::Identifier) {
            let node_type = self.advance();
            selector.node_type = Some(node_type.text());
            // Only these three take an id, each of its own kind.
            match &*node_type.value {
                "boundary" if self.at_hash_id() => {
                    let id = self.expect_hash_id();
                    end = id.end;
                    selector.boundary_id = Some(id.value);
                }
                "team" if self.at_hash_id() => {
                    let id = self.expect_hash_id();
                    end = id.end;
                    selector.id = Some(id.value);
                }
                "edge" if self.at_hash_id() => {
                    let id = self.parse_edge_id();
                    end = id.end;
                    selector.edge_id = Some(id.value);
                }
                _ => {}
            }
        }
        while self.at(TokenType::LeftBracket) {
            end = self.parse_bracket(&mut selector);
        }
        while self.eat(TokenType::At) {
            let name = self.expect(TokenType::Identifier);
            end = token_end(name);
            selector.annotations.push(name.text());
        }
        selector.loc = self.range(start.loc, end);
        selector
    }

    /// Reads what follows `edge` in `edge#criticalWrite`, `edge#A->B` or
    /// `edge#A-->B`. The value is the edge's id, the end that of the last token.
    fn parse_edge_id(&mut self) -> Word<'t> {
        let first = if self.eat(TokenType::Hash) {
            self.parse_edge_endpoint()
        } else {
            self.expect_hash_id()
        };
        if matches!(self.peek().kind, TokenType::Arrow | TokenType::DashedArrow) {
            let arrow = self.advance();
            let second = self.parse_edge_endpoint();
            return Word {
                value: edge_base_form(&first.value, &arrow.value, &second.value).into(),
                ..second
            };
        }
        // An author's id is an identifier; these two name an endpoint.
        let is_endpoint = first.kind == TokenType::StringLiteral
            || (first.kind == TokenType::Identifier && first.value.starts_with('#'));
        if is_endpoint {
            self.expect(TokenType::Arrow);
        }
        first
    }

    /// Reads `[tag]`, `[from=<id>]`, `[to=<id>]` or `[facets=<id>]` into
    /// `selector` and returns where it ends.
    fn parse_bracket(&mut self, selector: &mut StyleSelector<'t>) -> SourceLocation {
        self.advance();
        let inner = self.expect(TokenType::Identifier);
        if !self.eat(TokenType::Equals) {
            let close = self.expect(TokenType::RightBracket);
            selector.tags.push(inner.text());
            return token_end(close);
        }
        match &*inner.value {
            "from" => selector.edge_from = Some(self.parse_edge_endpoint().value),
            "to" => selector.edge_to = Some(self.parse_edge_endpoint().value),
            "facets" => {
                let facet = self.expect(TokenType::Identifier);
                selector.facets.push(facet.text());
            }
            _ => {
                self.expect(TokenType::Identifier);
                let params = params!["attribute" => inner.text()];
                self.report("unknown-edge-selector-attribute", params, inner);
            }
        }
        token_end(self.expect(TokenType::RightBracket))
    }

    /// Reads one declaration and returns its name, or reports and skips one
    /// token that starts none.
    fn parse_declaration(&mut self, declarations: &mut Declarations<'t>) -> Option<&'t str> {
        let name = self.peek();
        if name.kind != TokenType::Identifier {
            let params = params!["got" => name.kind];
            self.report("expected-style-property-name", params, name);
            self.advance();
            return None;
        }
        let leading = self.take_trivia();
        self.advance();
        self.expect(TokenType::Colon);

        let property: &'t str = &name.value;
        if let Some(value) = self.parse_value(property) {
            declarations.values.set(property, value);
        }
        self.eat(TokenType::Semicolon);
        let last = &self.tokens[self.pos - 1];
        let loc = self.range(name.loc, token_end(last));
        let trailing = self.take_same_line_trivia(last.loc.line);
        let trivia = DeclarationTrivia { leading, trailing };
        declarations.all.set(property, (loc, trivia));
        Some(property)
    }

    /// Reads a value as its text and its node. `None` is a value that cannot be
    /// held whole: a token no value takes, nothing at all, or an empty comma
    /// item. It was reported once, however many reasons it has.
    fn parse_value(&mut self, property: &'t str) -> Option<(String, ValueNode<'t>)> {
        let mut text = String::new();
        let mut items = vec![Vec::new()];
        let mut last_comma = None;
        let mut refused = false;
        let mut recovered = false;
        while !matches!(
            self.peek().kind,
            TokenType::Semicolon | TokenType::RightBrace | TokenType::Eof
        ) {
            let token = self.peek();
            let next = self.peek_at(1);
            let item = items.last_mut()?;
            if token.kind == TokenType::Comma {
                if next.kind == TokenType::Identifier && self.peek_at(2).kind == TokenType::Colon {
                    // The author meant `;`, and the declaration ends here.
                    let params = params!["property" => property];
                    self.report("expected-semicolon-between-properties", params, token);
                    self.advance();
                    recovered = true;
                    break;
                }
                if item.is_empty() {
                    self.refuse(token, &mut refused);
                }
                last_comma = Some(token);
                items.push(Vec::new());
                text.push(',');
                self.advance();
            } else if token.kind == TokenType::StringLiteral {
                self.advance();
                push_quoted_string(&mut text, &token.value);
                item.push(ValueNode::String {
                    value: token.text(),
                    loc: self.range(token.loc, token_end(token)),
                });
            } else if token.kind == TokenType::Hash && is_adjacent_identifier(token, next) {
                // A color that is not well formed. The validator reports it.
                self.pos += 2;
                let color = Word::joined(token, next);
                text.push_str(&color.value);
                item.push(ValueNode::Hex {
                    loc: self.range(color.start, color.end),
                    value: color.value,
                });
            } else if let Some(word) = self.eat_value_word() {
                text.push_str(&word.value);
                if self.at(TokenType::LeftParen) {
                    let (arg, end) = self.parse_argument(&mut refused);
                    text.push('(');
                    push_quoted_string(&mut text, &arg);
                    text.push(')');
                    item.push(ValueNode::Function {
                        name: word.value,
                        arg_raw: arg,
                        loc: self.range(word.start, end.unwrap_or(word.end)),
                    });
                } else {
                    let loc = self.range(word.start, word.end);
                    item.push(classify_ident_atom(word.value, loc));
                }
            } else {
                self.refuse(token, &mut refused);
                self.advance();
            }
            text.push(' ');
        }
        if !refused && items.last().is_some_and(Vec::is_empty) {
            // In `color: , width: 1px` the comma was already reported.
            refused = recovered && last_comma.is_none();
            self.refuse(last_comma.unwrap_or_else(|| self.peek()), &mut refused);
        }
        if refused {
            return None;
        }
        text.pop();
        Some((text, build_value_node(items)?))
    }

    /// Consumes an identifier, or a `-` and the identifier right after it.
    fn eat_value_word(&mut self) -> Option<Word<'t>> {
        let token = self.peek();
        if let Some(word) = dashed_identifier(token, self.peek_at(1)) {
            self.pos += 2;
            return Some(word);
        }
        if token.kind != TokenType::Identifier {
            return None;
        }
        self.advance();
        Some(token.into())
    }

    /// Reads `("...")` after a function's name, and where it ends if it does. A
    /// string literal replaces what was read before it; other tokens are put
    /// together without the space between them.
    fn parse_argument(&mut self, refused: &mut bool) -> (String, Option<SourceLocation>) {
        self.advance();
        let mut arg = String::new();
        while !matches!(self.peek().kind, TokenType::RightParen | TokenType::Eof) {
            let token = self.advance();
            match token.kind {
                TokenType::Unknown => self.refuse(token, refused),
                TokenType::StringLiteral => arg.clear(),
                _ => {}
            }
            arg.push_str(&token.value);
        }
        let end = self
            .at(TokenType::RightParen)
            .then(|| token_end(self.peek()));
        self.expect(TokenType::RightParen);
        (arg, end)
    }

    /// Whether `#<id>` follows: a `#`, or an id that the lexer read as a color.
    fn at_hash_id(&self) -> bool {
        let token = self.peek();
        token.kind == TokenType::Hash
            || (token.kind == TokenType::Identifier && token.value.starts_with('#'))
    }

    /// Reads `#<id>` and returns the id. Only the first `#` is dropped.
    fn expect_hash_id(&mut self) -> Word<'t> {
        if self.eat(TokenType::Hash) {
            return self.expect(TokenType::Identifier).into();
        }
        let color = self.advance();
        let mut start = color.loc;
        start.column += 1;
        start.offset += 1;
        Word {
            value: color.value.strip_prefix('#').unwrap_or_default().into(),
            start,
            ..color.into()
        }
    }

    /// Reads an identifier, a string literal, or `#` and an identifier with no
    /// space, which is the endpoint `#db`.
    fn parse_edge_endpoint(&mut self) -> Word<'t> {
        let token = self.peek();
        let next = self.peek_at(1);
        if token.kind == TokenType::StringLiteral {
            return self.advance().into();
        }
        if token.kind == TokenType::Hash && is_adjacent_identifier(token, next) {
            self.pos += 2;
            return Word::joined(token, next);
        }
        self.expect(TokenType::Identifier).into()
    }

    /// Refuses the declaration because of `token`. Only the first reason is reported.
    fn refuse(&mut self, token: &'t Token<'t>, refused: &mut bool) {
        if !*refused {
            self.report_mismatch("Value", token);
        }
        *refused = true;
    }
}

fn compute_specificity(selector: &StyleSelector<'_>) -> usize {
    // An id that is missing after its `#` can be empty, and then counts nothing.
    let ids = [&selector.id, &selector.edge_id, &selector.boundary_id];
    let named = ids.into_iter().flatten().filter(|id| !id.is_empty());
    let endpoints = [&selector.edge_from, &selector.edge_to];
    let predicates = selector.tags.len()
        + selector.annotations.len()
        + selector.facets.len()
        + endpoints.into_iter().flatten().count();
    named.count() * 100 + predicates * 10 + usize::from(selector.node_type.is_some())
}
