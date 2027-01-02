import { describe, it, expect } from "vitest";
import { StyleParser, computeSpecificity } from "./style-parser.js";
import type { ValueNode } from "../types/value-node.js";

describe("StyleParser", () => {
  it("parses empty input", () => {
    const result = StyleParser.parse("");
    expect(result.value.rules).toHaveLength(0);
  });

  it("parses a type selector", () => {
    const result = StyleParser.parse(`
service {
  background-color: #1D4ED8;
  color: #DBEAFE;
}
    `);
    expect(result.value.rules).toHaveLength(1);
    const rule = result.value.rules[0];
    expect(rule.selector.nodeType).toBe("service");
    expect(rule.properties["background-color"]).toBe("#1D4ED8");
    expect(rule.properties["color"]).toBe("#DBEAFE");
  });

  // #3032: the lexer dropped the `-`, so the declaration read `8px`.
  it("keeps the sign of a negative value", () => {
    const result = StyleParser.parse("edge { label-offset: -8px; }");
    expect(result.value.rules[0].properties["label-offset"]).toBe("-8px");
    const twoLengths = StyleParser.parse("edge { label-offset: -4px -8px; }");
    expect(twoLengths.value.rules[0].properties["label-offset"]).toBe("-4px -8px");
  });

  it("parses a tag selector", () => {
    const result = StyleParser.parse(`
[external] {
  border-style: dashed;
}
    `);
    const rule = result.value.rules[0];
    expect(rule.selector.tags).toEqual(["external"]);
    expect(rule.properties["border-style"]).toBe("dashed");
  });

  it("reads a digit-led kebab name as one tag (#2849)", () => {
    const result = StyleParser.parse(`
[3d-secure][2026-q3][2026q3][team-1] {
  border-style: dashed;
}
    `);
    expect(result.diagnostics).toEqual([]);
    expect(result.value.rules[0].selector.tags).toEqual([
      "3d-secure",
      "2026-q3",
      "2026q3",
      "team-1",
    ]);
  });

  it("keeps numeric values with units whole next to digit-led names (#2849)", () => {
    const result = StyleParser.parse(`
service {
  border-width: 2px;
  opacity: 0.6;
  font-size: 1.5em;
  width: 50%;
}
    `);
    expect(result.diagnostics).toEqual([]);
    expect(result.value.rules[0].properties).toMatchObject({
      "border-width": "2px",
      opacity: "0.6",
      "font-size": "1.5em",
      width: "50%",
    });
  });

  it("parses an annotation selector", () => {
    const result = StyleParser.parse(`
@deprecated {
  badge-color: #EF4444;
  badge-icon: "⚠";
  opacity: 0.6;
}
    `);
    const rule = result.value.rules[0];
    expect(rule.selector.annotations).toEqual(["deprecated"]);
    expect(rule.properties["badge-color"]).toBe("#EF4444");
    expect(rule.properties["badge-icon"]).toBe('"⚠"');
    expect(rule.properties["opacity"]).toBe("0.6");
  });

  it("parses a composite selector (type + tag)", () => {
    const result = StyleParser.parse(`
service[external] {
  color: #9CA3AF;
}
    `);
    const rule = result.value.rules[0];
    expect(rule.selector.nodeType).toBe("service");
    expect(rule.selector.tags).toEqual(["external"]);
  });

  it("parses a composite selector (tag + annotation)", () => {
    const result = StyleParser.parse(`
[external]@deprecated {
  border-color: #EF4444;
}
    `);
    const rule = result.value.rules[0];
    expect(rule.selector.tags).toEqual(["external"]);
    expect(rule.selector.annotations).toEqual(["deprecated"]);
  });

  it("parses an ID selector", () => {
    const result = StyleParser.parse(`
#ECommerce {
  background-color: #7C3AED;
}
    `);
    const rule = result.value.rules[0];
    expect(rule.selector.id).toBe("ECommerce");
    expect(rule.properties["background-color"]).toBe("#7C3AED");
  });

  it("parses edge selector", () => {
    const result = StyleParser.parse(`
edge {
  color: #94A3B8;
  stroke-width: 1.5px;
}
    `);
    const rule = result.value.rules[0];
    expect(rule.selector.nodeType).toBe("edge");
    expect(rule.properties["stroke-width"]).toBe("1.5px");
  });

  it("parses edge with tag selector", () => {
    const result = StyleParser.parse(`
edge[async] {
  border-style: dashed;
}
    `);
    const rule = result.value.rules[0];
    expect(rule.selector.nodeType).toBe("edge");
    expect(rule.selector.tags).toEqual(["async"]);
  });

  describe("edge#<id> selector", () => {
    it("parses an edge selector with an author id", () => {
      const result = StyleParser.parse(`
edge#criticalWrite {
  color: #EF4444;
}
      `);
      const rule = result.value.rules[0];
      expect(rule.selector.nodeType).toBe("edge");
      expect(rule.selector.edgeId).toBe("criticalWrite");
    });

    it("parses an edge selector with a sync base id", () => {
      const result = StyleParser.parse(`
edge#A->B {
  color: #EF4444;
}
      `);
      const rule = result.value.rules[0];
      expect(rule.selector.nodeType).toBe("edge");
      expect(rule.selector.edgeId).toBe("A->B");
    });

    it("parses an edge selector with an async base id", () => {
      const result = StyleParser.parse(`
edge#A-->B {
  color: #EF4444;
}
      `);
      const rule = result.value.rules[0];
      expect(rule.selector.nodeType).toBe("edge");
      expect(rule.selector.edgeId).toBe("A-->B");
    });

    it("combines edge id with a tag selector", () => {
      const result = StyleParser.parse(`
edge#criticalWrite[write] {
  color: #EF4444;
}
      `);
      const rule = result.value.rules[0];
      expect(rule.selector.edgeId).toBe("criticalWrite");
      expect(rule.selector.tags).toEqual(["write"]);
    });

    it("parses an edge selector with dot-notation in the base id (usecase->resource synthesized edges)", () => {
      const result = StyleParser.parse(`
edge#SearchProducts->ECommerceDB.ProductTable {
  direction: down;
}
      `);
      const rule = result.value.rules[0];
      expect(rule.selector.nodeType).toBe("edge");
      expect(rule.selector.edgeId).toBe("SearchProducts->ECommerceDB.ProductTable");
      expect(rule.properties["direction"]).toBe("down");
    });

    it("parses an edge selector with dot-notation on the source side", () => {
      const result = StyleParser.parse(`
edge#OrderDB.OrderTable->Logger { color: #EF4444; }
      `);
      const rule = result.value.rules[0];
      expect(rule.selector.edgeId).toBe("OrderDB.OrderTable->Logger");
    });
  });

  // #3520: an id made only of hex digits was lexed as a color, so `#face` was a
  // type selector that matched nothing and `edge#feed` did not parse.
  describe("hex-shaped ids in selector position", () => {
    function selectorOf(source: string) {
      const result = StyleParser.parse(`${source} { color: red; }`);
      expect(result.diagnostics).toEqual([]);
      expect(result.value.rules).toHaveLength(1);
      return result.value.rules[0].selector;
    }

    it.each([
      ["#face", "face"],
      ["#Feed.Items", "Feed.Items"],
      ["#add", "add"],
    ])("reads %s as a node id", (source, id) => {
      const selector = selectorOf(source);
      expect(selector.id).toBe(id);
      expect(selector.nodeType).toBeUndefined();
      expect(computeSpecificity(selector)).toBe(100);
    });

    it.each([
      ["edge#feed", "feed"],
      ["edge#face->db", "face->db"],
      ["edge#face-->db", "face-->db"],
      ["edge#Feed.Items->x", "Feed.Items->x"],
      ["edge#bad.x->c", "bad.x->c"],
      ["edge#123.4->c", "123.4->c"],
      ["edge#abc--d->c", "abc--d->c"],
    ])("reads %s as an edge id", (source, edgeId) => {
      expect(selectorOf(source).edgeId).toBe(edgeId);
    });

    it("reads boundary#<hex> and team#<hex> as ids", () => {
      expect(selectorOf("boundary#cafe").boundaryId).toBe("cafe");
      const team = selectorOf("team#bead");
      expect(team.nodeType).toBe("team");
      expect(team.id).toBe("bead");
    });

    // An endpoint that itself starts with `#` must keep it: only the
    // selector's own `#` is dropped. The base is normalized to the quoted
    // form the canonical id writes (#3480).
    it("keeps a # that belongs to the endpoint", () => {
      expect(selectorOf("edge##abc->c").edgeId).toBe('"#abc"->c');
      expect(selectorOf("edge#a->#abc").edgeId).toBe('a->"#abc"');
    });

    it.each(["#face", "edge#feed", "boundary#cafe", "team#bead", "edge#face->db"])(
      "keeps the source range of %s over the whole selector",
      (source) => {
        const selector = selectorOf(source);
        expect(selector.loc.start.offset).toBe(0);
        expect(selector.loc.end.offset).toBe(source.length);
        expect(selector.loc.end.column).toBe(source.length + 1);
      },
    );
  });

  // #3480: an endpoint that is not one style identifier is written as the
  // `.krs` string literal, and the base is normalized the way the canonical id
  // is built, so a rule written either way matches the same edge.
  describe("quoted edge endpoints", () => {
    function parseOne(source: string) {
      const result = StyleParser.parse(`${source} { color: red; }`);
      return { diagnostics: result.diagnostics, selector: result.value.rules[0]?.selector };
    }

    it.each([
      ['edge#"a b"->c', '"a b"->c'],
      ['edge#a->"b->c"', 'a->"b->c"'],
      ['edge#"a->b"->c', '"a->b"->c'],
      ['edge#"a-"->c', '"a-"->c'],
      ['edge#a->"b-"', 'a->"b-"'],
      ['edge#"a b"-->c', '"a b"-->c'],
      ['edge#"a\\"b"->c', '"a\\"b"->c'],
    ])("reads %s as the base %s", (source, edgeId) => {
      const { diagnostics, selector } = parseOne(source);
      expect(diagnostics).toEqual([]);
      expect(selector?.edgeId).toBe(edgeId);
    });

    it("normalizes a needless literal to the bare base", () => {
      expect(parseOne('edge#"a"->"c"').selector?.edgeId).toBe("a->c");
    });

    // `a- -> c` reads the trailing `-` into the from endpoint; the base quotes
    // it so it no longer equals the async `a-->c`.
    it("normalizes edge#a- -> c to the sync base of the endpoint a-", () => {
      expect(parseOne("edge#a- -> c").selector?.edgeId).toBe('"a-"->c');
    });

    // A `#`-prefixed endpoint that is not hex-shaped lexes as `#` + identifier;
    // it is the endpoint `#db`, written `"#db"` in the base (#3606 review).
    it.each([
      ["edge#a->#db", 'a->"#db"'],
      ["edge##db->c", '"#db"->c'],
      ['edge#a->"#db"', 'a->"#db"'],
    ])("reads %s as the base %s", (source, edgeId) => {
      const { diagnostics, selector } = parseOne(source);
      expect(diagnostics).toEqual([]);
      expect(selector?.edgeId).toBe(edgeId);
    });

    // An author id is one identifier; a literal or `#db` with no arrow is an
    // endpoint missing its other half.
    it.each(['edge#"a b"', "edge##db"])("reports %s, which has no arrow", (source) => {
      const { diagnostics } = parseOne(source);
      expect(diagnostics.map((d) => d.code)).toEqual(["style-token-type-mismatch"]);
      expect(diagnostics[0].params).toMatchObject({ expected: "Arrow" });
    });

    it("reports a missing id once", () => {
      expect(parseOne("edge#").diagnostics.map((d) => d.params)).toEqual([
        { expected: "Identifier", got: "LeftBrace", value: "{" },
      ]);
    });

    it("reads [from=] / [to=] string literals as the endpoint value", () => {
      const { diagnostics, selector } = parseOne('edge[from="a b"][to="b->c"]');
      expect(diagnostics).toEqual([]);
      expect(selector?.edgeFrom).toBe("a b");
      expect(selector?.edgeTo).toBe("b->c");
    });

    it("covers a quoted endpoint in the selector range", () => {
      const source = 'edge#a->"b c"';
      const { selector } = parseOne(source);
      expect(selector?.loc.end.offset).toBe(source.length);
    });
  });

  describe("edge[from=<id>] / edge[to=<id>] selector", () => {
    it("parses a source selector", () => {
      const result = StyleParser.parse(`edge[from=ApiGateway] { color: #3B82F6; }`);
      const rule = result.value.rules[0];
      expect(rule.selector.nodeType).toBe("edge");
      expect(rule.selector.edgeFrom).toBe("ApiGateway");
      expect(rule.selector.edgeTo).toBeUndefined();
      expect(rule.selector.tags).toEqual([]);
    });

    it("parses a target selector", () => {
      const result = StyleParser.parse(`edge[to=ApiGateway] { color: #10B981; }`);
      const rule = result.value.rules[0];
      expect(rule.selector.edgeTo).toBe("ApiGateway");
      expect(rule.selector.edgeFrom).toBeUndefined();
    });

    it("allows dot-notation endpoints (synthesized usecase->resource edges)", () => {
      const result = StyleParser.parse(`edge[to=OrderDB.OrderTable] { color: #EF4444; }`);
      const rule = result.value.rules[0];
      expect(rule.selector.edgeTo).toBe("OrderDB.OrderTable");
    });

    it("combines a from predicate with a tag selector", () => {
      const result = StyleParser.parse(`edge[from=ApiGateway][async] { color: #3B82F6; }`);
      const rule = result.value.rules[0];
      expect(rule.selector.edgeFrom).toBe("ApiGateway");
      expect(rule.selector.tags).toEqual(["async"]);
    });

    it("does not confuse a plain tag selector with an endpoint predicate", () => {
      const result = StyleParser.parse(`edge[external] { color: #3B82F6; }`);
      const rule = result.value.rules[0];
      expect(rule.selector.tags).toEqual(["external"]);
      expect(rule.selector.edgeFrom).toBeUndefined();
      expect(rule.selector.edgeTo).toBeUndefined();
    });

    it("emits a diagnostic for an unknown attribute key", () => {
      const result = StyleParser.parse(`edge[source=ApiGateway] { color: #3B82F6; }`);
      expect(result.diagnostics.some((d) => d.code === "unknown-edge-selector-attribute")).toBe(
        true,
      );
    });
  });

  it("parses grouped selectors", () => {
    const result = StyleParser.parse(`
service, domain {
  border-radius: 8px;
}
    `);
    expect(result.value.rules).toHaveLength(2);
    expect(result.value.rules[0].selector.nodeType).toBe("service");
    expect(result.value.rules[1].selector.nodeType).toBe("domain");
    // Both should have the same properties
    expect(result.value.rules[0].properties["border-radius"]).toBe("8px");
    expect(result.value.rules[1].properties["border-radius"]).toBe("8px");
  });

  it("parses shape property", () => {
    const result = StyleParser.parse(`
user {
  shape: user;
}
    `);
    expect(result.value.rules[0].properties["shape"]).toBe("user");
  });

  it("parses shape url value", () => {
    const result = StyleParser.parse(`
service {
  shape: url("shapes/cloud.svg");
}
    `);
    expect(result.value.rules[0].properties["shape"]).toBe('url("shapes/cloud.svg")');
  });

  it("parses font-family with comma-separated values", () => {
    const result = StyleParser.parse(`
service {
  font-family: "Noto Sans JP", sans-serif;
}
    `);
    expect(result.value.rules[0].properties["font-family"]).toBe('"Noto Sans JP" , sans-serif');
  });

  it("handles comments", () => {
    const result = StyleParser.parse(`
/* Node styles */
service {
  // Primary color
  color: #DBEAFE;
}
    `);
    expect(result.value.rules).toHaveLength(1);
    expect(result.value.rules[0].properties["color"]).toBe("#DBEAFE");
  });

  it("parses multiple rule sets", () => {
    const result = StyleParser.parse(`
service {
  background-color: #0369A1;
}
domain {
  background-color: #15803D;
}
[external] {
  border-style: dashed;
}
    `);
    expect(result.value.rules).toHaveLength(3);
  });
});

