import { KRS_KEYWORD_NAMES, Lexer, isBareWord } from "../lexer/lexer.js";
import { Parser } from "../parser/parser.js";
import { DEPLOY_KEYWORDS, LOGICAL_KEYWORDS } from "../parser/parser-keywords.js";
import { TokenType, type Token } from "../types/tokens.js";
import { quotedIdLiteral } from "../formatter/quote-id.js";

/**
 * Every word the lexer or the parser reserves: the lexer's keywords and the
 * block keywords the parser matches by value (`store` opens a deploy unit but
 * lexes as a plain identifier).
 */
const RESERVED_WORDS = [
  ...new Set([...KRS_KEYWORD_NAMES, ...LOGICAL_KEYWORDS, ...DEPLOY_KEYWORDS]),
];

/** Every printable ASCII character other than the space. */
const PRINTABLE_ASCII = Array.from({ length: 0x7e - 0x20 }, (_, i) =>
  String.fromCharCode(0x21 + i),
);

/**
 * The characters that cannot continue a bare word, measured with the lexer
 * (`a<c>a` is not one word). Each gets a respelling of its own, so an id that
 * needs quotes for that character alone, with no whitespace beside it, is
 * tried in every fixture.
 */
const NON_WORD_ASCII = PRINTABLE_ASCII.filter((c) => !isBareWord(`a${c}a`));

/**
 * The characters that can continue a bare word but not start one, measured
 * with the lexer. Today that is the digits.
 */
const NON_LEADING_ASCII = PRINTABLE_ASCII.filter(
  (c) => isBareWord(`a${c}`) && !isBareWord(`${c}a`),
);
if (NON_LEADING_ASCII.length === 0)
  throw new Error("no character continues a bare word but cannot start one");

/**
 * One way to respell an id. `spell` gets the id and an index: the id's
 * position among the fixture's ids, plus the round. A respelling with
 * `rounds` rewrites the fixture that many times, so every id takes every
 * value it rotates through.
 */
interface Respelling {
  spell: (id: string, index: number) => string;
  rounds?: number;
}

const CHAR_RESPELLINGS = Object.fromEntries(
  NON_WORD_ASCII.map((c): [string, Respelling] => [`char ${c}`, { spell: (id) => `${id}${c}x` }]),
) as Record<`char ${string}`, Respelling>;

/**
 * Ways to respell an id so that it must be quoted (TPL-2707, TPL-1101). Each
 * targets a different way an emit path can get bareness wrong without
 * `quoteId`:
 *
 * - `punctuated`: a `-` and a space, which no bare word holds.
 * - `escaped`: a `"` and a `\`, which the quoted form has to escape, beside
 *   `//`, `#` and braces, which mean something outside a string.
 * - `nonAscii`: CJK letters, a letter outside the BMP and an ideographic
 *   space (U+3000). Every character but the space could be bare, so a
 *   bareness check that only knows ASCII whitespace prints it bare.
 * - `leadingDigit`: one of `NON_LEADING_ASCII` first, rotated so every id
 *   starts with each of them once.
 * - `char <c>`: one character of `NON_WORD_ASCII` and nothing else that needs
 *   quotes, so a check that quotes only for whitespace or a few listed
 *   characters prints it bare. `char .` is an id that reads back as a path of
 *   two segments when printed bare; where the fixture already spells a path
 *   (`DB.T`), each segment carries its own `.` and must be quoted on its own.
 * - `keyword`: a reserved word. It has the shape of a bare word, so a
 *   bareness check copied by hand without the reserved set prints it bare and
 *   it reads back as the keyword. Distinct ids get distinct words, rotated so
 *   every id is spelled as every reserved word once.
 */
const NAMED_RESPELLINGS = {
  punctuated: { spell: (id) => `${id}-x ${id}` },
  escaped: { spell: (id) => `${id} "q" \\ // # { } ${id}` },
  nonAscii: { spell: (id) => `${id}日本\u{20BB7}\u3000${id}` },
  leadingDigit: {
    spell: (id, index) => `${NON_LEADING_ASCII[index % NON_LEADING_ASCII.length]}${id}`,
    rounds: NON_LEADING_ASCII.length,
  },
  keyword: {
    spell: (_id, index) => RESERVED_WORDS[index % RESERVED_WORDS.length],
    rounds: RESERVED_WORDS.length,
  },
} satisfies Record<string, Respelling>;

