import { describe, it, expect } from "vitest";
import { buildAllViewsSvg, compile } from "./compile.js";

/**
 * A view writes the far end of a domain edge its own way: the id a whole path
 * ends in, or a ghost's key. The style pass knows the edge as the `.krs` spells
 * it, so an edge the view respelled was drawn in the default style and an async
 * one read as sync (#3655).
 */
const STYLE = `
domain { background-color: #123456; }
edge[async] { color: #ff0000; }
edge[facets=pii] { color: #00aa00; }
`;

const SVG = { diagramType: "system", styleSource: STYLE } as const;

function svgOf(source: string, options: object): string {
  const result = compile(source, { ...SVG, ...options });
  if (result.diagramType !== "system") throw new Error("not a system diagram");
  // Two broken models draw the same empty diagram.
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result.svg;
}

describe("a domain edge is drawn alike as a bare id and as a whole path", () => {
  const model = (catalog: string, billing: string) => `
facet pii {}
system Shop {
  service Api {
    domain Orders {
      Orders --> ${catalog} { label "reads" facets pii }
      Orders -> ${catalog} "asks"
      Orders --> ${billing} "bills"
    }
    domain Billing {}
  }
  service Web { domain Catalog {} }
}`;
  const bare = model("Catalog", "Billing");
  const whole = model("Shop.Web.Catalog", "Shop.Api.Billing");

  it.each([
    ["the system", {}],
    ["both services expanded", { expandedContainers: new Set(["Api", "Web"]) }],
    ["one service expanded", { expandedContainers: new Set(["Api"]) }],
    ["the service it leaves", { viewPath: ["Shop", "Api"] }],
    ["the service it enters", { viewPath: ["Shop", "Web"] }],
  ])("on %s", (_, options) => {
    expect(svgOf(whole, options)).toBe(svgOf(bare, options));
  });

  it("in the bundle of all views", () => {
    const all = (source: string) => buildAllViewsSvg(source, STYLE).svg;
    expect(all(whole)).toBe(all(bare));
    expect(all(whole)).toContain("#00aa00");
  });
});

describe("a whole path to a block of the same system is drawn as that block", () => {
  const model = (web: string, others: string) => `
system Shop {
  user Buyer {}
  service Api { domain Orders {} -> ${web} "asks" }
  service Web { domain Catalog {} }
  Buyer --> ${web} "browses"
}
${others}`;

  it.each([
    ["a single system", ""],
    ["several systems", "system Erp { service Led {} }"],
  ])("in a model with %s", (_, others) => {
    for (const viewPath of [[], ["Shop"], ["Shop", "Api"], ["Shop", "Web"]]) {
      const options = { viewPath };
      const svg = svgOf(model("Shop.Web", others), options);
      expect(svg).toBe(svgOf(model("Web", others), options));
    }
    expect(svgOf(model("Shop.Web", others), {})).toContain("browses");
  });
});

describe("a ghost domain whose id a local domain holds", () => {
  const source = `
system Shop {
  service A { domain Core {} domain Orders {} }
  service B { domain Orders { Orders --> Core "calls" } }
}`;

  it.each([
    ["the service view", () => svgOf(source, { viewPath: ["Shop", "A"] })],
    ["the bundle of all views", () => buildAllViewsSvg(source, STYLE).svg],
  ])("is painted as its own node on %s", (_, render) => {
    const svg = render();
    const card = svg.slice(svg.indexOf('data-node-id="B.Orders"'));
    expect(card.slice(0, card.indexOf("</g>"))).toContain("#123456");
    expect(svg).toMatch(/<[^>]*stroke="#ff0000"[^>]*stroke-dasharray/);
  });
});
