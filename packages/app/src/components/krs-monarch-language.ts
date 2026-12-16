import { KRS_KEYWORD_NAMES } from "@karasu-tools/core";
import type { languages } from "monaco-editor";

/**
 * Words highlighted as keywords that the lexer reads as plain identifiers:
 * `store` opens a deploy unit, which the parser matches by its spelling.
 */
const NON_LEXER_KEYWORDS = ["store"];

/** The characters of a name, as the lexer reads them: letters, marks, digits, joiners. */
const PART = String.raw`[\p{L}\p{M}\p{N}_\u200C\u200D]+`;
/** A hyphenated name (`label-offset`, `[team-1]`) is one, not a keyword and a rest. */
const NAME = `${PART}(?:-${PART})*`;

/**
 * Syntax highlighting of the app's editor, for `.krs` and `.krs.style` alike.
 * The keywords come from the lexer, so a keyword added there is highlighted
 * here without a second edit (#3795).
 */
export const KRS_MONARCH_LANGUAGE: languages.IMonarchLanguage & { unicode: true } = {
  // Monaco reads this flag (`\p{…}` needs it) but leaves it out of its types.
  unicode: true,
  keywords: [...KRS_KEYWORD_NAMES, ...NON_LEXER_KEYWORDS],
  tokenizer: {
    root: [
      [/@@import\b/, "keyword"],
      [new RegExp(`@@${NAME}`), "annotation"],
      [/-->/, "operator"],
      [/->/, "operator"],
      [/\[/, "delimiter.bracket"],
      [/\]/, "delimiter.bracket"],
      [/\{/, "delimiter.curly"],
      [/\}/, "delimiter.curly"],
      [new RegExp(NAME), { cases: { "@keywords": "keyword", "@default": "identifier" } }],
      [/"""/, "string", "@tripleQuoted"],
      [/"/, "string", "@quoted"],
      [/\/\/.*$/, "comment"],
      [/\/\*/, "comment", "@comment"],
    ],
    // Either string runs to its closing quote, over line breaks too.
    quoted: [
      [/[^"\\]+|\\.?/, "string"],
      [/"/, "string", "@pop"],
    ],
    tripleQuoted: [
      [/"""/, "string", "@pop"],
      [/[^"]+|"/, "string"],
    ],
    comment: [
      [/[^/*]+/, "comment"],
      [/\*\//, "comment", "@pop"],
      [/[/*]/, "comment"],
    ],
  },
};
