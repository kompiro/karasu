import { describe, expect, it } from "vitest";
import { buildAllViewsSvg, compile, type CompileOptions } from "./compile.js";

/**
 * Each line has the style its own rules give it. The styles were kept by the two ids and
 * the kind, so two lines that agree on those took the style of the last one (#4493).
 */

const RED = "#FF0000";
const GRAY = "#94A3B8";

const svgOf = (source: string, options: Partial<CompileOptions> = {}): string => {
  const result = compile(source, { diagramType: "system", ...options });
  if (result.diagramType !== "system") throw new Error("not a system diagram");
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result.svg;
};

/** The colour of the line with this label. */
const colorOf = (svg: string, label: string): string | undefined => {
  const start = svg.indexOf(`data-edge-label="${label}"`);
  expect(start).toBeGreaterThan(-1);
  return svg.slice(start).match(/stroke="(#[0-9A-Fa-f]{6})"/)?.[1];
};

const topOf = (svg: string, path: string): number => {
  const start = svg.indexOf(`data-node-path="${path}"`);
  expect(start).toBeGreaterThan(-1);
  return Number(svg.slice(start).match(/ y="([\d.]+)"/)?.[1]);
};

type Mark = { on: string; rule: string };
const MARKS: [string, Mark][] = [
  ["an author id", { on: "#main", rule: "edge#main" }],
  ["a tag", { on: "[external]", rule: "edge[external]" }],
  ["a facet", { on: "{ facets pii }", rule: "edge[facets=pii]" }],
];
const line = (label: string, mark = "") => `Order -> Stock "${label}" ${mark}`;
const FACET = `facet pii { label "PII" }`;

const twoSystems = (first: string, second: string) => `
${FACET}
system Shop {
  service Order {}
  service Stock {}
  ${first}
}
system Admin {
  service Order {}
  service Stock {}
  ${second}
}`;

const oneSystem = (first: string, second: string) => `
${FACET}
system Shop {
  service Order {}
  service Stock {}
  ${first}
  ${second}
}`;

describe.each([
  ["in two systems", twoSystems],
  ["in one system", oneSystem],
])("two lines of one kind between the same two ids, %s (#4493)", (_, model) => {
  describe.each(MARKS)("told apart by %s", (_name, { on, rule }) => {
    it.each([
      ["last", model(line("plain"), line("marked", on))],
      ["first", model(line("marked", on), line("plain"))],
    ])("a rule colors only its line, written %s", (_order, source) => {
      const styleSource = `${rule} { color: ${RED}; }`;
      const svg = svgOf(source, { styleSource });
      expect(colorOf(svg, "marked")).toBe(RED);
      expect(colorOf(svg, "plain")).toBe(GRAY);
    });
  });
});

describe("the same, in the other places that draw a line (#4493)", () => {
  const domains = (label: string, mark = "") =>
    `service Order { domain Cart { Cart -> Item "${label}" ${mark} } domain Item {} }`;
  const EXPANDED = `
system Shop { ${domains("marked", "#main")} }
system Admin { ${domains("plain")} }`;
  const styleSource = `edge#main { color: ${RED}; }`;

  it("between the domains of services expanded in place", () => {
    const svg = svgOf(EXPANDED, { styleSource, expandedContainers: new Set(["Order"]) });
    expect(colorOf(svg, "marked")).toBe(RED);
    expect(colorOf(svg, "plain")).toBe(GRAY);
  });

  it("in the bundle of all views", () => {
    const source = twoSystems(line("marked", "#main"), line("plain"));
    const { svg } = buildAllViewsSvg(source, styleSource);
    expect(colorOf(svg, "marked")).toBe(RED);
    expect(colorOf(svg, "plain")).toBe(GRAY);
  });

  it("when only one of the two is on a cycle", () => {
    const source = twoSystems(`${line("round")}\n  Stock -> Order "back"`, line("plain"));
    const svg = svgOf(source, { styleSource: `edge[cyclic] { color: ${RED}; }` });
    expect(colorOf(svg, "round")).toBe(RED);
    expect(colorOf(svg, "plain")).toBe(GRAY);
  });
});

describe("the direction hint of one of two lines (#4493)", () => {
  const styleSource = "edge#main { direction: up; }";

  it.each([
    ["last", twoSystems(line("plain"), line("marked", "#main")), "Admin", "Shop"],
    ["first", twoSystems(line("marked", "#main"), line("plain")), "Shop", "Admin"],
  ])("moves only the cards of its own system, written %s", (_order, source, hinted, other) => {
    const svg = svgOf(source, { styleSource });
    expect(topOf(svg, `${hinted}.Order`)).toBeGreaterThan(topOf(svg, `${hinted}.Stock`));
    expect(topOf(svg, `${other}.Order`)).toBeLessThan(topOf(svg, `${other}.Stock`));
  });

  it.each([
    ["last", oneSystem(line("plain"), line("marked", "#main"))],
    ["first", oneSystem(line("marked", "#main"), line("plain"))],
  ])("moves the two cards that both lines join, written %s", (_order, source) => {
    const svg = svgOf(source, { styleSource });
    expect(topOf(svg, "Shop.Order")).toBeGreaterThan(topOf(svg, "Shop.Stock"));
  });

  // Only a drill-down layers by the edges, where an `up` beside an edge without one
  // would close a cycle.
  it.each([
    ["last", ["", "#main"]],
    ["first", ["#main", ""]],
  ])("does so on the page of a service too, written %s", (_order, [a, b]) => {
    const source = `
system S {
  service Shop {
    domain Order { Order -> Stock "a" ${a}
      Order -> Stock "b" ${b} }
    domain Stock {}
  }
}`;
    const svg = svgOf(source, { styleSource, viewPath: ["S", "Shop"] });
    expect(topOf(svg, "S.Shop.Order")).toBeGreaterThan(topOf(svg, "S.Shop.Stock"));
  });
});
