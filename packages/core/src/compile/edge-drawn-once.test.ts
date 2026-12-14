import { describe, expect, it } from "vitest";
import { buildAllLayersSvg, buildAllViewsSvg, compile, renderEntityView } from "./compile.js";
import { compileSystemDiff } from "./compile-diff.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";
import { analyze } from "../resolver/warnings.js";

const edgesIn = (svg: string) =>
  [...svg.matchAll(/data-edge-from="([^"]+)" data-edge-to="([^"]+)"/g)].map(
    (m) => `${m[1]}>${m[2]}`,
  );

/** The edges one view draws, as `from>to`. */
const drawn = (source: string, viewPath: string[] = []) =>
  edgesIn(compile(source, { diagramType: "system", viewPath }).svg);

/** The edges in each file that holds all pages. */
const bundled = (source: string) =>
  [buildAllViewsSvg, buildAllLayersSvg].map((build) => edgesIn(build(source).svg));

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
    ["the first", "system S { service A {} service B {} A -> B }\nsystem S { service C {} }"],
    ["the second", "system S { service C {} }\nsystem S { service A {} service B {} A -> B }"],
  ])("is drawn between siblings in %s of two `system` blocks with one id", (_, source) => {
    expect(drawn(source)).toEqual(["A>B"]);
    expect(drawn(source.replace("-> B", "-> S.B"))).toEqual(["A>B"]);
  });

  it("is drawn on the page of a service in the second of two blocks with one id", () => {
    const source = `system S { service X {} }
      system S { service A { domain C { C -> D } domain D {} } }`;
    expect(drawn(source, ["S", "A"])).toEqual(["C>D"]);
    for (const edges of bundled(source)) expect(edges).toEqual(["C>D"]);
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
    ["a service", "service A { domain D {} } A -> S.A.D"],
    ["a service, from its own block", "service A { domain D {} A -> S.A.D }"],
    ["a domain with entities alone", "domain A { entity D {} } A -> S.A.D"],
  ])("is drawn on the page of %s that it leads into", (_, body) => {
    expect(drawn(`system S { ${body} }`, ["S", "A"])).toEqual(["A>S.A.D"]);
    expect(drawn(`system S { ${body} }`)).toEqual([]);
    // Several frames keep it on the root too: a file of all pages may have no page for the card.
    const several = `system S { ${body} }\nsystem R { service Z {} }`;
    expect(drawn(several, ["S", "A"])).toEqual(["A>S.A.D"]);
    for (const edges of bundled(several)) expect(edges).toContain("A>S.A.D");
  });

  it("is in the files of all pages in each system that has the card", () => {
    const source = `system Shop { service Api { domain Orders {} Api -> Shop.Api.Orders } }
      system Erp { service Api { domain Ledger {} Api -> Erp.Api.Ledger } }`;
    for (const edges of bundled(source)) {
      expect(edges).toEqual(expect.arrayContaining(["Api>Shop.Api.Orders", "Api>Erp.Api.Ledger"]));
    }
  });

  it("is not also drawn to a domain with the id of a top-level service", () => {
    const source = `service Orders { domain Orders {} domain Billing {} Orders -> Billing }
      service Billing {}`;
    expect(drawn(source)).toEqual(["Orders>Billing"]);
    expect(drawn(source, ["Orders"])).toEqual([]);
  });
});

it("an edge from a domain of the system to its own entity is drawn on the domain's page", () => {
  const source = "system S { domain C { entity C {} C -> S.C.C } }";
  expect(drawn(source, ["S", "C"])).toEqual(["C>S.C.C"]);
});

describe("two edges between the same two nodes", () => {
  const labels = (source: string, viewPath: string[]) => {
    const { svg } = compile(source, { diagramType: "system", viewPath });
    return ["asks", "pays"].filter((label) => svg.includes(`>${label}<`));
  };

  it.each([
    ["of a system", "service A {} service B {} A -> B ASKS A -> B PAYS", []],
    ["of a service", "service A { A -> B ASKS A -> B PAYS } service B {}", []],
    ["of a service and its system", "service A { A -> B ASKS } service B {} A -> B PAYS", []],
    [
      "of a domain",
      "service X { domain A { A -> B ASKS A -> B PAYS } domain B {} }",
      ["Shop", "X"],
    ],
  ])("are both drawn when they say different things, in the block %s", (_, body, viewPath) => {
    const source = `system Shop { ${body} }`
      .replace("ASKS", '"asks"\n')
      .replace("PAYS", '"pays"\n');
    expect(drawn(source, viewPath)).toEqual(["A>B", "A>B"]);
    expect(labels(source, viewPath)).toEqual(["asks", "pays"]);
  });

  it("are one arrow when a service repeats what its system says", () => {
    const source = `system Shop { service A { A -> B "asks" } service B {}
      A -> B "asks" }`;
    expect(drawn(source)).toEqual(["A>B"]);
  });
});