describe("StyleParser AST shape (Phase 1)", () => {
  it("attaches a SourceRange to each rule, selector, and declaration", () => {
    const result = StyleParser.parse(`service {\n  color: #DBEAFE;\n}\n`);
    const rule = result.value.rules[0];
    expect(rule.loc.start.line).toBeGreaterThan(0);
    expect(rule.loc.end.offset).toBeGreaterThan(rule.loc.start.offset);
    expect(rule.selector.loc.start.line).toBeGreaterThan(0);
    expect(rule.declarationLocs["color"]).toBeDefined();
    expect(rule.declarationLocs["color"].start.offset).toBeGreaterThan(
      rule.selector.loc.end.offset,
    );
  });

  it("uses `<anonymous>` as the default sheetId", () => {
    const result = StyleParser.parse(`service { color: red; }`);
    expect(result.value.sheetId).toBe("<anonymous>");
    expect(result.value.rules[0].sheetId).toBe("<anonymous>");
  });

  it("threads an explicit sheetId through every rule", () => {
    const result = StyleParser.parse(`service { color: red; }`, "/project/site.krs.style");
    expect(result.value.sheetId).toBe("/project/site.krs.style");
    expect(result.value.rules[0].sheetId).toBe("/project/site.krs.style");
  });
});

describe("StyleParser comma-as-separator recovery (#1168)", () => {
  it("emits an error and recovers when `,` is used between properties", () => {
    const result = StyleParser.parse(`edge#A->B { color: red, direction: down; }`);
    const errors = result.diagnostics.filter((d) => d.severity === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe("expected-semicolon-between-properties");
    expect(errors[0].params).toEqual({ property: "color" });
    expect(result.value.rules[0].properties).toEqual({
      color: "red",
      direction: "down",
    });
  });

  it("emits one diagnostic per misplaced comma", () => {
    const result = StyleParser.parse(`service { a: 1, b: 2, c: 3; }`);
    const errors = result.diagnostics.filter(
      (d) => d.code === "expected-semicolon-between-properties",
    );
    expect(errors).toHaveLength(2);
    expect(result.value.rules[0].properties).toEqual({ a: "1", b: "2", c: "3" });
  });

  it("does not flag legitimate comma-separated values like font-family", () => {
    const result = StyleParser.parse(`service { font-family: "Noto", sans-serif; }`);
    const errors = result.diagnostics.filter(
      (d) => d.code === "expected-semicolon-between-properties",
    );
    expect(errors).toHaveLength(0);
    expect(result.value.rules[0].properties["font-family"]).toBe('"Noto" , sans-serif');
  });
});

describe("computeSpecificity", () => {
  it("type selector = 1", () => {
    expect(computeSpecificity({ nodeType: "service", tags: [], annotations: [], facets: [] })).toBe(
      1,
    );
  });

  it("tag selector = 10", () => {
    expect(computeSpecificity({ tags: ["external"], annotations: [], facets: [] })).toBe(10);
  });

  it("annotation selector = 10", () => {
    expect(computeSpecificity({ tags: [], annotations: ["deprecated"], facets: [] })).toBe(10);
  });

  it("type + tag = 11", () => {
    expect(
      computeSpecificity({
        nodeType: "service",
        tags: ["external"],
        annotations: [],
        facets: [],
      }),
    ).toBe(11);
  });

  it("tag + annotation = 20", () => {
    expect(
      computeSpecificity({ tags: ["external"], annotations: ["deprecated"], facets: [] }),
    ).toBe(20);
  });

  it("id = 100", () => {
    expect(computeSpecificity({ id: "ECommerce", tags: [], annotations: [], facets: [] })).toBe(
      100,
    );
  });

  it("edge id = 100, edge#<id> with type = 101", () => {
    expect(
      computeSpecificity({ edgeId: "criticalWrite", tags: [], annotations: [], facets: [] }),
    ).toBe(100);
    expect(
      computeSpecificity({
        nodeType: "edge",
        edgeId: "criticalWrite",
        tags: [],
        annotations: [],
        facets: [],
      }),
    ).toBe(101);
  });

  it("edge[from=X] / edge[to=X] = 11 (edge kind + endpoint predicate)", () => {
    expect(
      computeSpecificity({
        nodeType: "edge",
        edgeFrom: "ApiGateway",
        tags: [],
        annotations: [],
        facets: [],
      }),
    ).toBe(11);
    expect(
      computeSpecificity({
        nodeType: "edge",
        edgeTo: "ApiGateway",
        tags: [],
        annotations: [],
        facets: [],
      }),
    ).toBe(11);
  });
});

describe("StyleParser trivia preservation (Phase 2)", () => {
  it("attaches a leading block comment to the rule that follows", () => {
    const result = StyleParser.parse(`/* heading */\nservice { color: red; }\n`);
    const rule = result.value.rules[0];
    expect(rule.leadingTrivia).toHaveLength(1);
    expect(rule.leadingTrivia![0].kind).toBe("block-comment");
    expect(rule.leadingTrivia![0].text).toBe("/* heading */");
  });

  it("attaches a leading line comment to the rule that follows", () => {
    const result = StyleParser.parse(`// note\nservice { color: red; }\n`);
    const rule = result.value.rules[0];
    expect(rule.leadingTrivia).toHaveLength(1);
    expect(rule.leadingTrivia![0].kind).toBe("line-comment");
    expect(rule.leadingTrivia![0].text).toBe("// note");
  });

  it("attaches a same-line trailing block comment to a declaration", () => {
    const result = StyleParser.parse(`service { color: red; /* primary */ }\n`);
    const rule = result.value.rules[0];
    expect(rule.declarationTrivia?.color?.trailing).toHaveLength(1);
    expect(rule.declarationTrivia?.color?.trailing[0].kind).toBe("block-comment");
    expect(rule.declarationTrivia?.color?.trailing[0].text).toBe("/* primary */");
  });

  it("attaches a same-line trailing line comment to a declaration", () => {
    const result = StyleParser.parse(`service { color: red; // primary\n}\n`);
    const rule = result.value.rules[0];
    expect(rule.declarationTrivia?.color?.trailing).toHaveLength(1);
    expect(rule.declarationTrivia?.color?.trailing[0].kind).toBe("line-comment");
    expect(rule.declarationTrivia?.color?.trailing[0].text).toBe("// primary");
  });

  it("attaches a leading comment between declarations to the next declaration", () => {
    const result = StyleParser.parse(
      `service {\n  color: red;\n  // group: visual\n  background-color: blue;\n}\n`,
    );
    const rule = result.value.rules[0];
    expect(rule.declarationTrivia?.color?.trailing).toEqual([]);
    expect(rule.declarationTrivia?.["background-color"]?.leading).toHaveLength(1);
    expect(rule.declarationTrivia?.["background-color"]?.leading[0].text).toBe("// group: visual");
  });

  it("preserves a blank line between rules as Trivia on the next rule", () => {
    const result = StyleParser.parse(`service { color: red; }\n\nedge { color: blue; }\n`);
    const second = result.value.rules[1];
    const blankLineTrivia = (second.leadingTrivia ?? []).filter((t) => t.kind === "blank-line");
    expect(blankLineTrivia.length).toBeGreaterThan(0);
  });

  it("collapses multiple consecutive blank lines into a single blank-line trivia", () => {
    const result = StyleParser.parse(`service { color: red; }\n\n\n\nedge { color: blue; }\n`);
    const second = result.value.rules[1];
    const blankLineTrivia = (second.leadingTrivia ?? []).filter((t) => t.kind === "blank-line");
    expect(blankLineTrivia).toHaveLength(1);
  });

  it("captures trivia between the last `;` and `}` as the last declaration's trailing", () => {
    const result = StyleParser.parse(`service {\n  color: red;\n  // tail note\n}\n`);
    const rule = result.value.rules[0];
    const trailing = rule.declarationTrivia?.color?.trailing ?? [];
    expect(trailing.some((t) => t.text === "// tail note")).toBe(true);
  });

  it("preserves trailing trivia after the file's last rule on the sheet", () => {
    const result = StyleParser.parse(`service { color: red; }\n/* footer */\n`);
    expect(result.value.trailingTrivia).toBeDefined();
    expect(result.value.trailingTrivia!.some((t) => t.text === "/* footer */")).toBe(true);
  });

  it("does not duplicate trivia across grouped selectors", () => {
    // `a, b { ... }` expands into two rules, but the leading comment must
    // attach to only the first.
    const result = StyleParser.parse(`/* shared */\nservice, edge { color: red; }\n`);
    expect(result.value.rules[0].leadingTrivia).toHaveLength(1);
    expect(result.value.rules[1].leadingTrivia).toEqual([]);
  });
});

describe("StyleParser ValueNode AST (Phase 3 / step 1)", () => {
  // Type-narrowing helper that throws on mismatch. Avoids the
  // `expect()` inside `if` pattern that oxlint forbids
  // (no-conditional-expect).
  function expectKind<K extends ValueNode["kind"]>(
    node: ValueNode,
    kind: K,
  ): Extract<ValueNode, { kind: K }> {
    if (node.kind !== kind) {
      throw new Error(`Expected ValueNode kind "${kind}", got "${node.kind}"`);
    }
    return node as Extract<ValueNode, { kind: K }>;
  }

  it("classifies a hex color value", () => {
    const result = StyleParser.parse(`service { color: #1A2B3C; }`);
    const node = expectKind(result.value.rules[0].valueNodes!.color, "hex");
    expect(node.value).toBe("#1A2B3C");
  });

  it("classifies a bare identifier value", () => {
    const result = StyleParser.parse(`edge { direction: down; }`);
    const node = expectKind(result.value.rules[0].valueNodes!.direction, "ident");
    expect(node.value).toBe("down");
  });

  it("classifies a unitless number value", () => {
    const result = StyleParser.parse(`service { opacity: 0.6; }`);
    const node = expectKind(result.value.rules[0].valueNodes!.opacity, "number");
    expect(node.value).toBe(0.6);
    expect(node.raw).toBe("0.6");
  });

  it("classifies a length value with a unit", () => {
    const result = StyleParser.parse(`service { font-size: 12px; }`);
    const node = expectKind(result.value.rules[0].valueNodes!["font-size"], "length");
    expect(node.value).toBe(12);
    expect(node.unit).toBe("px");
    expect(node.raw).toBe("12");
  });

  it("classifies a quoted string value", () => {
    const result = StyleParser.parse(`@deprecated { badge-icon: "warn"; }`);
    const node = expectKind(result.value.rules[0].valueNodes!["badge-icon"], "string");
    expect(node.value).toBe("warn");
  });

  it("classifies a function value like url(...)", () => {
    const result = StyleParser.parse(`service { shape: url("shapes/cloud.svg"); }`);
    const node = expectKind(result.value.rules[0].valueNodes!.shape, "function");
    expect(node.name).toBe("url");
    expect(node.argRaw).toBe("shapes/cloud.svg");
  });

  it("classifies a comma-separated list (font-family)", () => {
    const result = StyleParser.parse(`service { font-family: "Noto Sans JP", sans-serif; }`);
    const node = expectKind(result.value.rules[0].valueNodes!["font-family"], "list");
    expect(node.items.map((i) => i.kind)).toEqual(["string", "ident"]);
  });

  it("attaches a SourceRange to each ValueNode", () => {
    const result = StyleParser.parse(`service { color: #1A2B3C; }`);
    const node = result.value.rules[0].valueNodes!.color;
    expect(node.loc.start.offset).toBeGreaterThan(0);
    expect(node.loc.end.offset).toBeGreaterThan(node.loc.start.offset);
  });

  // #3613: a string atom took its end from the decoded value, which has lost
  // the quotes and escapes, so it stopped before the closing quote and inside
  // its own declaration's range.
  it.each([
    ['"a b"', "without escapes"],
    ['"say \\"hi\\""', "with escapes"],
    ['"a\\nb"', "with a \\n escape"],
  ])("ends a string atom %s (%s) at its closing quote", (literal) => {
    const source = `service { label: ${literal}; }`;
    const rule = StyleParser.parse(source).value.rules[0];
    const node = rule.valueNodes!.label;
    expect([node.loc.start.offset, node.loc.end.offset]).toEqual([
      source.indexOf(literal),
      source.indexOf(literal) + literal.length,
    ]);
    expect(node.loc.end.offset).toBeLessThanOrEqual(rule.declarationLocs.label.end.offset);
  });

  // #4501: the lexer drops `.` and `/` between tokens, so the path named another file.
  it.each([
    ["../icons/pay.svg", "../icons/pay.svg"],
    ["'./pay.svg'", "./pay.svg"],
    ["\n  ./pay.svg\n", "./pay.svg"],
    ["https://example.com/pay.svg", "https://example.com/pay.svg"],
    ["icons/3d-支払い.svg", "icons/3d-支払い.svg"],
    ["database", "database"],
    ["'client-web'", "client-web"],
    ["../my icons/pay.svg", "../my icons/pay.svg"],
    ["'my icon'", "my icon"],
    ["https://example.com/a b.svg", "https://example.com/a b.svg"],
    ["../pay.svg /* v2 */", "../pay.svg"],
    ["database /* v1.0 */", "database"],
    ['"a.svg" /* v2 */', "a.svg"],
    ["/* icon */ database", "database"],
    ["database/* v1.0 */", "database"],
    ["database // v1.0\n", "database"],
    ["./pay.svg // note\n", "./pay.svg"],
    ["/* v2 */ './pay.svg'/* (old) */", "./pay.svg"],
    ["'./pay (1).svg'", "./pay (1).svg"],
    ["./it's.svg", "./it's.svg"],
    ["//example.com/pay.svg", "//example.com/pay.svg"],
    // U+0085 is a space to the lexer, though not to `\s` or `trimEnd`.
    ...[" ", "\u0085"].flatMap((space) => [
      [`'database'${space}`, "database"],
      [`${space}./pay.svg${space}`, "./pay.svg"],
      [`${space}'./pay.svg'${space}`, "./pay.svg"],
    ]),
    ["", ""],
  ])("keeps a url() argument without double quotes as written: %j", (written, argRaw) => {
    const source = `#A { shape: url(${written}); color: #fff; }\n#B { shape: box; }`;
    const { value, diagnostics } = StyleParser.parse(source);
    expect(diagnostics).toEqual([]);
    expect(value.rules).toHaveLength(2);
    expect(value.rules[0].properties).toEqual({ shape: `url("${argRaw}")`, color: "#fff" });
    const { loc } = value.rules[0].valueNodes!.shape;
    expect(source.slice(loc.start.offset, loc.end.offset)).toBe(`url(${written})`);
  });

  it.each(["./a\n.svg", "./a (1).svg", "'./a.svg' b", './a"b".svg', "'./a.svg", "'./a.svg\n", "'"])(
    "refuses a url() path it cannot read whole: %j",
    (written) => {
      const { diagnostics } = StyleParser.parse(`#A { shape: url(${written}); }`);
      expect(diagnostics.map((d) => d.code)).toContain("style-token-type-mismatch");
    },
  );

  // Scanned again for each `url(`, this took over ten seconds: more than a test may.
  it("reads many url( on one line in linear time", () => {
    const { diagnostics } = StyleParser.parse(`#A { shape: ${"url( ".repeat(20_000)}; }`);
    expect(diagnostics).not.toEqual([]);
  });

  it("keeps a backslash in a url() argument without double quotes", () => {
    const { value } = StyleParser.parse(String.raw`#A { shape: url(.\icons\pay.svg); }`);
    expect(value.rules[0].valueNodes!.shape).toMatchObject({ argRaw: String.raw`.\icons\pay.svg` });
  });

  it("ends a url() atom at its closing parenthesis", () => {
    const source = 'service { shape: url("db"); }';
    const node = StyleParser.parse(source).value.rules[0].valueNodes!.shape;
    expect(node.loc.end.offset).toBe(source.indexOf(")") + 1);
  });

  it("keeps the canonical string properties intact alongside the ValueNode", () => {
    // Existing consumers (resolver / Tidy / svg-builder) read
    // `properties` — adding `valueNodes` must not change that side.
    const result = StyleParser.parse(
      `service { color: #1A2B3C; font-family: "Noto", sans-serif; opacity: 0.6; }`,
    );
    const rule = result.value.rules[0];
    expect(rule.properties.color).toBe("#1A2B3C");
    expect(rule.properties["font-family"]).toBe('"Noto" , sans-serif');
    expect(rule.properties.opacity).toBe("0.6");
  });

  // #3141: every atom the author wrote reaches the validator, so a value the
  // schema does not accept cannot slip past it as "unclassified".
  describe("space-separated values (#3141)", () => {
    it("keeps a single atom as itself", () => {
      const result = StyleParser.parse(`edge { label-offset: 8px; }`);
      expectKind(result.value.rules[0].valueNodes!["label-offset"], "length");
    });

    it("keeps two atoms with no comma as a sequence, spanning both", () => {
      const result = StyleParser.parse(`edge { label-offset: 4px 8px; }`, "a", "a.krs.style");
      const node = expectKind(result.value.rules[0].valueNodes!["label-offset"], "sequence");
      expect(node.items.map((i) => i.kind)).toEqual(["length", "length"]);
      const [first, second] = node.items;
      expect(node.loc.start).toEqual(first.loc.start);
      expect(node.loc.end).toEqual(second.loc.end);
      expect(node.loc.file).toBe("a.krs.style");
    });

    it("keeps every atom of a longer sequence, in order", () => {
      const result = StyleParser.parse(`edge { label-offset: 4px 8px 12px; }`);
      const node = expectKind(result.value.rules[0].valueNodes!["label-offset"], "sequence");
      expect(node.items.map((i) => (i.kind === "length" ? i.value : null))).toEqual([4, 8, 12]);
    });

    it("makes a multi-word list item a sequence instead of its first word", () => {
      const result = StyleParser.parse(`service { font-family: Noto Sans, serif; }`);
      const list = expectKind(result.value.rules[0].valueNodes!["font-family"], "list");
      const name = expectKind(list.items[0], "sequence");
      expect(name.items.map((i) => (i.kind === "ident" ? i.value : null))).toEqual([
        "Noto",
        "Sans",
      ]);
      expectKind(list.items[1], "ident");
      expect(result.value.rules[0].properties["font-family"]).toBe("Noto Sans , serif");
    });

    it("does not split a quoted name or a url() argument", () => {
      const quoted = StyleParser.parse(`service { font-family: "Noto Sans", serif; }`);
      const list = expectKind(quoted.value.rules[0].valueNodes!["font-family"], "list");
      expect(list.items.map((i) => i.kind)).toEqual(["string", "ident"]);
      const url = StyleParser.parse(`service { shape: url("a b"); }`);
      expect(expectKind(url.value.rules[0].valueNodes!.shape, "function").argRaw).toBe("a b");
    });

    it("keeps a malformed hex as one hex atom, so the color is what gets reported", () => {
      const result = StyleParser.parse(`service { color: #zzzz; }`);
      expect(result.diagnostics).toEqual([]);
      expect(expectKind(result.value.rules[0].valueNodes!.color, "hex").value).toBe("#zzzz");
    });
  });

  describe("refused values (#3141)", () => {
    function refused(src: string, property: string) {
      const result = StyleParser.parse(src);
      const rule = result.value.rules[0];
      expect(rule.properties[property]).toBeUndefined();
      expect(rule.valueNodes![property]).toBeUndefined();
      return result.diagnostics;
    }

    it("refuses a token no value can hold, with its position", () => {
      const diags = refused(`service { color: red [x]; }`, "color");
      expect(diags).toHaveLength(1);
      expect(diags[0]).toMatchObject({
        code: "style-token-type-mismatch",
        params: { got: "LeftBracket", value: "[" },
      });
      expect(diags[0].loc?.start.column).toBe(22);
    });

    it("refuses an empty value", () => {
      const diags = refused(`service { color: ; opacity: 0.5; }`, "color");
      expect(diags.map((d) => d.code)).toEqual(["style-token-type-mismatch"]);
    });

    it("does not report a declaration twice after reading its comma as a semicolon", () => {
      const result = StyleParser.parse(`service { color: , font-size: 12px; }`);
      expect(result.diagnostics.map((d) => d.code)).toEqual([
        "expected-semicolon-between-properties",
      ]);
      expect(result.value.rules[0].properties).toEqual({ "font-size": "12px" });
    });

    it("refuses an empty comma item, in the middle or at the end", () => {
      expect(refused(`service { font-family: a, , b; }`, "font-family")).toHaveLength(1);
      expect(refused(`service { font-family: serif,; }`, "font-family")).toHaveLength(1);
    });
  });
});

// #2715: the parse diagnostics used to carry no position at all, so a sheet's
// syntax error could only be reported against whichever `.krs` imported it.
describe("StyleParser source positions", () => {
  const FILE = "/project/theme.krs.style";

  const cases: { code: string; source: string; line: number; column: number }[] = [
    // The stray closing brace on line 4.
    {
      code: "style-token-type-mismatch",
      source: `service {\n  fill: #fff;\n}\n}\n`,
      line: 4,
      column: 1,
    },
    {
      code: "unknown-edge-selector-attribute",
      source: `edge[\n  via=Api] {\n}\n`,
      line: 2,
      column: 3,
    },
    {
      code: "expected-style-property-name",
      source: `service {\n  fill: #fff;\n  ;\n}\n`,
      line: 3,
      column: 3,
    },
    {
      code: "expected-semicolon-between-properties",
      source: `service {\n  fill: #fff, stroke: #000;\n}\n`,
      line: 2,
      column: 13,
    },
  ];

  for (const { code, source, line, column } of cases) {
    it(`locates ${code} at the offending token, in the sheet's file`, () => {
      const result = StyleParser.parse(source, "sheet", FILE);
      const diagnostic = result.diagnostics.find((d) => d.code === code);

      expect(diagnostic?.loc?.start).toMatchObject({ line, column });
      expect(diagnostic?.loc?.file).toBe(FILE);
    });
  }

  it("stamps the file onto rule, declaration and value ranges", () => {
    const result = StyleParser.parse(`service {\n  fill: #fff, #000;\n}\n`, "sheet", FILE);
    const rule = result.value.rules[0];

    expect(rule.loc.file).toBe(FILE);
    expect(rule.selector.loc.file).toBe(FILE);
    expect(rule.declarationLocs.fill.file).toBe(FILE);
    expect(rule.valueNodes?.fill.loc.file).toBe(FILE);
  });

  // A sheet id is not a path: the built-in sheets pass synthetic ids, and
  // treating one as a file would name a document that does not exist.
  it("never takes the sheet id for a file", () => {
    const result = StyleParser.parse(`service {\n  fill: #fff;\n}\n}\n`, "/looks/like/a/path");

    expect(result.value.rules[0].loc.file).toBeUndefined();
    const mismatch = result.diagnostics.find((d) => d.code === "style-token-type-mismatch");
    expect(mismatch?.loc && Object.keys(mismatch.loc)).toEqual(["start", "end"]);
  });
});
