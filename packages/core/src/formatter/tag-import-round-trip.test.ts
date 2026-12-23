import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { format } from "./formatter.js";
import { tagLiteral } from "./tag-literal.js";

const parseClean = (source: string) => {
  const { value, diagnostics } = Parser.parse(source);
  expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return value;
};

describe("import names round-trip", () => {
  // Every name the parser accepts it accepts bare, and only bare.
  it.each(["store", "Shop.store", "store.Shop", "A, store", "Shop.Order.store", "constructor"])(
    "keeps `import { %s }` as written",
    (names) => {
      const source = `import { ${names} } from "./a.krs"\n`;
      const formatted = format(source);
      expect(formatted).toBe(source);
      expect(parseClean(formatted).nodeImports[0].ids.map((entry) => entry.path)).toEqual(
        names.split(", ").map((name) => name.split(".")),
      );
    },
  );

  it.each(['"store"', 'A."b"'])("cannot be quoted: `import { %s }` does not parse", (name) => {
    const { diagnostics } = Parser.parse(`import { ${name} } from "./a.krs"\n`);
    expect(diagnostics.some((d) => d.severity === "error")).toBe(true);
  });
});

describe("tags round-trip", () => {
  it.each([
    "external",
    "table",
    "system",
    "3d-secure",
    "2026-q3",
    "team-1",
    "legacy-system",
    "日本",
    "constructor",
  ])("prints `%s` bare", (tag) => {
    expect(tagLiteral(tag)).toBe(tag);
  });

  it.each(["my tag", "a - b", "a,b", "]", "", '"', "a//b", "a.b", "a#b", "-a", "a-", "\\"])(
    "keeps `%s` one tag, on a node and on an edge",
    (tag) => {
      const list = JSON.stringify([tag, "core"]);
      const source = `system S {\n  service A ${list}\n  service B\n  A -> B ${list}\n}\n`;
      const formatted = format(source);
      const [system] = parseClean(formatted).systems;
      expect(system.children[0].tags).toEqual([tag, "core"]);
      expect(system.edges[0].tags).toEqual([tag, "core"]);
      expect(format(formatted)).toBe(formatted);
    },
  );

  it("keeps a tag with a line break on one line, so a comment beside it stays", () => {
    const formatted = format('system S {\n  service A ["a\\nb"] // c\n}\n');
    expect(formatted).toContain('["a\\nb"]');
    expect(format(formatted)).toBe(formatted);
  });
});
