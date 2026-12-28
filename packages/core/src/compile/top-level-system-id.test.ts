import { describe, expect, it } from "vitest";
import {
  buildAllLayersSvg,
  buildDrillDownSvg,
  compile,
  compileSystemDiff,
  InMemoryFileSystemProvider,
  Parser,
  type CompileOptions,
} from "../index.js";

// #4357 / TPL-3113: `system Web` and a `service Web` beside it both start at `Web`,
// so a child of one read the facets, frames, style and team of the other's, and the
// service's page could not be opened. The service is `__unassigned__.Web` there.
// Each page is compared whole with the page of a model that has only that node.

const HEAD = `facet pii { label "PII" }
facet pci { label "PCI" }`;
const SYSTEM = `system Web {
  service A [external] { facets pii }
  service B {}
  service S {}
  boundary Sys { label "System frame" contains A contains B }
}`;
const SERVICE = `service Web {
  domain A {}
  domain B [external] { facets pci }
  domain C {}
  boundary Top { label "Service frame" contains B contains C }
}`;
const STYLE = `service[external] { background-color: #111111; column: right; }
domain[external] { background-color: #222222; column: left; }`;
const BOTH = `${HEAD}\n${SYSTEM}\n${SERVICE}`;
const TOP = ["__unassigned__", "Web"];

const draw = (krs: string, viewPath: string[], options: CompileOptions = {}) => {
  const result = compile(krs, {
    styleSource: STYLE,
    selectedFacets: ["pii", "pci"],
    groupBy: "boundary",
    ...options,
    diagramType: "system",
    viewPath,
  });
  if (result.diagramType !== "system") throw new Error("expected the system view");
  return result;
};

/**
 * The SVG without the segment that only a shared id adds, and without the colour of a
 * frame, which is picked by the frame's id.
 */