describe("compare mode with two `system` blocks of one id", () => {
  const a = "system S { service A {} service B {} A -> B }";
  const c = "system S { service C {} service D {} C -> D }";

  it.each([
    ["a block that went", `${a}\n${c}`, a, ["A>B unchanged", "C>D removed"]],
    ["a block that came", a, `${a}\n${c}`, ["A>B unchanged", "C>D added"]],
    ["no change", `${a}\n${c}`, `${a}\n${c}`, ["A>B unchanged", "C>D unchanged"]],
  ])("pairs each block with its counterpart: %s", async (_, before, after, expected) => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before/index.krs", before);
    await fs.writeFile("/after/index.krs", after);
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/before/index.krs",
      afterEntryPath: "/after/index.krs",
      fs,
    });
    const states = [...svg.matchAll(/<g [^>]*data-edge-from="(\w+)" data-edge-to="(\w+)"[^>]*>/g)];
    expect(
      states.map((m) => `${m[1]}>${m[2]} ${/data-diff-state="(\w+)"/.exec(m[0])?.[1]}`),
    ).toEqual(expected);
  });
});

describe("a file of all views", () => {
  /**
   * Each edge as `from>to`, the colour of its line and that of its arrow head. An
   * id counts for the whole document, and a browser takes its first definition.
   */
  const colours = (svg: string) => {
    const heads = new Map<string, string>();
    for (const [, id, fill] of svg.matchAll(/<marker id="([^"]+)"[^]*?fill="([^"]+)"/g)) {
      if (!heads.has(id)) heads.set(id, fill);
    }
    return svg
      .split(/(?=<g [^>]*data-edge-from=)/)
      .slice(1)
      .map((group) => {
        const ends = /data-edge-from="([^"]+)" data-edge-to="([^"]+)"/.exec(group)?.slice(1, 3);
        const [, line, head] = / stroke="(#[^"]+)"[^>]* marker-end="url\(#([^)]+)\)"/.exec(group)!;
        return `${ends?.join(">")} ${line} ${heads.get(head)}`;
      });
  };

  const shop = `facet inner {}
  system Shop {
    service Api { domain X { X -> Y { facets inner } } domain Y {} }
    service X {} service Y {}
    X -> Y
  }`;
  const shopPages = [[], ["Shop", "Api"]];
  // Only the page of the database draws a relation of the store, in a colour of its own.
  const store = `system Shop {
    service Ordering {
      domain Orders { Orders -> Billing }
      domain Book {
        entity Order { table Db.orders }
        entity Line { table Db.lines  Line -> Order }
      }
    }
    service Payments { domain Billing {} }
    database Db { table orders {} table lines {} }
  }`;

  it.each([
    [
      "two edges between the same ids on two pages (#3655)",
      shop,
      "edge { color: #111111; } edge[facets=inner] { color: #ff0000; }",
      shopPages,
      ["X>Y #111111 #111111", "X>Y #ff0000 #ff0000"],
    ],
    [
      "a rule for one edge by its ends (#4097)",
      shop.replace("X -> Y\n  }", "X -> Y\n X -> Api\n  }"),
      "edge { color: #111111; } edge#X->Api { color: #ff0000; }",
      shopPages,
      ["X>Y #111111 #111111", "X>Api #ff0000 #ff0000", "X>Y #111111 #111111"],
    ],
    [
      "a rule for one edge by the id of its author (#4097)",
      shop.replace("X -> Y\n  }", "X -> Y #asks\n  }"),
      "edge { color: #111111; } edge#asks { color: #ff0000; }",
      shopPages,
      ["X>Y #ff0000 #ff0000", "X>Y #111111 #111111"],
    ],
    [
      "a page with a colour that the root does not draw",
      store,
      "",
      [[], ["Shop", "Ordering"], ["Shop", "Payments"], ["Shop", "Db"]],
      [
        "Ordering>Payments #F59E0B #F59E0B",
        "Orders>Billing #94A3B8 #94A3B8",
        "Orders>Billing #94A3B8 #94A3B8",
        "lines>orders #38BDF8 #38BDF8",
      ],
    ],
  ])("gives each page the colours it has alone: %s", (_, source, style, pages, expected) => {
    const alone = pages.flatMap((viewPath) =>
      colours(compile(source, { diagramType: "system", styleSource: style, viewPath }).svg),
    );
    expect(alone).toEqual(expected);
    for (const build of [buildAllViewsSvg, buildAllLayersSvg]) {
      const file = colours(build(source, style).svg);
      expect(file.filter((edge) => alone.includes(edge))).toEqual(alone);
      const offColour = file.filter((edge) => !/ (#\w+) \1$/.test(edge));
      expect(offColour).toEqual([]);
    }
  });

  it("reports edges that share an id once each, also from the entity view (#4097)", () => {
    const codes = (result: { diagnostics: { code: string }[] }) =>
      result.diagnostics.map((d) => d.code);
    const twice = "ambiguous-edge-base";
    // Both edges are on the root, on the page of the system and on those of the services.
    const source = `system S { service A { domain D {} } service B { domain E {} }
      A -> B "a"
      A -> B "b" }`;
    for (const build of [buildAllViewsSvg, buildAllLayersSvg]) {
      expect(codes(build(source))).toEqual([twice, twice]);
    }
    expect(codes(compile(source, { diagramType: "system" }))).toEqual([twice, twice]);

    const entities = `system S { service A { domain D { entity Order {} entity Line {
      Line -> Order "a"
      Line -> Order "b" } } } }`;
    expect(codes(renderEntityView(entities, ["S", "A", "D"]))).toEqual([twice, twice]);
    expect(codes(buildAllViewsSvg(entities))).toEqual([twice, twice]);
  });
});
