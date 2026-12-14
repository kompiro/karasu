import { describe, expect, it } from "vitest";
import { Parser } from "./parser.js";

// `<->` used to lose its `<` in the lexer, so the author got a one-way edge and
// no word about it (#3655).
describe("a two-way arrow is refused", () => {
  const parse = (body: string) =>
    Parser.parse(`system S {\n  service A {}\n  service B {}\n${body}\n}`);

  it.each([
    ["A <-> B", "<->", "->", "sync"],
    ["A <--> B", "<-->", "-->", "async"],
  ])(
    "%s is one error on the arrow, and reads on as a one-way edge",
    (body, written, arrow, kind) => {
      const { diagnostics, value } = parse(`  ${body} "calls"`);
      expect(diagnostics).toMatchObject([
        {
          severity: "error",
          code: "two-way-edge",
          params: { written, arrow },
          loc: {
            start: { line: 4, column: 5 },
            end: { line: 4, column: 5 + written.length },
          },
        },
      ]);
      expect(value.systems[0].edges).toMatchObject([{ from: "A", to: "B", kind, label: "calls" }]);
    },
  );

  it("is refused in a block that supplies the source", () => {
    const { diagnostics } = Parser.parse(
      `domain D { entity Order { <-> Invoice } entity Invoice { Invoice <-> Order } }`,
    );
    expect(diagnostics.map((d) => d.code)).toEqual(["two-way-edge", "two-way-edge"]);
  });

  it("leaves the edge on the next line alone", () => {
    const { diagnostics, value } = parse(`  A <-> B\n  "B" -> A`);
    expect(diagnostics.map((d) => d.code)).toEqual(["two-way-edge"]);
    expect(value.systems[0].edges.map((e) => [e.from, e.to, e.label])).toEqual([
      ["A", "B", undefined],
      ["B", "A", undefined],
    ]);
  });
});
