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
  ])("names the part for %s", (_, part, message) => {
    expect(() => assembleKrs(OUTLINE, [LENDING, part])).toThrow(message);
  });

  it("refuses a domain that two services declare, instead of picking one", () => {
    const krs = `system S {\n  service A { domain Lending {} }\n  service B { domain Lending {} }\n}\n`;
    expect(() => assembleKrs(krs, [LENDING])).toThrow(/declares domain Lending 2 times/);
  });
});
