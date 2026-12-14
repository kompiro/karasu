import { describe, it, expect } from "vitest";
import { buildAllLayersSvg, buildAllViewsSvg, compile, renderEntityView } from "./compile.js";
import { compileSystemDiff } from "./compile-diff.js";
import { buildDrawio } from "../exporter/drawio/build-drawio-project.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";
import { buildFacetOverview } from "../renderer/facet-overview.js";
import { analyze } from "../resolver/warnings.js";

/**
 * `A -> B` and `A -> Shop.B` are one edge (#3655, TPL-2577): the canvas, the
 * style, the export and the warnings come out the same whichever is written.
 * Each rule below reaches the edge through another field, so an edge that lost
 * its style on the way to a canvas would lose its colour here.
 */
const STYLE = `
edge { color: #111111; }
edge[async] { color: #ff0000; }
edge[facets=pii] { color: #00aa00; }
edge[to=Web] { color: #0000aa; }
edge#Orders->Catalog { color: #aa00aa; }
edge#named { color: #123456; }
`;

interface Ends {
  web: string;
  catalog: string;
  line: string;
  table: string;
}
const BARE: Ends = { web: "Web", catalog: "Catalog", line: "Line", table: "Items" };
const WHOLE: Ends = {
  web: "Shop.Web",
  catalog: "Shop.Web.Catalog",
  line: "Shop.Api.Orders.Line",
  table: "Shop.Db.Items",
};

const model = (end: Ends, others: string) => `
facet pii {}
system Shop {
  client App [web] { handles Catalog }
  service Api {
    domain Orders {
      Orders -> ${end.catalog} "calls"
      entity Order { -> ${end.line} "holds" }
      entity Line {}
    }
  }
  service Web { domain Catalog {} }
  database Db { table Rows { Rows -> ${end.table} "refers" } table Items {} }
  App -> ${end.web} "opens"
  Api -> ${end.web} "asks" { facets pii }
  Api --> ${end.web} "tells"
  Api -> ${end.web} "named" #named
}
deploy prod {
  oci api { runtime "node" realizes Api }
  oci web { runtime "node" realizes Web }
}
${others}`;

/**
 * The picture with each arrow head named by its colour, read from the first
 * definition of its id as a browser does. The definitions go: a head is defined
 * for every style an edge could take, so their list depends on the spelling.
 */
function picture(svg: string): string {
  const colours = new Map<string, string>();
  const body = svg.replace(
    /<marker id="([^"]+)"[^]*?fill="([^"]+)"[^]*?<\/marker>\n?/g,
    (_, id, fill) => {
      if (!colours.has(id)) colours.set(id, fill);
      return "";
    },
  );
  return body.replace(/url\(#([^)]+)\)/g, (_, id) => `url(${colours.get(id) ?? id})`);
}

const CANVASES: [string, object, number][] = [
  ["the root", {}, 4],
  ["a system's page", { viewPath: ["Shop"] }, 4],
  ["the service it starts in", { viewPath: ["Shop", "Api"] }, 1],
  ["the service it ends in", { viewPath: ["Shop", "Web"] }, 1],
  ["a database", { viewPath: ["Shop", "Db"] }, 1],
  ["a collapsed category", { collapsedCategories: new Set(["client"]) }, 1],
  ["a chosen facet", { selectedFacets: ["pii"] }, 4],
  ["the deploy view", { diagramType: "deploy" }, 1],
];

it.each([[["Api"]], [["Api", "Web"]]])("is the same with %j expanded in place", (ids) => {
  // Without the edges between the services, which stand for the domain's.
  const draw = (end: Ends) =>
    picture(
      compile(model(end, "").replace(/^ {2}Api -.*$/gm, ""), {
        diagramType: "system",
        styleSource: STYLE,
        expandedContainers: new Set(ids),
      }).svg,
    );
  expect(draw(BARE)).toContain(">calls<");
  expect(draw(WHOLE)).toBe(draw(BARE));
});

describe.each([
  ["one system", ""],
  ["several systems", "system Erp { service Led {} }"],
])("an edge is the same as a bare id and as a whole path, in %s", (_, others) => {
  it.each(CANVASES)("on %s", (_canvas, options, atLeast) => {
    const draw = (end: Ends) => {
      const result = compile(model(end, others), {
        diagramType: "system",
        styleSource: STYLE,
        ...options,
      } as Parameters<typeof compile>[1]);
      expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      return picture(result.svg);
    };
    const bare = draw(BARE);
    expect(bare.match(/data-edge-from=/g)?.length ?? 0).toBeGreaterThanOrEqual(atLeast);
    expect(draw(WHOLE)).toBe(bare);
  });

  it("in the entity view and in the files of all views and all layers", () => {
    const entities = (source: string, style: string) =>
      renderEntityView(source, ["Shop", "Api", "Orders"], style);
    for (const [build, label] of [
      [entities, "holds"],
      [buildAllViewsSvg, "calls"],
      [buildAllLayersSvg, "calls"],
    ] as const) {
      const draw = (end: Ends) => picture(build(model(end, others), STYLE).svg);
      expect(draw(BARE)).toContain(`>${label}<`);
      expect(draw(WHOLE)).toBe(draw(BARE));
    }
  });

  it("in the warnings, also of a cycle and of `handles`", () => {
    const warningsOf = (end: Ends) =>
      analyze(Parser.parse(`${model(end, others)}`).value, []).map((w) => w.kind);
    expect(warningsOf(WHOLE)).toEqual(warningsOf(BARE));

    const cyclesOf = (body: string) =>
      analyze(Parser.parse(`system Shop { ${body} }\n${others}`).value, []).filter(
        (w) => w.kind === "cyclic-dependency",
      ).length;
    for (const [bare, whole] of [
      [
        "service A {} service B {}\n A -> B\n B -> A",
        "service A {} service B {}\n A -> Shop.B\n B -> A",
      ],
      ["service A { domain P { P -> P } }", "service A { domain P { P -> Shop.A.P } }"],
    ]) {
      expect(cyclesOf(bare)).toBe(1);
      expect(cyclesOf(whole)).toBe(1);
    }
  });

  it("in the facet overview and `facet-not-declared`, which name it for `edge#<id>`", () => {
    const named = (end: Ends) => {
      const { value } = Parser.parse(model(end, others).replace("facet pii {}", ""));
      const subjects = analyze(value, []).flatMap((w) =>
        w.kind === "facet-not-declared" ? [w.params.subject] : [],
      );
      return [subjects, buildFacetOverview(value).flatMap((f) => f.members.map((m) => m.id))];
    };
    expect(named(WHOLE)).toEqual([["Api->Web"], ["Api->Web"]]);
    expect(named(BARE)).toEqual(named(WHOLE));
  });

  it("in draw.io", () => {
    const drawioOf = (end: Ends) =>
      buildDrawio(Parser.parse(model(end, others)).value, { view: "all" });
    expect(drawioOf(WHOLE)).toBe(drawioOf(BARE));
  });

  it("in compare mode, where respelling it is no change", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before/index.krs", model(BARE, others));
    await fs.writeFile("/after/index.krs", model(WHOLE, others));
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/before/index.krs",
      afterEntryPath: "/after/index.krs",
      fs,
    });
    expect(svg).not.toMatch(/<g [^>]*data-diff-state="(added|removed|changed)"/);
  });
});
