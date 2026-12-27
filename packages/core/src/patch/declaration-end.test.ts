import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import { declarationEnd } from "./declaration-end.js";

/** What the first domain of `source` covers. */
function covered(source: string): string {
  const [domain] = Parser.parse(source).value.domains;
  return source.slice(domain.loc.start.offset, declarationEnd(source, domain.loc));
}

describe("declarationEnd (#4331)", () => {
  it.each([
    "domain Lending { usecase Borrow {} }",
    "domain Lending",
    "domain Lending [external, my-tag]",
    'domain "Lending" @my-mark @deprecated(from: "a)b", to: "c")',
    "domain Lending\n  [external]\n  @draft",
  ])("covers the whole of %j and nothing after it", (declaration) => {
    expect(covered(`${declaration} // later\ndomain Catalog {}`)).toBe(declaration);
  });

  it.each(["domain Lending [external", 'domain Lending @deprecated(from: "x"'])(
    "stops an unclosed list at the next brace: %s",
    (open) => {
      expect(covered(`${open}\n}\nservice Rest {}`)).toBe(open);
    },
  );
});
