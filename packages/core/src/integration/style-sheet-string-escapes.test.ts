import { describe, it, expect } from "vitest";
import { Lexer } from "../lexer/lexer.js";
import { StyleLexer } from "../lexer/style-lexer.js";
import { StyleParser } from "../parser/style-parser.js";
import { tidyStyleSheet } from "../style/tidy.js";
import { edgeBaseForm } from "../style/edge-endpoint-literal.js";
import { resolveStyles } from "../resolver/style-resolver.js";
import { TokenType, type SourceRange } from "../types/tokens.js";
import type { KrsNode } from "../types/ast.js";

// #3523: the `.krs.style` lexer read `\n` in a string as `n`, while the `.krs`
// lexer reads it as a newline, so a quoted id copied from a model into a sheet
// named something else. The sheet also kept a string value unescaped in its
// declaration text, so `karasu fmt` wrote `"say \"hi\""` back as
// `"say "hi""`. These tests start from sheet text.

/** The value of the one string literal in `source`, as `lexer` reads it. */
function literalValue(lexer: { tokenize(): { type: TokenType; value: string }[] }): string {
  const [token] = lexer.tokenize();
  expect(token.type).toBe(TokenType.StringLiteral);
  return token.value;
}

describe("a string literal reads the same in .krs and .krs.style (TPL-1415)", () => {
  it.each([
    ['"plain"', "plain"],
    ['"a\\nb"', "a\nb"],
    ['"say \\"hi\\""', 'say "hi"'],
    ['"C:\\\\dir"', "C:\\dir"],
    ['"a\\qb"', "aqb"],
    ['"line\nbreak"', "line\nbreak"],
  ])("reads %s as %j in both lexers", (literal, expected) => {
    expect(literalValue(new Lexer(literal))).toBe(expected);
    expect(literalValue(new StyleLexer(literal))).toBe(expected);
  });
});

const LOC: SourceRange = {
  start: { line: 1, column: 1, offset: 0 },
  end: { line: 1, column: 1, offset: 0 },
};

/** The `badge-label` the sheet gives a service, as the renderer receives it. */
function badgeLabel(sheet: string): string | undefined {
  const parsed = StyleParser.parse(sheet);
  expect(parsed.diagnostics).toEqual([]);
  const node = {
    kind: "service",
    id: "Svc",
    tags: [],
    annotations: [],
    children: [],
    edges: [],
    loc: LOC,
    properties: { links: [] },
  } as unknown as KrsNode;
  return resolveStyles([node], [parsed.value]).nodes.get("Svc")?.badgeLabel;
}

describe("a string value in a style sheet (#3523)", () => {
  // Every value a sheet could write before keeps its meaning: only `\n`
  // changes, from `n` to a newline.
  it.each([
    ['"db"', "db"],
    ['"say \\"hi\\""', 'say "hi"'],
    ['"C:\\\\dir"', "C:\\dir"],
    ['"a\\qb"', "aqb"],
    ['"a b"', "a b"],
  ])("keeps the meaning of badge-label: %s", (value, expected) => {
    expect(badgeLabel(`service { badge-label: ${value}; }`)).toBe(expected);
  });

  it("reads \\n in a value as a newline, as the .krs lexer does", () => {
    expect(badgeLabel('service { badge-label: "a\\nb"; }')).toBe("a\nb");
  });

  it("names the edge of a .krs id written with \\n in an edge selector", () => {
    const [rule] = StyleParser.parse('edge#"a\\nb"->c { color: red; }').value.rules;
    expect(rule.selector.edgeId).toBe(edgeBaseForm("a\nb", "->", "c"));
  });
});

describe("karasu fmt keeps a string value's escapes (#3523, TPL-1101)", () => {
  /** The decoded value of every string atom, in source order. */
  function strings(sheet: string): string[] {
    const out: string[] = [];
    for (const rule of StyleParser.parse(sheet).value.rules) {
      for (const node of Object.values(rule.valueNodes ?? {})) {
        if (node.kind === "string") out.push(node.value);
        if (node.kind === "function") out.push(node.argRaw);
      }
    }
    return out;
  }

  it.each([
    ['service { badge-label: "say \\"hi\\""; }', 'badge-label: "say \\"hi\\"";'],
    ['service { badge-label: "C:\\\\dir"; }', 'badge-label: "C:\\\\dir";'],
    ['service { badge-label: "a\\nb"; }', 'badge-label: "a\\nb";'],
    ['service { badge-label: "line\nbreak"; }', 'badge-label: "line\\nbreak";'],
    ['service { badge-label: "a\\qb"; }', 'badge-label: "aqb";'],
    ['service { shape: url("say \\"hi\\""); }', 'shape: url("say \\"hi\\"");'],
  ])("writes %j back as one line that reads the same", (sheet, declaration) => {
    const { output } = tidyStyleSheet(sheet);
    expect(output).toBe(`service {\n  ${declaration}\n}\n`);
    expect(strings(output)).toEqual(strings(sheet));
    expect(tidyStyleSheet(output).output).toBe(output);
  });
});
