import { describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { compileSystemDiff } from "./compile-diff.js";
import { buildAllViewsSvg, compile, renderEntityView, type CompileOptions } from "./compile.js";

/**
 * `edge#<id>` names one line, also one that ends in another system, inside another
 * service, or on a ghost card. Only the lines between two cards of a frame had an id,
 * so such a rule was ignored without a word (#4502).
 */

const RED = "#FF0000";

const compiled = (source: string, options: Partial<CompileOptions> = {}) => {
  const result = compile(source, { diagramType: "system", ...options });
  if (result.diagramType !== "system") throw new Error("not a system diagram");
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result;
};

/** The opening tag of the line with this label, and the colour of the line. */
const lineOf = (svg: string, label: string): { tag: string; color: string | undefined } => {
  const tag = svg.match(new RegExp(`<g data-edge-from=[^>]*data-edge-label="${label}"[^>]*>`))?.[0];
  if (tag === undefined) throw new Error(`no line ${label}`);
  const rest = svg.slice(svg.indexOf(tag));
  return { tag, color: rest.match(/stroke="(#[0-9A-Fa-f]{6})"/)?.[1] };
};

const red = (selector: string) => `${selector} { color: ${RED}; }`;

const SOURCE = `
system Shop {
  user Buyer {}
  service Order {
    domain Cart {
      Cart -> Shop.Stock.Item "takes" #takes
      Cart -> Bank.Pay "settles" #settles
    }
  }
  service Stock { domain Item {} }
  Buyer -> Order "buys" #buys
  Order -> Bank.Pay "pays" #pays
  Order -> Shop.Stock.Item "checks" #checks
}
system Bank {
  service Pay {}
  Pay -> Shop.Order "tells" #tells
}`;

describe("a rule for the id of a line reaches it (#4502)", () => {
  it.each([
    ["to another system", "pays", undefined],
    ["into another service", "checks", undefined],
    ["to another system, on the page of its service", "pays", ["Shop", "Order"]],
    ["from another system, on that page", "tells", ["Shop", "Order"]],
    ["from a user, on that page", "buys", ["Shop", "Order"]],
    ["of a domain to a domain of another service", "takes", ["Shop", "Order"]],
  ])("%s", (_, id, viewPath) => {
    const { svg } = compiled(SOURCE, { viewPath, styleSource: red(`edge#${id}`) });
    expect(lineOf(svg, id).color).toBe(RED);
    const others = ["pays", "checks", "tells", "buys", "takes"].filter((other) => other !== id);
    for (const other of others.filter((label) => svg.includes(`data-edge-label="${label}"`))) {
      expect(lineOf(svg, other).color).not.toBe(RED);
    }
  });

  it("by the ends as the model writes them, where the line has no id of its own", () => {
    const source = SOURCE.replace("#pays", "").replace("#checks", "");
    const styleSource = red("edge#Order->Bank.Pay") + red("edge#Order->Shop.Stock.Item");
    const { svg } = compiled(source, { styleSource });
    expect(lineOf(svg, "pays").color).toBe(RED);
    expect(lineOf(svg, "checks").color).toBe(RED);
  });

  it.each([
    ["its written id", "#main", "edge#main"],
    ["the id made from its ends", "", "edge#Order->X.Stock"],
  ])("written inside its service, by %s (#4513)", (_, id, rule) => {
    const source = `
system Shop { service Order { -> X.Stock "q" ${id} } }
system X { service Stock {} }`;
    for (const viewPath of [undefined, ["Shop", "Order"]]) {
      const { svg } = compiled(source, { viewPath, styleSource: red(rule) });
      expect(lineOf(svg, "q").color).toBe(RED);
    }
  });

  it.each([
    ["the page of its source", "Order", ""],
    ["that page, where a card has the id of its target", "Order", "domain Item {}"],
    ["the page of its target", "Stock", ""],
  ])("by the ids of the two domains on %s, for a line between them", (_, service, sibling) => {
    const source = `
system Shop {
  service Order {
    domain Cart { Cart -> Shop.Stock.Item "takes" }
    ${sibling}
  }
  service Stock { domain Item {} }
}`;
    const page = { viewPath: ["Shop", service] };
    for (const rule of ["edge#Cart->Item", "edge[from=Cart][to=Item]"]) {
      const { svg } = compiled(source, { ...page, styleSource: red(rule) });
      expect(lineOf(svg, "takes").color).toBe(RED);
    }
  });

  it("of the target's page keeps matching where a card has the id of the source", () => {
    const source = `
system Shop {
  service Order { domain Cart { Cart -> Shop.Stock.Item "takes" } }
  service Stock {
    domain Item {}
    domain Cart {}
  }
}`;
    const { svg } = compiled(source, {
      viewPath: ["Shop", "Stock"],
      styleSource: red("edge[from=Cart][to=Item]"),
    });
    expect(lineOf(svg, "takes").color).toBe(RED);
  });

  it.each([
    ["D1", "D2.B"],
    ["D1", "S.W.D2.B"],
    ["D2", "D2.B"],
    ["D2", "S.W.D2.B"],
  ])("by the ids of the entities on the page of %s, written %s", (domain, target) => {
    const source = `
system S {
  service V { domain D1 { entity A { A -> ${target} "holds" } } }
  service W { domain D2 { entity B {} } }
}`;
    const path = ["S", domain === "D1" ? "V" : "W", domain];
    const { svg } = renderEntityView(source, path, red("edge#A->D2.B"));
    expect(lineOf(svg, "holds").color).toBe(RED);
  });

  it("in the bundle of all views", () => {
    const { svg } = buildAllViewsSvg(SOURCE, red("edge#pays"));
    expect(lineOf(svg, "pays").color).toBe(RED);
    expect(lineOf(svg, "tells").color).not.toBe(RED);
  });

  it("in a compare", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/a.krs.style", "edge#pays { stroke-width: 4px; }");
    for (const side of ["before", "after"]) {
      await fs.writeFile(`/p/${side}.krs`, `@import "./a.krs.style"\n${SOURCE}`);
    }
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/p/before.krs",
      afterEntryPath: "/p/after.krs",
      fs,
    });
    const rest = svg.slice(svg.indexOf(lineOf(svg, "pays").tag));
    expect(rest.match(/stroke="#[^"]*" stroke-width="([^"]+)"/)?.[1]).toBe("4");
  });
});

