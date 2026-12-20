import { Lexer, codePointAt, isIdentPart, isIdentStart } from "../lexer/lexer.js";
import { TokenType } from "../types/tokens.js";
import { needsQuotes } from "../formatter/quote-id.js";

/**
 * The one place where a translator turns a name taken from its input (an
 * OpenAPI title or path, a SQL table name, a `karasu/realizes` label, a
 * wrangler binding, the input's file name) into a `.krs` id. Every id a
 * translator emits goes through here, so its output always parses (#3790,
 * TPL-168): before, the openapi translator kept a trailing `}` and the
 * realizes lines emitted a label raw, and `karasu check` rejected the result.
 *
 * A name is split into words at every character the lexer does not read as
 * part of a word (and at `_`), and the words are joined with their first
 * letter upper-cased: `order-items` → `OrderItems`, `Orders }` → `Orders`.
 * A name ending in `_` keeps one (`orders__` → `Orders_`).
 * Letters outside ASCII stay, as the lexer reads them (`注文 API` →
 * `注文API`).
 */

/**
 * The words of `raw`, each with its first letter upper-cased, joined. The
 * result has no character the lexer would split on, but it may be empty or
 * start with a digit: it is a part of an id, which {@link finishId} completes.
 */
export function pascalWords(raw: string): string {
  let out = "";
  let wordStart = true;
  for (let i = 0; i < raw.length;) {
    const ch = codePointAt(raw, i);
    i += ch.length;
    if (ch === "_" || !isIdentPart(ch)) {
      wordStart = true;
      continue;
    }
    // A combining mark cannot start a word: it continues the word before it,
    // or is dropped when there is none.
    if (wordStart && out === "" && !isIdentStart(ch) && !/\p{N}/u.test(ch)) continue;
    out += wordStart ? ch.toUpperCase() : ch;
    wordStart = false;
  }
  // A name ending in `_` keeps one (`orders_`, `orders__` → `Orders_`), as
  // the translators did before #3790: that id parsed, and must not change.
  if (out !== "" && raw.trimEnd().endsWith("_")) out += "_";
  return out;
}

/**
 * Completes an id built from {@link pascalWords} parts: an id that would
 * start with a digit gets a leading `_`. Returns undefined when `words` is
 * empty or still not an id the lexer reads back as one plain identifier, so
 * the caller picks its own fallback.
 */
export function finishId(words: string): string | undefined {
  if (words === "") return undefined;
  const id = isIdentStart(codePointAt(words, 0)) ? words : `_${words}`;
  return isKrsId(id) ? id : undefined;
}

/** `raw` as a `.krs` id ({@link pascalWords} then {@link finishId}). */
export function canonicalId(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  return finishId(pascalWords(raw));
}

/**
 * Whether `name` can be emitted as an id as it is: the lexer reads it back as
 * one plain identifier, not a keyword. Names the user gives explicitly
 * (`--service`, `--database`) are checked with this instead of being
 * rewritten.
 */
export function isKrsId(name: string): boolean {
  return !needsQuotes(name);
}

/**
 * Whether the `.krs` lexer reads `raw` as one reference path and nothing
 * else: ids or quoted ids joined by `.` (`Shop.Api`, `"order service"`,
 * `Shop."order service"`), as `realizes` accepts them. The lexer decides, so
 * a quoted id that resolves today is recognized (TPL-3480).
 */
function isReferencePath(raw: string): boolean {
  let tokens;
  try {
    tokens = new Lexer(raw).tokenize();
  } catch {
    return false;
  }
  const isSegment = (type: TokenType | undefined) =>
    type === TokenType.Identifier || type === TokenType.StringLiteral;
  let i = 0;
  if (!isSegment(tokens[i++]?.type)) return false;
  while (tokens[i]?.type === TokenType.Dot) {
    if (!isSegment(tokens[i + 1]?.type)) return false;
    i += 2;
  }
  return tokens[i]?.type === TokenType.EOF && i === tokens.length - 1;
}

/**
 * A `realizes` target as a `.krs` reference. A target the lexer already reads
 * as a reference path is kept as written, quoted ids included, so a target
 * that names a node correctly is never changed. Otherwise each `.`-separated
 * segment is kept when it is an id and canonicalized when not (`Foo }` →
 * `Foo`, `Shop.Order Api` → `Shop.OrderApi`). Returns undefined when a
 * segment has nothing usable.
 */
export function canonicalReference(raw: string): string | undefined {
  if (isReferencePath(raw.trim())) return raw.trim();
  const segments = raw.trim().split(".");
  const out: string[] = [];
  for (const segment of segments) {
    const trimmed = segment.trim();
    const id = isKrsId(trimmed) ? trimmed : canonicalId(trimmed);
    if (id === undefined) return undefined;
    out.push(id);
  }
  return out.join(".");
}

/**
 * Reserve a unique id among siblings: append a numeric suffix while
 * `candidate` is taken, report the rename, and record the id in `used`. Two
 * different names that canonicalize to the same id (`get-x` and `get_x`) would
 * otherwise be declared twice under one parent, which the parser rejects
 * (KRS016).
 */
export function reserveId(
  candidate: string,
  used: Set<string>,
  onRename?: (candidate: string, id: string) => void,
): string {
  let id = candidate;
  let n = 2;
  while (used.has(id)) {
    id = `${candidate}${n++}`;
  }
  if (id !== candidate) onRename?.(candidate, id);
  used.add(id);
  return id;
}
