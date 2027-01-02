import { Lexer } from "../lexer/lexer.js";
import { isAnnotationParamListEnd } from "../parser/annotation-parser.js";
import { stitchKebabTail } from "../parser/kebab-name.js";
import { endLine, opensEdgeOnLaterLine } from "../parser/node-path.js";
import { Parser } from "../parser/parser.js";
import type { Diagnostic, KrsEdge, KrsFile, KrsNode } from "../types/ast.js";
import { TokenType } from "../types/tokens.js";
import type { Token } from "../types/tokens.js";
import { declarationEnd, isAuthorId } from "./declaration-end.js";

// Where the parts of a declaration stand in the text. The AST keeps no position
// for a label, a tag, an annotation or an `@import`, and an edge's `loc` ends
// at its target, so these walk the tokens beside the AST.

/** A piece of a source text, as offsets; `end` is exclusive. */
export interface Span {
  start: number;
  end: number;
}

/** A `.krs` text with everything read from it once. */
export interface KrsText {
  source: string;
  file: KrsFile;
  diagnostics: readonly Diagnostic[];
  tokens: readonly Token[];
  /** {@link tokens} with the comments among them. */
  withComments: readonly Token[];
}

export function readKrsText(source: string): KrsText {
  const { value: file, diagnostics } = Parser.parse(source);
  const tokens = new Lexer(source).tokenize();
  return {
    source,
    file,
    diagnostics,
    tokens,
    withComments: new Lexer(source).tokenizeWithComments(),
  };
}

interface NamedSpan extends Span {
  name: string;
}

type PropertyName = "label" | "description" | "role" | "link" | "facets" | "handles" | "delivers";

/** The parts of a node declaration that the AST does not place. */
export interface NodeParts {
  idEnd: number;
  tags?: { names: NamedSpan[]; close: number };
  annotations: NamedSpan[];
  /** Past the id, the tags and the annotations. */
  headerEnd: number;
  /** The block, when there is one: past its `{`, and at its `}`. */
  block?: Span;
  /** The properties the AST gives no position, in source order. */
  properties: NamedSpan[];
  /** Everything directly in the block, in source order. */
  items: Span[];
}

const VALUE_PROPERTIES: Partial<Record<TokenType, PropertyName>> = {
  [TokenType.Label]: "label",
  [TokenType.Description]: "description",
  [TokenType.Role]: "role",
  [TokenType.Link]: "link",
};

const LIST_PROPERTIES: Partial<Record<TokenType, PropertyName>> = {
  [TokenType.Facets]: "facets",
  [TokenType.Handles]: "handles",
  [TokenType.Delivers]: "delivers",
};

function cursorAt(tokens: readonly Token[], offset: number) {
  let next = tokens.findIndex((t) => t.loc.offset >= offset);
  const at = (i: number) => tokens[Math.min(i, tokens.length - 1)];
  return {
    peek: () => at(next),
    peekAt: (ahead: number) => at(next + ahead),
    advance: () => at(next++),
    /** Go on from `offset`, past what stands before it. */
    skipTo: (to: number) => {
      while (at(next).type !== TokenType.EOF && at(next).loc.offset < to) next++;
    },
  };
}

type Cursor = ReturnType<typeof cursorAt>;

export function tokenEnd(token: Token): number {
  return token.end?.offset ?? token.loc.offset + token.value.length;
}

/** The parts of `node`, a logical node of `text`. */
export function nodeParts(text: KrsText, node: KrsNode): NodeParts {
  const cursor = cursorAt(text.tokens, node.loc.start.offset);
  cursor.advance(); // keyword
  const parts: NodeParts = {
    idEnd: tokenEnd(cursor.advance()),
    annotations: [],
    headerEnd: 0,
    properties: [],
    items: [],
  };
  parts.headerEnd = parts.idEnd;
  if (cursor.peek().type === TokenType.LeftBracket) {
    cursor.advance();
    const names: NamedSpan[] = [];
    while (![TokenType.RightBracket, TokenType.EOF].includes(cursor.peek().type)) {
      const first = cursor.advance();
      if (first.type === TokenType.Comma) continue;
      const { name, end } = stitchKebabTail(first, cursor);
      names.push({ name, start: first.loc.offset, end: tokenEnd(end) });
    }
    const close = cursor.advance();
    parts.tags = { names, close: close.loc.offset };
    parts.headerEnd = tokenEnd(close);
  }
  while (cursor.peek().type === TokenType.At) {
    const at = cursor.advance();
    if (cursor.peek().type !== TokenType.Identifier) continue;
    const { name, end } = stitchKebabTail(cursor.advance(), cursor);
    let last = end;
    if (cursor.peek().type === TokenType.LeftParen) {
      do last = cursor.advance();
      while (!isAnnotationParamListEnd(cursor.peek()));
      if (cursor.peek().type === TokenType.RightParen) last = cursor.advance();
    }
    parts.annotations.push({ name, start: at.loc.offset, end: tokenEnd(last) });
    parts.headerEnd = tokenEnd(last);
  }
  if (cursor.peek().type !== TokenType.LeftBrace) return parts;
  parts.block = { start: tokenEnd(cursor.advance()), end: node.loc.end.offset };
  readItems(text, node, cursor, parts);
  return parts;
}

