import { Lexer } from "../lexer/lexer.js";
import { isAnnotationParamListEnd } from "../parser/annotation-parser.js";
import { stitchKebabTail } from "../parser/kebab-name.js";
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
 * ends its `loc` before `Lending`. This reads on over the id, the tag list and
 * the annotations, as `parseTags` and `parseAnnotations` do, but stops an
 * unclosed list at a brace, where `parseTags` would read on to the next `]`.
 */
export function declarationEnd(source: string, loc: SourceRange): number {
  const tokens = new Lexer(source).tokenize();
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
  return last.end?.offset ?? last.loc.offset + last.value.length;
}
