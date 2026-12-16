import { KRS_KEYWORD_NAMES } from "@karasu-tools/core";
import type { languages } from "monaco-editor";

/**
 * Words highlighted as keywords that the lexer reads as plain identifiers:
 * `store` opens a deploy unit, which the parser matches by its spelling.
 */
const NON_LEXER_KEYWORDS = ["store"];

/** A name, with the characters the lexer reads as one (`isBareWord` in core). */
const WORD = String.raw`[\p{L}_][\p{L}\p{M}\p{N}_]*`;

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
      [/@@import/, "keyword"],
      [/@@\w+/, "annotation"],
      [/-->/, "operator"],
      [/->/, "operator"],
      [/\[/, "delimiter.bracket"],
      [/\]/, "delimiter.bracket"],
      [/\{/, "delimiter.curly"],
      [/\}/, "delimiter.curly"],
      // One name (`label-offset`, `[team-1]`), not a keyword and a rest.
      [new RegExp(`${WORD}(?:-[\\p{L}\\p{M}\\p{N}_]+)+`), "identifier"],
      [new RegExp(WORD), { cases: { "@keywords": "keyword", "@default": "identifier" } }],
      [/"""/, "string", "@tripleQuoted"],
      [/"(?:[^"\\]|\\.)*"/, "string"],
      [/\/\/.*$/, "comment"],
      [/\/\*/, "comment", "@comment"],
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
