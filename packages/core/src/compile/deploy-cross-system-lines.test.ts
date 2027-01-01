import { describe, expect, it } from "vitest";
import { buildDrawio } from "../exporter/drawio/build-drawio-project.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";
import { compileDeployDiff } from "./compile-diff.js";
import { buildAllViewsSvg, compile } from "./compile.js";

/**
 * The deploy view looked up both ends of an edge in the system that holds it, so an edge
 * to a service of another system had no line there, with no diagnostic (#4512).
 */

const RED = "#FF0000";

/** `<from> -> <to> <label or "-">[ red]` of each line, in drawing order. */
const linesOf = (svg: string): string[] =>
  svg
    .split("<g ")
    .filter((g) => g.includes("data-edge-from="))
    .map((g) => {
      const read = (name: string) => new RegExp(`data-edge-${name}="([^"]*)"`).exec(g)?.[1] ?? "-";
      const red = g.includes(`stroke="${RED}"`) ? " red" : "";
      return `${read("from")} -> ${read("to")} ${read("label")}${red}`;
    });

const compiled = (source: string, style?: string, diagramType: "deploy" | "system" = "deploy") => {
  const result = compile(source, { diagramType, ...(style ? { styleSource: style } : {}) });
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result.svg;
};

const deploy = (...refs: string[]) =>
  `\ndeploy P {\n${refs.map((ref, i) => `  oci u${i} { realizes ${ref} }`).join("\n")}\n}`;
const BASIC = `
system Shop { service Order { -> X.Stock "q" } }
system X { service Stock {} }`;

describe("an edge to a service of another system is a line of the deploy view (#4512)", () => {
  const model = BASIC + deploy("Shop.Order", "X.Stock");

  it("draws it as the system view does", () => {
    expect(linesOf(compiled(model))).toEqual(["Order -> Stock q"]);
    expect(linesOf(compiled(model, undefined, "system"))).toEqual(["Order -> X.Stock q"]);
  });

  it("draws it in the bundle of all views and on the Deploy page of draw.io", () => {
    expect(linesOf(buildAllViewsSvg(model).svg)).toContain("Order -> Stock q");
    const xml = buildDrawio(Parser.parse(model).value, { view: "deploy" });
    expect(xml.match(/<mxCell [^>]*edge="1"[^>]*>/g)).toHaveLength(1);
  });

  it("draws it once where the block of the service repeats it", () => {
    const twice = `
system Shop { service Order { -> X.Stock "q" } Order -> X.Stock "q" }
system X { service Stock {} }${deploy("Shop.Order", "X.Stock")}`;
    expect(linesOf(compiled(twice))).toEqual(["Order -> Stock q"]);
  });

  it("draws one to a database, and one from a service outside every system", () => {
    const other = `
system X { service Stock {} database Db {} }
service Top { -> X.Db "reads" }${deploy("Top", "X.Db")}`;
    expect(linesOf(compiled(other))).toEqual(["Top -> Db reads"]);
  });

  it("styles it by the ends the system view gives it", () => {
    expect(linesOf(compiled(model, `edge#Order->X.Stock { color: ${RED}; }`))).toEqual([
      "Order -> Stock q red",
    ]);
  });

  it("draws both of two edges that go round between two systems", () => {
    const round = `
system Shop { service Order { -> X.Stock "q" } }
system X { service Stock { -> Shop.Order "r" } }${deploy("Shop.Order", "X.Stock")}`;
    expect(linesOf(compiled(round)).sort()).toEqual(["Order -> Stock q", "Stock -> Order r"]);
  });
});

describe("the end of the line is the node the edge names (#4512)", () => {
  const twoStocks = `
system Shop { service Order { -> X.Stock "q" } service Stock {} }
system X { service Stock {} }`;

  it("ends on that one of two containers that share an id", () => {
    expect(linesOf(compiled(twoStocks + deploy("Shop.Order", "Shop.Stock", "X.Stock")))).toEqual([
      "Order -> X.Stock q",
    ]);
  });

  it("is not drawn to a container of the same id where the node has no unit", () => {
    expect(linesOf(compiled(twoStocks + deploy("Shop.Order", "Shop.Stock")))).toEqual([]);
  });

  it("ends on the container that stands for the nodes of both systems", () => {
    expect(linesOf(compiled(twoStocks + deploy("Shop.Order", "Stock")))).toEqual([
      "Order -> Stock q",
    ]);
  });

  it("is a loop where one container stands for both ends", () => {
    const model = `
system Shop { service Api { -> X.Api "q" } }
system X { service Api {} }${deploy("Api")}`;
    expect(linesOf(compiled(model))).toEqual(["Api -> Api q"]);
  });

  it("is not drawn for an edge that ends below a service", () => {
    const model = `
system Shop { service Order { -> X.Stock.Count "q" } }
system X { service Stock { domain Count {} } }${deploy("Shop.Order", "X.Stock")}`;
    expect(linesOf(compiled(model))).toEqual([]);
  });
});

