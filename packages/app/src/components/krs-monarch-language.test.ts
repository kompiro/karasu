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

/** The `[text, token]` pairs Monaco draws, without the whitespace. */
function tokensOf(source: string): [string, string][] {
  const lines = source.split("\n");
  return monaco.editor
    .tokenize(source, "krs")
    .flatMap((tokens, row) =>
      tokens.map(({ offset, type }, i): [string, string] => [
        lines[row].slice(offset, tokens[i + 1]?.offset),
        type.replace(/\.krs$/, ""),
      ]),
    )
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

  it("keeps a string with escaped quotes a string", () => {
    const text = tokensOf(String.raw`label "say \"system label\" ok" label`);
    expect(text.filter(([, token]) => token === "keyword").map(([word]) => word)).toEqual([
      "label",
      "label",
    ]);
    expect(text.slice(1, -1).map(([word]) => word)).toEqual([
      String.raw`"say \"system label\" ok"`,
    ]);
  });

  it.each(['"', '"""'])("keeps a %s string over several lines a string", (quote) => {
    const [label, ...rest] = tokensOf(`label ${quote}\n  the service label // x\n  ${quote}\nteam`);
    expect(label).toEqual(["label", "keyword"]);
    expect(rest.pop()).toEqual(["team", "keyword"]);
    expect(rest.map(([text]) => text.trim())).toContain("the service label // x");
    expect(new Set(rest.map(([, token]) => token))).toEqual(new Set(["string"]));
  });

  it.each([
    "Жlabel",
    "Ж-label",
    "cafe\u0301-label",
    "ラベル-label",
    "می\u200Cخواهم",
    "2label",
    "3-system",
  ])("reads %s as one name, as the lexer does", (name) => {
    expect(tokensOf(name)).toEqual([[name, "identifier"]]);
  });

  it("reads a hyphenated name as one word, and an arrow as an operator", () => {
    expect(tokensOf("label-offset label")).toEqual([
      ["label-offset", "identifier"],
      ["label", "keyword"],
    ]);
    expect(tokensOf("[team-1]").map(([text]) => text)).toEqual(["[", "team-1", "]"]);
    expect(tokensOf("@legacy-system")).toEqual([["@legacy-system", "annotation"]]);
    expect(tokensOf("Web-->Api->Db").map(([text]) => text)).toEqual([
      "Web",
      "-->",
      "Api",
      "->",
      "Db",
    ]);
  });
});
