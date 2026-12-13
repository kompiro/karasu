import { describe, it, expect } from "vitest";
import { compile, renderEntityView } from "./compile.js";
import { buildDrawio } from "../exporter/drawio/build-drawio-project.js";
import { Parser } from "../parser/parser.js";
import { analyze } from "../resolver/warnings.js";

/**
 * A quoted id may hold a dot (`service "a.b"`), so a path joined to one string
 * no longer says where its segments end. The parser keeps them, and every reader
 * of an edge target has to read those: a view that splits the string drops the
 * edge, and a diagnostic that does reports a target that exists (#3655).
 */
const view = (source: string, viewPath?: string[]) => {
  const result = compile(source, { diagramType: "system", ...(viewPath ? { viewPath } : {}) });
  if (result.diagramType !== "system") throw new Error("not a system diagram");
  return result.svg;
};

/** Where the edge with this label ends, or `undefined` when none is drawn. */
const endOf = (svg: string, label: string) => {
  const group = svg.split(/(?=<g [^>]*data-edge-from=)/).find((g) => g.includes(`>${label}<`));
  return group && /data-edge-to="([^"]*)"/.exec(group)?.[1];
};

const warningsOf = (source: string) => analyze(Parser.parse(source).value, []);
/** What says that an edge is not drawn, or names nothing. */
const reportedOf = (source: string) =>
  warningsOf(source)
    .map((w): string => w.kind)
    .filter((kind) => /edge|cross-system-ref-unresolved/.test(kind));

describe("a path with a quoted segment that holds a dot", () => {
  it("reaches a block of another system", () => {
    const source = `
system Shop { service "a.b" { domain Core {} } }
system Erp { service Led {} Led -> Shop."a.b" "asks" }`;
    expect(endOf(view(source), "asks")).toBeDefined();
    expect(reportedOf(source)).toEqual([]);
  });

  it("reaches a block of the same system", () => {
    const source = `
system Shop { service "a.b" { domain Core {} } service Web {}
  Web -> Shop."a.b" "asks"
  Web -> Shop."a.b".Core "reads" }`;
    expect(endOf(view(source), "asks")).toBe("a.b");
    expect(endOf(view(source), "reads")).toBe("a.b");
    expect(reportedOf(source)).toEqual([]);
  });

  it("reaches a domain of another service", () => {
    const source = `
system Shop {
  service "a.b" { domain Core {} }
  service Web { domain Page { Page -> Shop."a.b".Core "reads" } }
}`;
    expect(endOf(view(source, ["Shop", "Web"]), "reads")).toBe("Core");
    expect(endOf(view(source, ["Shop", "a.b"]), "reads")).toBe("Core");
    expect(reportedOf(source)).toEqual([]);
  });

  it("reaches an entity of another domain", () => {
    const source = `
system Shop { service Web {
  domain "a.b" { entity Item {} }
  domain Page { entity Line { Line -> "a.b".Item "holds" } }
} }`;
    expect(renderEntityView(source, ["Shop", "Web", "Page"]).svg).toContain("holds");
    expect(reportedOf(source)).toEqual([]);
  });
});

describe("a quoted id that reads like a path", () => {
  it("names the peer that holds it, not the one the path would reach", () => {
    const source = `
system S { service A {} service B {} service "S.B" {}
  A -> "S.B" "quoted"
  A -> S.B "path" }`;
    expect(endOf(view(source), "quoted")).toBe("S.B");
    expect(endOf(view(source), "path")).toBe("B");
  });

  it("does not take over the ghost of another service's domain", () => {
    const source = `
system S {
  service A { domain X { X -> S.B.X "reads" } domain "B.X" {} }
  service B { domain X {} }
}`;
    expect(endOf(view(source, ["S", "A"]), "reads")).toBe("B.B.X");
  });
});

it("a hint spells a dotted segment the way the parser reads it back", () => {
  const source = `
system Shop { service "a.b" { domain Core {} } }
system Erp { service Led {} Led -> Core "asks" }`;
  const hint = JSON.stringify(warningsOf(source));
  expect(hint).toContain(JSON.stringify('Shop."a.b".Core').slice(1, -1));
  expect(reportedOf(source.replace("-> Core", '-> Shop."a.b".Core'))).toEqual([]);
});

it("draw.io gives two paths that look alike once joined a cell each", () => {
  const { value } = Parser.parse(`
system Shop {
  service Api {}
  service A { domain B_C {} }
  service A_B { domain C {} }
  Api -> Shop.A.B_C
  Api -> Shop.A_B.C
}`);
  const ids = [...buildDrawio(value, { view: "system" }).matchAll(/ id="([^"]*edge[^"]*)"/g)];
  expect(ids).toHaveLength(2);
  expect(new Set(ids.map((m) => m[1])).size).toBe(2);
});
