import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { assembleKrs } from "./assemble-krs.js";

const OUTLINE = `system Library {
  service Desk {
    domain Lending {}
    domain Catalog { label "Catalog" }
  }
}
`;

const LENDING = `domain Lending {
  usecase Borrow {}
}`;

describe("assembleKrs (#4331)", () => {
  it("returns the outline as it is without parts", () => {
    expect(assembleKrs(OUTLINE)).toBe(OUTLINE);
  });

  it("puts each part in the place of its domain and leaves the rest", () => {
    const model = assembleKrs(OUTLINE, [`${LENDING}\n`, `domain Catalog { usecase Search {} }`]);
    expect(model).toBe(`system Library {
  service Desk {
    ${LENDING}
    domain Catalog { usecase Search {} }
  }
}
`);
    expect(Parser.parse(model).diagnostics).toEqual([]);
  });

  it("takes several domains in one part", () => {
    const model = assembleKrs(OUTLINE, [`${LENDING}\ndomain Catalog { usecase Search {} }`]);
    expect(model).toContain("usecase Borrow");
    expect(model).toContain("usecase Search");
  });

  // The parser ends a node without a block at its id.
  describe.each([
    "domain Lending",
    "domain Lending [external]",
    "domain Lending @draft",
    'domain Lending [external, my-tag] @my-mark @deprecated(from: "x") // later',
    'domain "Lending" @draft',
  ])("a domain without a block: %s", (bare) => {
    const outline = (domain: string) =>
      `system Library {\n  service Desk {\n    ${domain}\n    domain Catalog {}\n  }\n}\n`;

    it("gives its whole line to the part", () => {
      const model = assembleKrs(outline(bare), [LENDING]);
      const comment = bare.includes("//") ? " // later" : "";
      expect(model).toBe(outline(LENDING + comment));
    });

    it("goes in whole when it is the part", () => {
      const model = assembleKrs(outline("domain Lending {}"), [bare]);
      const { value, diagnostics } = Parser.parse(model);
      expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      const [lending, catalog] = value.systems[0].children[0].children;
      const [alone] = Parser.parse(bare).value.domains;
      expect([lending.tags, lending.annotations]).toEqual([alone.tags, alone.annotations]);
      expect(catalog.id).toBe("Catalog");
    });
  });

  it.each(['domain Lending @deprecated(from: "x"', "domain Lending [external", "domain Lending {"])(
    "refuses an unclosed declaration instead of taking its neighbour: %s",
    (open) => {
      const krs = `system S {\n  service A {\n    ${open}\n    domain Catalog { label "C" }\n  }\n}\n`;
      expect(() => assembleKrs(krs, [LENDING])).toThrow(/^krs: "[{[(]" at line \d+ has no partner/);
      expect(() => assembleKrs(OUTLINE, [LENDING, open])).toThrow(
        /^parts\[1\]: "[{[(]" at line 1 has no/,
      );
    },
  );

  it("reads no bracket out of a string or a comment", () => {
    const part = 'domain Lending { label "a) [b {" } // }';
    expect(assembleKrs(OUTLINE, [part])).toContain('label "a) [b {"');
  });

  it("keeps the next word apart from a part without a block", () => {
    const krs = "system S { service A { domain Lending {}domain B {} } }";
    expect(assembleKrs(krs, ["domain Lending"])).toBe(
      "system S { service A { domain Lending domain B {} } }",
    );
  });

  it("allows comments around the domains", () => {
    const part = `// the desk\n${LENDING}\n/* done */\n`;
    expect(assembleKrs(OUTLINE, [part])).toContain("usecase Borrow");
  });

  it("replaces the domain, not a service of the same id around it", () => {
    const model = assembleKrs(
      `system Library {\n  service Lending {\n    domain Lending {}\n    domain Catalog {}\n  }\n}\n`,
      [LENDING],
    );
    expect(model).toContain("service Lending {");
    expect(model).toContain("domain Catalog {}");
    expect(model).toContain("usecase Borrow");
  });

  it.each([
    ["a part without a domain", "usecase Borrow {}", /^parts\[1\] has no top-level domain/],
    [
      "a domain the outline lacks",
      "domain Billing {}",
      /^parts\[1\]: domain Billing is not in krs/,
    ],
    [
      "an edge beside the domain",
      'domain Catalog {}\nCatalog -> Lending "asks"',
      /^parts\[1\] holds more than domain blocks, at "Catalog -> Lending/,
    ],
    ["a service beside the domain", "domain Catalog {}\nservice Extra {}", /at "service Extra/],
    ["an import beside the domain", 'import { X } from "./x.krs"\ndomain Catalog {}', /at "import/],
    [
      "a domain of another part",
      "domain Lending {}",
      /^parts\[1\]: domain Lending is in parts twice/,
    ],
  ])("names the part for %s", (_, part, message) => {
    expect(() => assembleKrs(OUTLINE, [LENDING, part])).toThrow(message);
  });

  it("refuses a domain that two services declare, instead of picking one", () => {
    const krs = `system S {\n  service A { domain Lending {} }\n  service B { domain Lending {} }\n}\n`;
    expect(() => assembleKrs(krs, [LENDING])).toThrow(/declares domain Lending 2 times/);
  });
});