function readItems(text: KrsText, node: KrsNode, cursor: Cursor, parts: NodeParts): void {
  const placed = new Map<number, number>();
  for (const { loc } of [...node.children, ...(node.boundaries ?? [])]) {
    placed.set(loc.start.offset, declarationEnd(text.source, loc, text.tokens));
  }
  for (const edge of node.edges) placed.set(edge.loc.start.offset, edgeSpan(text, edge).end);
  if (node.kind === "client") {
    for (const { loc } of node.properties.resources) placed.set(loc.start.offset, loc.end.offset);
    for (const { loc } of node.properties.capabilities) {
      placed.set(loc.start.offset, declarationEnd(text.source, loc, text.tokens));
    }
  }
  const { end } = parts.block!;
  while (cursor.peek().type !== TokenType.EOF && cursor.peek().loc.offset < end) {
    const token = cursor.peek();
    const start = token.loc.offset;
    const known = placed.get(start);
    if (known !== undefined) {
      parts.items.push({ start, end: known });
      cursor.skipTo(known);
      continue;
    }
    const name = VALUE_PROPERTIES[token.type] ?? LIST_PROPERTIES[token.type];
    if (name === undefined) {
      // Only in a file with an error: the parser refused what stands here.
      skipRefused(cursor);
      continue;
    }
    const last = LIST_PROPERTIES[token.type] ? readList(cursor) : readValue(cursor, name);
    parts.properties.push({ name, start, end: tokenEnd(last) });
    parts.items.push({ start, end: tokenEnd(last) });
  }
}

function skipRefused(cursor: Cursor): void {
  let depth = 0;
  do {
    const { type } = cursor.advance();
    if (type === TokenType.LeftBrace) depth++;
    if (type === TokenType.RightBrace) depth--;
  } while (depth > 0 && cursor.peek().type !== TokenType.EOF);
}

function isString(token: Token): boolean {
  return token.type === TokenType.StringLiteral || token.type === TokenType.TripleQuote;
}

/** Read `label "…"`, `link "url" "label"` and the like; returns the last token. */
function readValue(cursor: Cursor, name: PropertyName): Token {
  let last = cursor.advance();
  if (!isString(cursor.peek()) || opensEdgeOnLaterLine(cursor, last)) return last;
  last = cursor.advance();
  if (
    name === "link" &&
    cursor.peek().type === TokenType.StringLiteral &&
    !opensEdgeOnLaterLine(cursor, last)
  ) {
    last = cursor.advance();
  }
  return last;
}

/** Read `facets a, b` and the like by the rule of `commaSeparatedValues`; returns the last token. */
function readList(cursor: Cursor): Token {
  let last = cursor.advance();
  const isValue = () =>
    [TokenType.Identifier, TokenType.StringLiteral].includes(cursor.peek().type);
  while (isValue() && cursor.peek().loc.line === endLine(last)) {
    last = cursor.advance();
    while (cursor.peek().type === TokenType.Dot) {
      last = cursor.advance();
      if (isValue()) last = cursor.advance();
    }
    if (cursor.peek().type !== TokenType.Comma || cursor.peek().loc.line !== endLine(last)) break;
    last = cursor.advance();
  }
  return last;
}

