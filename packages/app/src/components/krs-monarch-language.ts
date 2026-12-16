import { KRS_KEYWORD_NAMES } from "@karasu-tools/core";
import type { languages } from "monaco-editor";

/**
 * Words highlighted as keywords that the lexer reads as plain identifiers:
 * `store` opens a deploy unit, which the parser matches by its spelling.
 */
const NON_LEXER_KEYWORDS = ["store"];

const WORD =
  /[a-zA-Z_\u00C0-\u024F\u0370-\u03FF\u3000-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]+[\w\u00C0-\u024F\u0370-\u03FF\u3000-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]*/;

/**
 * Syntax highlighting of the app's editor, for `.krs` and `.krs.style` alike.
 * The keywords come from the lexer, so a keyword added there is highlighted
 * here without a second edit (#3795).
 */
export const KRS_MONARCH_LANGUAGE: languages.IMonarchLanguage = {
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
      // One name (`label-offset`, `[user-facing]`), not a keyword and a rest.
      [new RegExp(`${WORD.source}(?:-${WORD.source})+`), "identifier"],
      [WORD, { cases: { "@keywords": "keyword", "@default": "identifier" } }],
      [/"[^"]*"/, "string"],
      [/\/\/.*$/, "comment"],
      [/\/\*/, "comment", "@comment"],
    ],
    comment: [
      [/[^/*]+/, "comment"],
      [/\*\//, "comment", "@pop"],
      [/[/*]/, "comment"],
    ],
  },
};
