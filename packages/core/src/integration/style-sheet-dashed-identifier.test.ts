import { describe, it, expect } from "vitest";
import { compile } from "../index.js";
import { StyleParser } from "../parser/style-parser.js";
import { CHROME_FONT_STACK } from "../renderer/rendering-constants.js";

// #3430: an unquoted font name that starts with `-` (`-apple-system`, the
// system font stack karasu's own renderer uses) was refused with
// `style-token-type-mismatch`, so the font was not applied. A value now reads
// a `-` with a word right after it as one identifier, as CSS does. A `-` that
// is not part of a word is still refused (#3140, TPL-2707), and selectors keep
// refusing a leading `-`.

const MODEL = `
system S {
  service A {
    label "A"
  }
  service B {
    label "B"
  }
  A -> B "calls"
}
`;

/** The style sheet's error codes, and the `font-family` values in the SVG. */
function render(styleSource: string): { errors: string[]; fonts: string[]; svg: string } {
  const result = compile(MODEL, { styleSource });
  const errors = result.diagnostics.filter((d) => d.severity === "error").map((d) => d.code ?? "");
  const fonts = [...result.svg.matchAll(/font-family="([^"]*)"/g)].map((m) => m[1]);
  return { errors, fonts, svg: result.svg };
}

describe("a value that starts with `-` (#3430)", () => {
  it('applies font-family: -apple-system, "Segoe UI", sans-serif', () => {
    const sheet = StyleParser.parse(
      'service { font-family: -apple-system, "Segoe UI", sans-serif; }',
    );
    expect(sheet.diagnostics).toEqual([]);
    const node = sheet.value.rules[0].valueNodes?.["font-family"];
    expect(
      node?.kind === "list" && node.items.map((i) => [i.kind, "value" in i && i.value]),
    ).toEqual([
      ["ident", "-apple-system"],
      ["string", "Segoe UI"],
      ["ident", "sans-serif"],
    ]);

    const { errors, fonts } = render(
      'service { font-family: -apple-system, "Segoe UI", sans-serif; }',
    );
    expect(errors).toEqual([]);
    expect(fonts).toContain("-apple-system , &quot;Segoe UI&quot; , sans-serif");
  });

  it("accepts the renderer's own font stack copied into a sheet", () => {
    const { errors, fonts } = render(`service { font-family: ${CHROME_FONT_STACK}; }`);
    expect(errors).toEqual([]);
    expect(fonts.some((f) => f.includes("-apple-system"))).toBe(true);
  });

  it("covers the whole identifier, from the `-`", () => {
    const source = "service { font-family: -apple-system; }";
    const node = StyleParser.parse(source).value.rules[0].valueNodes?.["font-family"];
    expect([node?.loc.start.offset, node?.loc.end.offset]).toEqual([
      source.indexOf("-apple"),
      source.indexOf(";"),
    ]);
  });

  it.each(["- 20px", "-", "--", "--x", "-#abc", "0 - 20px"])(
    "still refuses label-offset: %s with style-token-type-mismatch",
    (value) => {
      const sheet = StyleParser.parse(`edge { label-offset: ${value}; }`);
      expect(sheet.diagnostics.map((d) => d.code)).toEqual(["style-token-type-mismatch"]);
      expect(sheet.value.rules[0].properties).not.toHaveProperty("label-offset");
    },
  );

  it("still reads label-offset: -20px as a signed length", () => {
    const node = StyleParser.parse("edge { label-offset: -20px; }").value.rules[0].valueNodes?.[
      "label-offset"
    ];
    expect(node).toMatchObject({ kind: "length", value: -20, unit: "px" });
  });

  it.each(["edge#A->B", "edge#A-->B"])("still matches the edge selector %s", (selector) => {
    const sheet = StyleParser.parse(`${selector} { color: #ff0000; }`);
    expect(sheet.diagnostics).toEqual([]);
    expect(sheet.value.rules[0].selector.edgeId).toBe(selector.slice("edge#".length));
  });

  it.each(["[-x]", "#-x", "@-x", "edge[from=-x]", "[facets=-x]"])(
    "still refuses a leading `-` in the selector %s",
    (selector) => {
      const sheet = StyleParser.parse(`${selector} { color: #ff0000; }`);
      expect(sheet.diagnostics.map((d) => d.code)).toContain("style-token-type-mismatch");
    },
  );
});