export type HostileRespelling = keyof typeof NAMED_RESPELLINGS | `char ${string}`;

export const HOSTILE_RESPELLINGS: Record<HostileRespelling, Respelling> = {
  ...NAMED_RESPELLINGS,
  ...CHAR_RESPELLINGS,
};

/**
 * A spelling no fixture uses and no vocabulary holds, which needs quotes. A
 * word is an id when the parser takes this in its place (`idTokens`).
 */
const PROBE = "zq probe";

/**
 * The bare words of a fixture, split by whether an id can be written there.
 *
 * Measured with the parser, one word at a time: the word is replaced by the
 * quoted `PROBE`, and it is an id if that parses without an error and the AST
 * holds the probe as written. So it covers every open position (a declaration,
 * a path segment, an `operations` verb, a facet, an annotation's reference
 * parameter) without a list of AST fields, and leaves out the closed ones (a
 * CRUD decoration, a capability name, an import name), which take no quoted
 * spelling. Tags are the one exception by name: `parseTags` keeps any token,
 * but a tag is a kebab-case name, not an id (docs/spec/tags-annotations.md).
 */
function idTokens(source: string): { ids: Token[]; bareOnly: Token[] } {
  const cached = idTokensBySource.get(source);
  if (cached) return cached;
  const ids: Token[] = [];
  const bareOnly: Token[] = [];
  for (const token of new Lexer(source).tokenize()) {
    if (token.type !== TokenType.Identifier) continue;
    const { value, diagnostics } = Parser.parse(respellToken(source, token, PROBE));
    const accepted = !diagnostics.some((d) => d.severity === "error") && holds(value, PROBE);
    (accepted ? ids : bareOnly).push(token);
  }
  const result = { ids, bareOnly };
  idTokensBySource.set(source, result);
  return result;
}

const idTokensBySource = new Map<string, { ids: Token[]; bareOnly: Token[] }>();

/**
 * The bare words of a fixture `withHostileIds` leaves alone, because they are
 * not ids, one entry per occurrence. The coverage tests pin these, so a word
 * that stops being respelled shows up instead of quietly leaving the check.
 */
export function bareOnlyWords(source: string): string[] {
  return idTokens(source).bareOnly.map((token) => token.value);
}

/**
 * Rewrite a `.krs` fixture so every id in it is spelled in a way that needs
 * quotes, once per round of the respelling (see `Respelling.rounds`).
 *
 * The ids are found with the parser (`idTokens`), and every one is replaced,
 * declaration and reference alike, by the respelling of its value, always
 * quoted: the input does not depend on `quoteId`, the rule under test. An emit
 * path that prints one of them bare prints a spelling the parser cannot read
 * back.
 *
 * Test support for the formatter's coverage tests; not part of the package API.
 */
export function withHostileIds(source: string, respelling: HostileRespelling): string[] {
  const tokens = idTokens(source).ids;
  const ids = [...new Set(tokens.map((token) => token.value))];
  if (ids.length === 0) throw new Error("fixture declares no ids");
  if (ids.length > RESERVED_WORDS.length) {
    throw new Error("fixture declares more ids than there are reserved words");
  }
  const { spell, rounds = 1 }: Respelling = HOSTILE_RESPELLINGS[respelling];
  return Array.from({ length: rounds }, (_, round) =>
    // From the last token to the first, so the offsets before it stay valid.
    tokens.reduceRight(
      (out, token) =>
        respellToken(out, token, spell(token.value, round + ids.indexOf(token.value))),
      source,
    ),
  );
}

function respellToken(source: string, token: Token, to: string): string {
  if (!token.end) throw new Error(`token ${token.value} has no end`);
  return source.slice(0, token.loc.offset) + quotedIdLiteral(to) + source.slice(token.end.offset);
}

/** Whether `text` is a string value anywhere in the parsed file, tags aside. */
function holds(value: unknown, text: string): boolean {
  if (value === text) return true;
  if (Array.isArray(value)) return value.some((item) => holds(item, text));
  if (value === null || typeof value !== "object" || value.constructor !== Object) return false;
  return Object.entries(value).some(([key, child]) => key !== "tags" && holds(child, text));
}
