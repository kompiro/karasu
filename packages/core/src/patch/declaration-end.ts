import { Lexer } from "../lexer/lexer.js";
import { isAnnotationParamListEnd } from "../parser/annotation-parser.js";
import { stitchKebabTail } from "../parser/kebab-name.js";
import { opensEdgeOnLaterLine } from "../parser/node-path.js";
import { TokenType } from "../types/tokens.js";
import type { SourceRange, Token } from "../types/tokens.js";

/** A brace inside a list means its closing mark is missing: what follows is not this node's. */
function endsHeader(token: Token): boolean {
  return [TokenType.LeftBrace, TokenType.RightBrace, TokenType.EOF].includes(token.type);
}

/**
 * Where the text of a node declaration ends, as an exclusive offset.
 *
 * The parser's `loc.end` is the start of the last token of the block, `}`, but
 * the start of the *id* when the node has no block: `domain Lending @draft`
 * ends its `loc` before `Lending`. This reads on over the id, the tag list, the
 * annotations and the `#id` of a `resource`, as the parser does, but stops an
 * unclosed list at a brace, where `parseTags` would read on to the next `]`.
 *
 * A deploy or organization node always has a block, so its `loc` ends at a `}`.
 *
 * Pass the `tokens` of `source` when asking for many nodes of one text.
 */
export function declarationEnd(
  source: string,
  loc: SourceRange,
  tokens: readonly Token[] = new Lexer(source).tokenize(),
): number {
  let next = tokens.findIndex((t) => t.loc.offset === loc.end.offset);
  if (next === -1) return loc.end.offset + 1;
  const cursor = {
    peek: () => tokens[Math.min(next, tokens.length - 1)],
    peekAt: (offset: number) => tokens[Math.min(next + offset, tokens.length - 1)],
    advance: () => tokens[Math.min(next++, tokens.length - 1)],
  };
  let last = cursor.advance();
  if (last.type === TokenType.RightBrace) return loc.end.offset + 1;
  if (cursor.peek().type === TokenType.LeftBracket) {
    do last = cursor.advance();
    while (last.type !== TokenType.RightBracket && !endsHeader(cursor.peek()));
  }
  while (cursor.peek().type === TokenType.At) {
    last = cursor.advance();
    if (cursor.peek().type !== TokenType.Identifier) continue;
    last = stitchKebabTail(cursor.advance(), cursor).end;
    if (cursor.peek().type !== TokenType.LeftParen) continue;
    do last = cursor.advance();
    while (!isAnnotationParamListEnd(cursor.peek()));
    if (cursor.peek().type === TokenType.RightParen) last = cursor.advance();
  }
  if (source.startsWith("resource", loc.start.offset) && isAuthorId(cursor.peek())) {
    // `#id -> x` on a later line is an edge from that id (`parseAuthorIdSuffix`).
    if (!opensEdgeOnLaterLine(cursor, last)) last = cursor.advance();
  }
  return last.end?.offset ?? last.loc.offset + last.value.length;
}

export function isAuthorId(token: Token): boolean {
  return token.type === TokenType.Identifier && /^#./.test(token.value);
}

/** `source` with the declaration at `loc` replaced by `text`. */
export function replaceDeclaration(source: string, loc: SourceRange, text: string): string {
  const after = source.slice(declarationEnd(source, loc));
  // A block ends in `}`; a node without one would run into the next word.
  const gap = /[}\s]$/.test(text) || /^(\s|$)/.test(after) ? "" : " ";
  return source.slice(0, loc.start.offset) + text + gap + after;
}

/**
 * The comment or string that is still open at the end of `source`, or null. What
 * is added after it would be a part of it, and the parser does not report a comment.
 */
export function openAtEnd(source: string): Token | null {
  const last = new Lexer(`${source}\n}`)
    .tokenizeWithComments()
    .filter((t) => t.type !== TokenType.EOF)
    .at(-1)!;
  return last.loc.offset === source.length + 1 ? null : last;
}

/**
 * A bracket of `source` that has no partner, or null. With one, where a node
 * ends is a guess. Not left to the parser's diagnostics: it says nothing of a
 * `(` still open at the end.
 */
export function unpairedBracket(source: string): Token | null {
  // In here, not at the top of the module, where a bundle that never assembles
  // (the Pages Functions, through core's barrel) would keep them.
  const closes: Partial<Record<TokenType, TokenType>> = {
    [TokenType.LeftBrace]: TokenType.RightBrace,
    [TokenType.LeftBracket]: TokenType.RightBracket,
    [TokenType.LeftParen]: TokenType.RightParen,
  };
  const closing = new Set(Object.values(closes));
  const open: Token[] = [];
  for (const token of new Lexer(source).tokenize()) {
    if (closes[token.type]) open.push(token);
    else if (closing.has(token.type)) {
      const last = open.pop();
      if (!last || closes[last.type] !== token.type) return last ?? token;
    }
  }
  return open.at(-1) ?? null;
}