/** The text of an edge, with the label, tags and `#id` its `loc` leaves out. */
export function edgeSpan(text: KrsText, { loc }: KrsEdge): Span {
  const start = loc.start.offset;
  const cursor = cursorAt(text.tokens, loc.end.offset);
  let last = cursor.advance();
  if (last.type === TokenType.RightBrace) return { start, end: tokenEnd(last) };
  if (cursor.peek().type === TokenType.StringLiteral && !opensEdgeOnLaterLine(cursor, last)) {
    last = cursor.advance();
  }
  if (cursor.peek().type === TokenType.LeftBracket) {
    do last = cursor.advance();
    while (![TokenType.RightBracket, TokenType.EOF].includes(last.type));
  }
  if (isAuthorId(cursor.peek()) && !opensEdgeOnLaterLine(cursor, last)) last = cursor.advance();
  return { start, end: tokenEnd(last) };
}

/** The `@import "…"` lines of `text`, in the order of `KrsFile.styleImports`. */
export function styleImportSpans({ tokens }: KrsText): Span[] {
  return tokens.flatMap((token, i) =>
    token.type === TokenType.AtImport && tokens[i + 1].type === TokenType.StringLiteral
      ? [{ start: token.loc.offset, end: tokenEnd(tokens[i + 1]) }]
      : [],
  );
}

function isComment(token: Token | undefined): token is Token {
  return token?.type === TokenType.LineComment || token?.type === TokenType.BlockComment;
}

/**
 * Where the comments after `offset` on its line end. `alone` is false when
 * something else follows on that line; `end` is then `offset`.
 */
export function restOfLine(text: KrsText, offset: number): { end: number; alone: boolean } {
  let end = offset;
  for (;;) {
    const gap = /^[ \t]*/.exec(text.source.slice(end))![0].length;
    const next = text.source.slice(end + gap, end + gap + 2);
    if (next === "" || next[0] === "\n" || next === "\r\n") return { end, alone: true };
    const comment = text.withComments.find((t) => t.loc.offset === end + gap);
    if (!isComment(comment)) return { end: offset, alone: false };
    end = tokenEnd(comment);
  }
}

/** `span` with the comments right above it and after it on its line. */
export function withItsComments(text: KrsText, span: Span): Span {
  const tokens = text.withComments;
  let first = tokens.findIndex((t) => t.loc.offset === span.start);
  while (isComment(tokens[first - 1])) {
    const comment = tokens[first - 1];
    const gap = tokens[first].loc.line - endLine(comment);
    const before = tokens[first - 2];
    const opensItsLine = !before || endLine(before) < comment.loc.line;
    if (gap > 1 || (gap === 1 && !opensItsLine)) break;
    first--;
  }
  return { start: tokens[first].loc.offset, end: restOfLine(text, span.end).end };
}

/** The white space that opens the line `offset` is on. */
export function indentAt(source: string, offset: number): string {
  const line = source.lastIndexOf("\n", offset - 1) + 1;
  return /^[ \t]*/.exec(source.slice(line, offset))![0];
}

/**
 * The text of `span`, moved from the indent it stands at to `indent`. The value
 * of every string stays as it is: a string that spans lines is not moved, and a
 * triple-quoted one only when all its lines can move with its closing quotes.
 */
export function movedText(text: KrsText, { start, end }: Span, indent: string): string {
  const { source, tokens } = text;
  const from = indentAt(source, start);
  const piece = source.slice(start, end);
  if (from === indent) return piece;
  const fixed = tokens.filter(
    (t) =>
      t.loc.offset >= start &&
      t.loc.offset < end &&
      isString(t) &&
      endLine(t) > t.loc.line &&
      !movesWhole(source.slice(t.loc.offset, tokenEnd(t)), from),
  );
  let offset = start;
  return piece
    .split("\n")
    .map((line, i) => {
      const at = offset;
      offset += line.length + 1;
      if (i === 0 || /^\r?$/.test(line)) return line;
      if (fixed.some((t) => t.loc.offset < at && at < tokenEnd(t))) return line;
      return indent + (line.startsWith(from) ? line.slice(from.length) : line.trimStart());
    })
    .join("\n");
}

function movesWhole(literal: string, from: string): boolean {
  if (!/^"""\r?\n/.test(literal)) return false;
  const lines = literal.slice(0, -3).split("\n").slice(1);
  const closing = /^[ \t]*/.exec(lines.at(-1)!)![0];
  return closing.startsWith(from) && lines.every((l) => /^\r?$/.test(l) || l.startsWith(closing));
}
