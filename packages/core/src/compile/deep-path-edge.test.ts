import { describe, it, expect } from "vitest";
import { compile } from "./compile.js";
import { compileSystemDiff } from "./compile-diff.js";
import { buildDrawio } from "../exporter/drawio/build-drawio-project.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";

/**
 * An edge into a service (`Api -> Shop.Web.Catalog`) ends on the card that holds
 * its target, because the system's view shows no more of it. It stays an edge of
 * its own there: an edge to the card itself, one derived from the domains and
 * another path into the same card each keep their style, id and diff state (#3655).
 */
const model = (edges: string, others = "") => `
facet pii {}
system Shop {
  service Api { domain Orders { Orders -> Catalog "derived" } }
  service Web { domain Catalog {} domain Items {} }
  ${edges}
}
${others}`;

const DEEP = 'Api -> Shop.Web.Catalog { label "deep" facets pii }';
const OTHER_SYSTEM = "system Erp { service Led {} }";
const STYLE = `
edge[facets=pii] { color: #00aa00; }
edge#Api->Web { color: #0000aa; }
`;

const compileRoot = (source: string, viewPath: string[] = []) => {
  const result = compile(source, { diagramType: "system", styleSource: STYLE, viewPath });
  if (result.diagramType !== "system") throw new Error("not a system diagram");
  return result;
};

/** The drawn edges of a canvas: label -> stroke, dash and diff state. */
function edgesOf(svg: string): Record<string, { stroke?: string; diff?: string; to?: string }> {
  const groups = svg.split(/(?=<g [^>]*data-edge-from=)/).slice(1);
  return Object.fromEntries(
    groups.map((g) => [
      />([^<>]+)<\/text>/.exec(g)?.[1] ?? "",
      {
        stroke: /stroke[:=]"?(#[0-9a-fA-F]{6})/.exec(g)?.[1],
        diff: /^<g [^>]*data-diff-state="([^"]*)"/.exec(g)?.[1],
        to: /data-edge-to="([^"]*)"/.exec(g)?.[1],
      },
    ]),
  );
}

/** A path has no canonical id on this view, so its edge opens no menu. */
const withoutEdgeId = (svg: string) =>
  svg.replace(/ data-edge-canonical-id="[^"]*"/g, "").replace(/ krs-edge--interactive/g, "");

describe("a path into a service, on the system's view", () => {
  it.each([
    ["beside a derived edge", DEEP, "derived"],
    ["beside an edge to the service", `${DEEP}\n  Api -> Web "plain"`, "plain"],
  ])("keeps the styles apart %s", (_, edges, other) => {
    const { svg, diagnostics } = compileRoot(model(edges));
    const drawn = edgesOf(svg);
    expect(drawn.deep).toMatchObject({ stroke: "#00aa00", to: "Web" });
    expect(drawn[other]).toMatchObject({ stroke: "#0000aa" });
    expect(diagnostics.map((d) => d.code)).not.toContain("ambiguous-edge-base");
  });

  it("is drawn beside another path into the same service", () => {
    const { svg } = compileRoot(model(`${DEEP}\n  Api -> Shop.Web.Items "items"`));
    expect(Object.keys(edgesOf(svg)).sort()).toEqual(["deep", "derived", "items"]);
  });

  it.each([
    ["the only system", ""],
    ["one of several systems", OTHER_SYSTEM],
  ])("is drawn on the page of %s too", (_, others) => {
    const source = model(`${DEEP}\n  Api -> Web "plain"`, others);
    const drawn = edgesOf(compileRoot(source, ["Shop"]).svg);
    expect(drawn.deep).toMatchObject({ stroke: "#00aa00", to: "Web" });
    expect(drawn.plain).toMatchObject({ stroke: "#0000aa", to: "Web" });
  });

  it("gets its own draw.io cell", () => {
    const { value } = Parser.parse(model(`${DEEP}\n  Api -> Shop.Web.Items "items"`));
    const ids = [...buildDrawio(value, { view: "system" }).matchAll(/ id="([^"]*edge[^"]*)"/g)];
    const root = ids.map((m) => m[1]).filter((id) => /Api.*Web/.test(id));
    expect(root.length).toBeGreaterThanOrEqual(3);
    expect(new Set(root).size).toBe(root.length);
  });

  it("places the cards like an edge to the service, and follows its direction", () => {
    const at = (to: string, style = "") => {
      const source = `system Shop { service Api {} service Web { domain Catalog {} } Api -> ${to} }`;
      const result = compile(source, { diagramType: "system", styleSource: style });
      if (result.diagramType !== "system") throw new Error("not a system diagram");
      return withoutEdgeId(result.svg);
    };
    const up = "edge { direction: up; }";
    expect(at("Shop.Web.Catalog")).toEqual(at("Web"));
    expect(at("Shop.Web.Catalog", up)).toEqual(at("Web", up));
    expect(at("Web", up)).not.toEqual(at("Web"));
  });
});

