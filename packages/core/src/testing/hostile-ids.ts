import { KRS_KEYWORD_NAMES, Lexer, isBareWord } from "../lexer/lexer.js";
import { Parser } from "../parser/parser.js";
import { DEPLOY_KEYWORDS, LOGICAL_KEYWORDS } from "../parser/parser-keywords.js";
import { TokenType } from "../types/tokens.js";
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

export const HOSTILE_RESPELLINGS: Record<
  keyof typeof NAMED_RESPELLINGS | `char ${string}`,
  Respelling
> = { ...NAMED_RESPELLINGS, ...CHAR_RESPELLINGS };

export type HostileRespelling = keyof typeof HOSTILE_RESPELLINGS;

/**
 * Rewrite a `.krs` fixture so every id it declares is spelled in a way that
 * needs quotes, once per round of the respelling (see `Respelling.rounds`).
 *
 * The ids are found generically, as every `id` field the parsed file holds,
 * and every bare token spelling one of them (its declaration and every
 * reference) is replaced by the respelling, always quoted: the input does not
 * depend on `quoteId`, the rule under test. No list of which
 * properties carry an id is kept here: a new property's fixture is rewritten
 * the same way, so an emit path that decides on its own to print an id bare
 * prints a spelling the parser cannot read back.
 *
 * Test support for the formatter's coverage tests; not part of the package API.
 */
export function withHostileIds(source: string, respelling: HostileRespelling): string[] {
  const ids: string[] = [];
  collectIds(Parser.parse(source).value, ids);
  if (ids.length === 0) throw new Error("fixture declares no ids");
  if (ids.length > RESERVED_WORDS.length) {
    throw new Error("fixture declares more ids than there are reserved words");
  }
  const { spell, rounds = 1 }: Respelling = HOSTILE_RESPELLINGS[respelling];
  // Every bare token spelling an id is rewritten, so a fixture must not reuse
  // an id's spelling as a vocabulary word (`[web]` beside a node `web`). That
  // would only turn the check red, never hide a bare id.
  const tokens = [...new Lexer(source).tokenize()].reverse();
  return Array.from({ length: rounds }, (_, round) => {
    const respelled = new Map(ids.map((id, i) => [id, spell(id, round + i)]));
    let out = source;
    for (const token of tokens) {
      const to = respelled.get(token.value);
      if (token.type !== TokenType.Identifier || to === undefined || !token.end) continue;
      out = out.slice(0, token.loc.offset) + quotedIdLiteral(to) + out.slice(token.end.offset);
    }
    return out;
  });
}

function collectIds(value: unknown, ids: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectIds(item, ids);
    return;
  }
  if (value === null || typeof value !== "object" || value.constructor !== Object) return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "loc") continue;
    if (key === "id" && typeof child === "string") {
      if (!ids.includes(child)) ids.push(child);
    } else collectIds(child, ids);
  }
}
