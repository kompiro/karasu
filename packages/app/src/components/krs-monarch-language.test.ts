// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { KRS_KEYWORD_NAMES } from "@karasu-tools/core";
import type * as Monaco from "monaco-editor";
import { KRS_MONARCH_LANGUAGE } from "./krs-monarch-language.js";

let monaco: typeof Monaco;

beforeAll(async () => {
  // Monaco reads the color scheme when it loads; jsdom has no matchMedia.
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {} }));
  monaco = await import("monaco-editor");
  monaco.languages.register({ id: "krs" });
  monaco.languages.setMonarchTokensProvider("krs", KRS_MONARCH_LANGUAGE);
}, 30_000);

/** The `[text, token]` pairs Monaco draws for one line, without the whitespace. */
function tokensOf(line: string): [string, string][] {
  const [tokens] = monaco.editor.tokenize(line, "krs");
  return tokens
    .map(({ offset, type }, i): [string, string] => [
      line.slice(offset, tokens[i + 1]?.offset),
      type.replace(/\.krs$/, ""),
    ])
    .filter(([text]) => text.trim() !== "");
}

describe("KRS_MONARCH_LANGUAGE (#3795)", () => {
  it("highlights every lexer keyword", () => {
    expect(KRS_KEYWORD_NAMES.filter((word) => tokensOf(word)[0][1] !== "keyword")).toEqual([]);
  });

  it("highlights no other word than `store`, which only the parser reserves", () => {
    const keywords: string[] = KRS_MONARCH_LANGUAGE.keywords;
    expect(keywords.filter((word) => !KRS_KEYWORD_NAMES.includes(word))).toEqual(["store"]);
  });

  it("tells a keyword from a name, a string and a comment", () => {
    expect(tokensOf('entity Order "label" // label')).toEqual([
      ["entity", "keyword"],
      ["Order", "identifier"],
      ['"label"', "string"],
      ["// label", "comment"],
    ]);
  });

  it("reads a hyphenated name as one word, and an arrow as an operator", () => {
    expect(tokensOf("label-offset label")).toEqual([
      ["label-offset", "identifier"],
      ["label", "keyword"],
    ]);
    expect(tokensOf("[team-1]").map(([text]) => text)).toEqual(["[", "team-1", "]"]);
    expect(tokensOf("Web-->Api->Db").map(([text]) => text)).toEqual([
      "Web",
      "-->",
      "Api",
      "->",
      "Db",
    ]);
  });
});
