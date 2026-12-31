import { describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { compileSystemDiff } from "./compile-diff.js";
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

describe("a line without a hint beside one that has it (#4493)", () => {
  const spot = (svg: string, path: string, axis: "x" | "y"): number => {
    const start = svg.indexOf(`data-node-path="${path}"`);
    expect(start).toBeGreaterThan(-1);
    return Number(svg.slice(start).match(new RegExp(` ${axis}="([\\d.]+)"`))?.[1]);
  };
  const model = (last: string) => `
system S {
  service A {}
  service B {}
  service C {}
  A -> B "one" #first
  A -> C "two" #second
  ${last}
}`;
  const PLAIN = `A -> B "plain"`;

  it.each([
    ["right", "left"],
    ["down", "right"],
  ])("does not repeat it over a later hint, %s then %s", (first, second) => {
    const styleSource = `edge#first { direction: ${first}; } edge#second { direction: ${second}; }`;
    const spots = (source: string) => {
      const svg = svgOf(source, { styleSource });
      return ["A", "B", "C"].map((id) => ({
        x: spot(svg, `S.${id}`, "x"),
        y: spot(svg, `S.${id}`, "y"),
      }));
    };
    const [a, , c] = spots(model(PLAIN));
    expect(a.y).toBe(c.y);
    expect(a.x > c.x).toBe(second === "left");
    expect(spots(model(PLAIN))).toEqual(spots(model("")));
  });
});

describe("in a compare, where the state sets the color and the rule the width (#4493)", () => {
  const compare = async (rule: string, before: string, after: string) => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/own.krs.style", `${rule} { stroke-width: 4px; }`);
    await fs.writeFile("/p/before.krs", `@import "./own.krs.style"\n${before}`);
    await fs.writeFile("/p/after.krs", `@import "./own.krs.style"\n${after}`);
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/p/before.krs",
      afterEntryPath: "/p/after.krs",
      fs,
    });
    return (label: string): string[] =>
      [
        ...svg.matchAll(
          new RegExp(`data-edge-label="${label}"[^]*?stroke="#[^"]*" stroke-width="([^"]+)"`, "g"),
        ),
      ]
        .map(([, width]) => width)
        .sort();
  };

  it("a line keeps the style of its id beside a removed one", async () => {
    const widthOf = await compare(
      "edge#Order->Stock",
      oneSystem(line("kept"), line("gone")),
      oneSystem(line("kept"), ""),
    );
    expect(widthOf("kept")).toEqual(["4"]);
    expect(widthOf("gone")).toEqual(["1.5"]);
  });

  it.each([
    ["in one system", oneSystem(line("same"), line("same")), oneSystem(line("same"), "")],
    ["in two systems", twoSystems(line("same"), line("same")), twoSystems(line("same"), "")],
  ])("also where the removed one has the same label, %s", async (_, before, after) => {
    const widthOf = await compare("edge#Order->Stock", before, after);
    // Nothing tells the two apart, so the removed one is drawn like the one that stayed.
    expect(widthOf("same")).toEqual(["4", "4"]);
  });

  it.each([
    ["first", ["{ facets pii }", ""]],
    ["second", ["", "{ facets pii }"]],
  ])("a line removed from the %s of two systems keeps its own style", async (_, [a, b]) => {
    const both = twoSystems(line("sends", a), line("sends", b));
    const one = twoSystems(a ? "" : line("sends", a), b ? "" : line("sends", b));
    const widthOf = await compare("edge[facets=pii]", both, one);
    expect(widthOf("sends")).toEqual(["1.5", "4"]);
  });
});

it("a line of a service page keeps its rule when it ends on a collapsed team (#4493)", () => {
  const source = `
${FACET}
organization Org { team T { owns Stock } }
system Shop {
  service Order { domain Cart { Cart -> Stock "sends" { facets pii } } }
  service Store { domain Stock {} }
}`;
  const svg = svgOf(source, {
    styleSource: `edge[facets=pii] { color: ${RED}; }`,
    viewPath: ["Shop", "Order"],
    groupBy: "team",
    collapsedGroups: new Set(["T"]),
  });
  expect(colorOf(svg, "sends")).toBe(RED);
});