describe("two lines of the same ends without an id (#4502)", () => {
  const source = SOURCE.replace("#pays", "").replace(
    'Order -> Shop.Stock.Item "checks" #checks',
    'Order -> Bank.Pay "refunds"',
  );

  it("warns, and the rule reaches neither, as between two cards of one system", () => {
    const { svg, diagnostics } = compiled(source, { styleSource: red("edge#Order->Bank.Pay") });
    expect(diagnostics.map((d) => d.code)).toEqual(["ambiguous-edge-base", "ambiguous-edge-base"]);
    expect(lineOf(svg, "pays").color).not.toBe(RED);
    expect(lineOf(svg, "refunds").color).not.toBe(RED);
  });

  it("does so for lines written inside their service (#4513)", () => {
    const inside = `
system Shop { service Order { -> X.Stock "q"
  -> X.Stock "r" } }
system X { service Stock {} }`;
    const { svg, diagnostics } = compiled(inside, { styleSource: red("edge#Order->X.Stock") });
    expect(diagnostics.map((d) => d.code)).toEqual(["ambiguous-edge-base", "ambiguous-edge-base"]);
    expect(diagnostics.map((d) => d.loc?.start.line)).toEqual([2, 3]);
    for (const label of ["q", "r"]) expect(lineOf(svg, label).color).not.toBe(RED);
  });
});

describe("a line of this service, beside a line another service writes the same way (#4502)", () => {
  const source = `
system Shop {
  service Order {
    domain Cart { Cart -> Item "in" }
    domain Item {}
  }
  service Stock {
    domain Cart { Cart -> Item "out" }
  }
}`;
  const page = (styleSource: string) =>
    compiled(source, { viewPath: ["Shop", "Order"], styleSource });

  it("keeps its id, and only the other one is warned about", () => {
    const { svg, diagnostics } = page(red("edge#Cart->Item"));
    expect(lineOf(svg, "in").color).toBe(RED);
    expect(lineOf(svg, "in").tag).toContain('data-edge-canonical-id="Cart-&gt;Item"');
    expect(lineOf(svg, "out").color).not.toBe(RED);
    expect(diagnostics.map((d) => d.code)).toEqual(["ambiguous-edge-base"]);
    expect(diagnostics[0].loc?.start.line).toBe(8);
  });

  it("does so on its page of the bundle too", () => {
    const { svg, diagnostics } = buildAllViewsSvg(source, red("edge#Cart->Item"));
    expect(lineOf(svg, "in").color).toBe(RED);
    expect(lineOf(svg, "out").color).not.toBe(RED);
    expect(diagnostics.filter((d) => d.code === "ambiguous-edge-base")).toHaveLength(1);
  });
});

describe("the direction menu, which opens on a line that has its id in the SVG (#4502)", () => {
  const ID = "data-edge-canonical-id";
  const ONE = `
system Shop {
  service Order {}
  service Stock { domain Item {} }
  Order -> Shop.Stock.Item "checks"
}`;
  const topOf = (svg: string, path: string): number =>
    Number(svg.slice(svg.indexOf(`data-node-path="${path}"`)).match(/ y="([\d.]+)"/)?.[1]);

  it("opens on a line into another service, where the rule it writes moves the cards", () => {
    const { svg } = compiled(ONE);
    expect(lineOf(svg, "checks").tag).toContain(`${ID}="Order-&gt;Shop.Stock.Item"`);
    const up = compiled(ONE, { styleSource: "edge#Order->Shop.Stock.Item { direction: up; }" });
    expect(topOf(up.svg, "Shop.Order")).toBeGreaterThan(topOf(up.svg, "Shop.Stock"));
  });

  it("does not open where a direction moves nothing: between two frames, or on a ghost", () => {
    expect(lineOf(compiled(SOURCE).svg, "pays").tag).not.toContain(ID);
    const page = compiled(SOURCE, { viewPath: ["Shop", "Order"] }).svg;
    for (const label of ["pays", "tells", "buys", "takes"]) {
      expect(lineOf(page, label).tag).not.toContain(ID);
    }
  });
});
