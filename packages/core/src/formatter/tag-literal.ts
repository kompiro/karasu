import { KRS_KEYWORD_TOKEN_TYPES, Lexer } from "../lexer/lexer.js";
import { stitchKebabTail } from "../parser/kebab-name.js";
import { TokenType } from "../types/tokens.js";
import { quoteString } from "./quote-string.js";

/** The tokens that are a word. `parseTags` reads others too, but `[a, ., b]` is hard to read. */
const TAG_WORD_TOKENS: ReadonlySet<TokenType> = new Set([
  TokenType.Identifier,
  TokenType.Number,
  TokenType.Unknown,
  ...KRS_KEYWORD_TOKEN_TYPES,
]);

/**
 * A tag as it stands in a `[a, b]` list: bare when it is a word that reads back
 * as this one tag, and quoted otherwise. `["my tag"]` printed bare would read back as the
 * two tags `my` and `tag`.
 *
 * Not `quoteId`: a tag may be a keyword (`[table]`), hold hyphens or start with a
 * digit (`[3d-secure]`), which an id must quote. Bareness is measured with what
 * `parseTags` uses, the lexer and the kebab stitching.
 */
export function tagLiteral(tag: string): string {
  return readsBackBare(tag) ? tag : quoteString(tag);
}

function readsBackBare(tag: string): boolean {
  const [first, ...rest] = new Lexer(tag).tokenize();
  if (!TAG_WORD_TOKENS.has(first.type)) return false;
  let at = 0;
  const eof = rest[rest.length - 1] ?? first;
  const { name } = stitchKebabTail(first, {
    peek: () => rest[at] ?? eof,
    peekAt: (offset) => rest[at + offset] ?? eof,
    advance: () => rest[at++] ?? eof,
  });
  return name === tag && (rest[at] ?? eof).type === TokenType.EOF;
}
