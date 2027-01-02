import type { SourceLocation, SourceRange, Token } from "../types/tokens.js";

/**
 * Attach the sheet's file to a range when the parse was given one, omitting
 * the key otherwise, so a sheet parsed without a path compares equal to the
 * shape it had before (#2715, TPL-2715). Every caller hands in a range it has
 * just built, so assigning in place is safe and spares a copy per range.
 *
 * The free range helpers below take `file` as a required parameter rather than
 * an optional one: a range built without it would silently lose the sheet's
 * identity, and this way a new call site cannot forget to pass it.
 */
export function inFile(range: SourceRange, file: string | undefined): SourceRange {
  if (file !== undefined) range.file = file;
  return range;
}

export function tokenLoc(token: Token, file: string | undefined): SourceRange {
  return inFile({ start: { ...token.loc }, end: tokenEnd(token) }, file);
}

export function rangeBetweenTokens(
  start: Token,
  end: Token,
  file: string | undefined,
): SourceRange {
  return inFile({ start: { ...start.loc }, end: tokenEnd(end) }, file);
}

/**
 * Where `token` ends in the source. A string literal carries the end the lexer
 * reached, past its closing quote; its `value` has lost the quotes and escapes,
 * so counting it ended the atom early (#3613).
 */
function tokenEnd(token: Token): SourceLocation {
  if (token.end) return { ...token.end };
  const len = token.value.length;
  return {
    line: token.loc.line,
    column: token.loc.column + len,
    offset: token.loc.offset + len,
  };
}
