import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import type { SourceRange } from "../types/tokens.js";
import { declarationEnd, openAtEnd } from "./declaration-end.js";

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

  const orgText = 'organization Org { team A @my-mark { member Bo { github "bo" } } team B {} }';
  const deployText = 'deploy Prod { oci api { realizes Shop } oci "web" {} }';

  it("covers a deploy block, its units, and the org nodes, which always have a block (#4371)", () => {
    const { deploys, organizations } = Parser.parse(`${deployText}\n${orgText}`).value;
    const text = `${deployText}\n${orgText}`;
    const of = (node: { loc: SourceRange }) =>
      text.slice(node.loc.start.offset, declarationEnd(text, node.loc));

    expect(of(deploys[0])).toBe(deployText);
    expect(deploys[0].nodes.map(of)).toEqual(["oci api { realizes Shop }", 'oci "web" {}']);
    expect(of(organizations[0])).toBe(orgText);
    const [teamA, teamB] = organizations[0].teams;
    expect(of(teamA)).toBe('team A @my-mark { member Bo { github "bo" } }');
    expect(of(teamA.children[0])).toBe('member Bo { github "bo" }');
    expect(of(teamB)).toBe("team B {}");
  });

  it.each([
    ["resource DB.T #w", " // later"],
    ['resource "DB"."T" [external] @draft #w', "\n    resource DB.V"],
    ["resource DB.T", "\n    #w -> #v"],
  ])("covers the #id of %j and stops before what follows (#4371)", (resource, after) => {
    const text = `domain D {\n  usecase U {\n    ${resource}${after}\n  }\n}`;
    const [node] = Parser.parse(text).value.domains[0].children[0].children;
    expect(text.slice(node.loc.start.offset, declarationEnd(text, node.loc))).toBe(resource);
  });
});

describe("openAtEnd (#4406)", () => {
  it.each([
    ["service A {}\n/* x\nservice B {}", 2],
    ['service A {}\nservice B { label "x }', 2],
    ['service A { description """\n  x }', 1],
    ["/* x", 1],
  ])("finds what %j leaves open", (source, line) => {
    expect(openAtEnd(source)?.loc.line).toBe(line);
  });

  it.each(["", "service A {}", "service A {} // x", "/* x */", 'service A { label "x" }\n'])(
    "finds nothing in %j",
    (source) => {
      expect(openAtEnd(source)).toBeNull();
    },
  );
});