const plain = (svg: string): string =>
  svg
    .replaceAll("&quot;__unassigned__&quot;,", "")
    .replaceAll("__unassigned__.", "")
    .replace(/<g data-container-id="__group_[^]*?<\/g>/g, (frame) => frame.replace(/#\w{6}/g, ""));

const cardPaths = (svg: string): string[] =>
  [...svg.matchAll(/ data-node-path="([^"]*)"/g)].map((m) => m[1]).sort();

describe("a node outside any system that has the id of a system (#4357)", () => {
  it.each<[string, CompileOptions]>([
    ["boundary frames, facets and styles", {}],
    ["a collapsed category", { collapsedCategories: new Set(["external"] as const) }],
    ["the icon mode", { displayMode: "icon" }],
  ])("draws the page of each as if it were alone: %s", (_, options) => {
    const top = draw(BOTH, TOP, options).svg;
    expect(top).toContain("Service frame");
    expect(top).toContain('data-facet-ring="pci"');
    expect(plain(top)).toBe(plain(draw(`${HEAD}\n${SERVICE}`, ["Web"], options).svg));

    const system = draw(BOTH, ["Web"], options).svg;
    expect(system).toContain("System frame");
    expect(system).toBe(draw(`${HEAD}\n${SYSTEM}`, ["Web"], options).svg);
  });

  it("opens each page from its cards and from the permalink index", () => {
    const root = draw(BOTH, []);
    expect(cardPaths(root.svg)).toEqual(["Web.A", "Web.B", "Web.S", "__unassigned__.Web"]);
    const opened = root.nodeMetadataByPath.get("__unassigned__.Web")?.viewPath;
    expect(opened).toEqual(TOP);
    expect(cardPaths(draw(BOTH, opened!).svg)).toEqual(TOP_CARDS);
    expect(Parser.parse(BOTH).value.nodePathIndex.get("Web")).toEqual(TOP);
    expect(Parser.parse(BOTH).value.nodePathIndex.get("C")).toEqual([...TOP, "C"]);
  });
  const TOP_CARDS = ["A", "B", "C"].map((id) => `__unassigned__.Web.${id}`);

  // The suffix rule (docs/spec/syntax.md): both paths end in `Web.A`, and a longer
  // one for either cannot be written.
  it("gives both nodes the team that owns a path they share, and warns", () => {
    const krs = `${BOTH}\norganization O { team T { owns Web.A } team U { owns Web.C } }`;
    const teamOf = (viewPath: string[], key: string) =>
      draw(krs, viewPath, { groupBy: "team" }).nodeMetadataByPath.get(key)?.team;
    expect(teamOf(["Web"], "Web.A")).toBe("T");
    expect(teamOf(TOP, "__unassigned__.Web.A")).toBe("T");
    expect(teamOf(TOP, "__unassigned__.Web.C")).toBe("U");
    expect(Parser.parse(krs).diagnostics.map((d) => d.code)).toContain("owns-target-ambiguous");
  });

  it("frames the service itself on the root view by what names it", () => {
    const krs = `${BOTH}\nboundary Edge { label "Edge frame" contains Web }`;
    expect(draw(krs, []).svg).toContain("Edge frame");
  });

  it.each([
    ["the drill-down bundle", buildDrillDownSvg],
    ["Show All Layers", buildAllLayersSvg],
  ])("rings each card by its own facet in %s", (_, build) => {
    const { svg } = build(BOTH, STYLE, undefined, undefined, undefined, undefined, "boundary", [
      "pii",
      "pci",
    ]);
    const memberOf = (path: string) =>
      new Set(
        [...svg.matchAll(/<g [^>]*data-node-path="([^"]*)"[^>]*>/g)]
          .filter(([, p]) => p === path)
          .map(([tag]) => /data-facet-member="([^"]*)"/.exec(tag)?.[1]),
      );
    expect(memberOf("Web.A")).toEqual(new Set(["pii"]));
    expect(memberOf("Web.B")).toEqual(new Set([undefined]));
    expect(memberOf("__unassigned__.Web.A")).toEqual(new Set([undefined]));
    expect(memberOf("__unassigned__.Web.B")).toEqual(new Set(["pci"]));
    expect(svg).toContain("Service frame");
    expect(svg).toContain("System frame");
  });

  it("links the card of the service, and no other, to the service's level", () => {
    const { svg } = buildDrillDownSvg(BOTH);
    expect(svg.match(/id="krs-system-Web"/g)).toHaveLength(1);
    expect(svg).toMatch(/href="#krs-system-Web"[^]*?data-node-path="__unassigned__\.Web"/);
  });

  describe("in a compare", () => {
    const compare = async (before: string, after: string, viewPath: string[]) => {
      const fs = new InMemoryFileSystemProvider();
      await fs.writeFile("/before.krs", before);
      await fs.writeFile("/after.krs", after);
      return compileSystemDiff({
        beforeEntryPath: "/before.krs",
        afterEntryPath: "/after.krs",
        fs,
        viewPath,
        groupBy: "boundary",
        selectedFacets: ["pii", "pci"],
      });
    };
    const states = (svg: string) =>
      Object.fromEntries(
        [...svg.matchAll(/<g [^>]*data-node-path="([^"]*)"[^>]*>/g)].map(([tag, path]) => [
          path,
          /data-diff-state="([^"]*)"/.exec(tag)?.[1] ?? "unchanged",
        ]),
      );

    // The id is shared by one side only, and the service is the same node on both.
    it.each([
      ["added", `${HEAD}\n${SERVICE}`, BOTH],
      ["removed", BOTH, `${HEAD}\n${SERVICE}`],
    ])("pairs the service with itself where the system was %s", async (state, before, after) => {
      const top = await compare(before, after, TOP);
      expect(states(top.svg)).toEqual({
        "__unassigned__.Web.A": "unchanged",
        "__unassigned__.Web.B": "unchanged",
        "__unassigned__.Web.C": "unchanged",
      });
      expect(top.svg).toContain("Service frame");
      expect(top.svg).toContain('data-facet-ring="pci"');
      // The page of a node that is gone names its cards by their ids alone.
      const page = states((await compare(before, after, ["Web"])).svg);
      expect(
        Object.keys(page)
          .map((path) => path.replace("Web.", ""))
          .sort(),
      ).toEqual(["A", "B", "S"]);
      expect(new Set(Object.values(page))).toEqual(new Set([state]));
      expect(states((await compare(before, after, [])).svg)).toMatchObject({
        "Web.A": state,
        "__unassigned__.Web": "unchanged",
      });
    });
  });
});