describe("a path into a service of a collapsed team", () => {
  const teams = "organization Org { team Front { owns Web } team Back { owns Api } }";
  const collapsed = { groupBy: "team", collapsedGroups: new Set(["Front"]) } as const;
  const stubEdges = (edges: string, selectedFacets: string[] = []) => {
    const source = `facet pii {}
system Shop { service Api {} service Web { domain Catalog {} domain Items {} } ${edges} }
${teams}`;
    const result = compile(source, { diagramType: "system", selectedFacets, ...collapsed });
    if (result.diagramType !== "system") throw new Error("not a system diagram");
    return withoutEdgeId(result.svg);
  };

  it.each([
    ["two paths", "Api -> Shop.Web.Catalog Api -> Shop.Web.Items", "Api -> Web"],
    ["a path and an async edge", "Api -> Shop.Web.Catalog Api --> Web", "Api --> Web Api -> Web"],
    [
      "a path in a facet",
      'Api -> Web Api -> Shop.Web.Catalog { label "deep" facets pii description "prose" }',
      "Api -> Web { facets pii }",
    ],
  ])("folds %s onto the stub like edges to the service", (_, paths, bare) => {
    expect(stubEdges(paths, ["pii"])).toBe(stubEdges(bare, ["pii"]));
    expect(stubEdges(paths)).toContain('data-edge-from="Api"');
  });

  it("keeps the compare-mode state on the stub", async () => {
    const state = async (before: string, after: string) => {
      const { svg } = await diffOf(
        `system Shop { service Api {} service Web { domain Catalog {} } ${before} }\n${teams}`,
        `system Shop { service Api {} service Web { domain Catalog {} } ${after} }\n${teams}`,
        collapsed,
      );
      return /<g [^>]*data-edge-from="Api"[^>]*data-diff-state="([^"]*)"/.exec(svg)?.[1];
    };
    expect(await state("", "Api -> Shop.Web.Catalog")).toBe("added");
    expect(await state("Api -> Shop.Web.Catalog", "")).toBe("removed");
    expect(await state("Api -> Web", "Api -> Shop.Web.Catalog")).toBe("changed");
  });
});

async function diffOf(before: string, after: string, options: object = {}) {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/before.krs", before);
  await fs.writeFile("/after.krs", after);
  return compileSystemDiff({
    beforeEntryPath: "/before.krs",
    afterEntryPath: "/after.krs",
    fs,
    ...options,
  });
}

describe.each([
  ["a single system", ""],
  ["several systems", OTHER_SYSTEM],
])("compare mode, in a model with %s", (_, others) => {
  const diff = async (before: string, after: string) =>
    edgesOf((await diffOf(model(before, others), model(after, others))).svg);

  it("shows a path that was added", async () => {
    const drawn = await diff("", DEEP);
    expect(drawn.deep.diff).toBe("added");
    expect(drawn.derived.diff).not.toBe("added");
  });

  it("shows a path that was removed beside an edge that stays", async () => {
    const plain = 'Api -> Web "plain"';
    const drawn = await diff(`${DEEP}\n  ${plain}`, plain);
    expect(drawn.deep.diff).toBe("removed");
    expect(drawn.plain.diff).not.toBe("removed");
  });

  it("shows a path that moved to another domain of the same service", async () => {
    const drawn = await diff('Api -> Shop.Web.Catalog "old"', 'Api -> Shop.Web.Items "new"');
    expect(drawn.old.diff).toBe("removed");
    expect(drawn.new.diff).toBe("added");
  });

  it("keeps the dash of an async path that was removed", async () => {
    const { svg } = await diffOf(
      model('Api --> Shop.Web.Catalog "gone"', others),
      model("", others),
    );
    const group = svg
      .split("<g ")
      .find((g) => g.includes('data-edge-from="Api"') && g.includes("gone"));
    expect(group).toMatch(/stroke-dasharray/);
  });
});