describe("an edge that no other view draws, or that only reads like another (#4512)", () => {
  it.each(["Stock -> X.Pay", "Stock -> Order"])(
    "draws no line for `%s`, whose source is in another system",
    (edge) => {
      const model = `
system Shop { service Order {} ${edge} "q" }
system X { service Stock {} service Pay {} }${deploy("Shop.Order", "X.Stock", "X.Pay")}`;
      expect(linesOf(compiled(model))).toEqual([]);
      expect(linesOf(compiled(model, undefined, "system"))).toEqual([]);
    },
  );

  it("keeps the line from a domain outside every system, and takes no other node for it", () => {
    const model = (refs: string[]) => `
domain D {}
system Shop { service Order {} D -> Order "q" }
system X { service D {} }${deploy("Shop.Order", ...refs)}`;
    expect(linesOf(compiled(model(["D"])))).toEqual(["D -> Order q"]);
    expect(linesOf(compiled(model(["X.D"])))).toEqual([]);
  });

  it.each(["X.Alice", "Bob"])("draws no line to the user `%s` for services of its id", (target) => {
    const model = `
system A { service Alice {} service Bob {} }
system B { service Alice {} service Bob {} }
system X { user Alice {} }
system Shop { user Bob {} service Order { -> ${target} "q" } }${deploy("Alice", "Bob", "Shop.Order")}`;
    expect(linesOf(compiled(model))).toEqual([]);
  });

  it("draws the edge to an id that holds a dot beside the one to the path", () => {
    const model = `
system Shop {
  service Order { -> "X.Stock" "q"
    -> X.Stock "q" }
  service "X.Stock" {}
}
system X { service Stock {} }${deploy("Shop.Order", `Shop."X.Stock"`, "X.Stock")}`;
    expect(linesOf(compiled(model))).toHaveLength(2);
  });

  it("does not end on a node whose id spells the path below a service", () => {
    const model = `
system Shop { service Order { -> X.Stock.Count "q" } }
system X { service Stock { domain Count {} } }
system Y { service "X.Stock.Count" {} }${deploy("Shop.Order", `Y."X.Stock.Count"`)}`;
    expect(linesOf(compiled(model))).toEqual([]);
  });
});

it("compares a line between two systems as a line of its own (#4512)", async () => {
  const fs = new InMemoryFileSystemProvider();
  const units = deploy("Shop.Order", "X.Stock");
  await fs.writeFile("/b/index.krs", BASIC + units);
  await fs.writeFile("/a/index.krs", BASIC.replace(`"q" }`, `"q" --> X.Stock "n" }`) + units);
  const paths = { beforeEntryPath: "/b/index.krs", afterEntryPath: "/a/index.krs", fs };
  const { svg } = await compileDeployDiff(paths);
  const states = svg
    .split("<g ")
    .filter((g) => g.includes("data-edge-from="))
    .map((g) =>
      ["edge-label", "diff-state"].map((a) => new RegExp(`data-${a}="([^"]*)"`).exec(g)?.[1]),
    );
  expect(states).toEqual([
    ["q", "unchanged"],
    ["n", "added"],
  ]);
});

it("gives a line to another system the id it has in the system view (#4502)", () => {
  const model = `
system Shop {
  service Order {}
  service Stock {}
  Order -> Stock "in"
  Order -> Bank.Stock "out"
}
system Bank { service Stock {} }
deploy P {
  oci o { realizes Order }
  oci s { realizes Shop.Stock }
  oci b { realizes Bank.Stock }
}`;
  const red = (rule: string, diagramType: "deploy" | "system") =>
    compile(model, { diagramType, styleSource: `${rule} { color: #FF0000; }` })
      .svg.split("<g ")
      .filter((g) => g.includes("data-edge-from=") && g.includes("#FF0000"))
      .map((g) => /data-edge-label="([^"]*)"/.exec(g)?.[1]);
  for (const diagramType of ["system", "deploy"] as const) {
    expect(red("edge#Order->Stock", diagramType)).toEqual(["in"]);
    expect(red("edge#Order->Bank.Stock", diagramType)).toEqual(["out"]);
  }
});
