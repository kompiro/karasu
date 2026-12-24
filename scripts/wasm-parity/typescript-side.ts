// The TypeScript side, loaded from a checkout of the reference commit.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Implementation } from "./units.ts";

export async function typescriptSide(coreSrc: string): Promise<Implementation> {
  const load = (path: string) => import(pathToFileURL(join(coreSrc, path)).href);
  const lexer = await load("lexer/lexer.ts");
  const { StyleLexer } = await load("lexer/style-lexer.ts");
  const { Parser } = await load("parser/parser.ts");
  const { StyleParser } = await load("parser/style-parser.ts");
  return {
    "char-classes": (source) => ({
      classes: Array.from(
        source,
        (ch) =>
          (lexer.isWhitespace(ch) ? 1 : 0) |
          (lexer.isIdentStart(ch) ? 2 : 0) |
          (lexer.isIdentPart(ch) ? 4 : 0),
      ),
      bareWord: lexer.isBareWord(source),
      keywords: lexer.KRS_KEYWORD_NAMES,
      keywordTypes: [...lexer.KRS_KEYWORD_TOKEN_TYPES],
    }),
    "krs-lexer": (source) => ({
      tokens: new lexer.Lexer(source).tokenize(),
      withComments: new lexer.Lexer(source).tokenizeWithComments(),
    }),
    "style-lexer": (source) => new StyleLexer(source).tokenize(),
    "krs-parser": (source, filePath) => Parser.parse(source, filePath),
    "style-parser": (source, sheetId, filePath) => StyleParser.parse(source, sheetId, filePath),
  };
}
