import { describe, expect, it } from "vitest";
import { buildAllLayersSvg, buildAllViewsSvg, compile } from "./compile.js";
import { Parser } from "../parser/parser.js";
import { analyze } from "../resolver/warnings.js";

/** The edges one view draws, as `from>to`. */
function drawn(source: string, viewPath: string[] = []): string[] {
  const { svg } = compile(source, { diagramType: "system", viewPath });
  return [...svg.matchAll(/data-edge-from="([^"]+)" data-edge-to="([^"]+)"/g)].map(
    (m) => `${m[1]}>${m[2]}`,
  );
}

/** The ends that `edge-endpoint-not-at-scope` reports. */
const reportedEnds = (source: string) =>
  analyze(Parser.parse(source).value, []).flatMap((w) =>
    w.kind === "edge-endpoint-not-at-scope" ? [w.params.endpointId] : [],
  );

/**
 * An edge between two nodes that exist is drawn where its ends are cards, once
 * (#3655, TPL-2075), also where another node shares an id with one of them.
 */
describe("an edge whose ends share an id with another node", () => {
  it.each([
    ["a service of the system", "system Shop { service orders {}", "orders"],
    ["the database itself", "system Shop {", "Db"],
  ])("is drawn between two tables when the target has the id of %s", (_, opening, id) => {
    const source = `${opening}
      database Db { table ${id} {} table items {} items -> ${id} }
    }`;
    expect(drawn(source, ["Shop", "Db"])).toEqual([`items>${id}`]);
    expect(drawn(source)).toEqual([]);
    expect(reportedEnds(source)).not.toContain(id);
  });

  it("is drawn between the frames of two `system` blocks with one id", () => {
    const source = `system S { service A {} A -> S.B }
      system S { service B {} }`;
    expect(drawn(source)).toEqual(["A>S.B"]);
  });

  it.each([
    ["one system", ""],
    ["several systems", "system Erp { service Led {} }"],
  ])("stays inside the service whose id its source shares, in %s", (_, others) => {
    const source = `system Shop {
      service Billing { domain Billing {} domain Invoicing {} Billing -> Invoicing }
    }
    ${others}`;
    expect(drawn(source, ["Shop", "Billing"])).toEqual(["Billing>Invoicing"]);
    expect(drawn(source)).toEqual([]);
    expect(drawn(source, ["Shop"])).toEqual([]);
  });

  it.each([
    ["one system", ""],
    ["several systems", "system Erp { service Led {} }"],
  ])("is no loop on a card it leads into, in %s", (_, others) => {
    const source = `system S { service A { domain D {} } A -> S.A.D }\n${others}`;
    expect(drawn(source)).toEqual([]);
    expect(drawn(source, ["S", "A"])).toHaveLength(1);
  });
});

it("an edge from a domain of the system to its own entity is drawn on the domain's page", () => {
  const source = "system S { domain C { entity C {} C -> S.C.C } }";
  expect(drawn(source, ["S", "C"])).toEqual(["C>S.C.C"]);
});

describe("a file of all views", () => {
  // `X -> Y` is one edge between two services, and another between two domains of Api.
  const source = `facet inner {}
  system Shop {
    service Api { domain X { X -> Y { facets inner } } domain Y {} }
    service X {} service Y {}
    X -> Y
  }`;
  const style = "edge { color: #111111; } edge[facets=inner] { color: #ff0000; }";

  const colours = (svg: string) =>
    svg
      .split(/(?=<g [^>]*data-edge-from=)/)
      .slice(1)
      .map((group) => {
        const ends = /data-edge-from="([^"]+)" data-edge-to="([^"]+)"/.exec(group)?.slice(1, 3);
        return `${ends?.join(">")} ${/ stroke="(#[0-9a-f]+)"/.exec(group)?.[1]}`;
      });

  it.each([
    ["buildAllViewsSvg", buildAllViewsSvg],
    ["buildAllLayersSvg", buildAllLayersSvg],
  ])("gives each page the colours it has alone (%s)", (_, build) => {
    const alone = [[], ["Shop", "Api"]].flatMap((viewPath) =>
      colours(compile(source, { diagramType: "system", styleSource: style, viewPath }).svg),
    );
    expect(alone).toEqual(["X>Y #111111", "X>Y #ff0000"]);
    expect(colours(build(source, style).svg)).toEqual(alone);
  });
});
