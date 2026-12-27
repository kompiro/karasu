import { describe, expect, it } from "vitest";
import {
  buildAllLayersSvg,
  buildDrillDownSvg,
  compile,
  compileSystemDiff,
  InMemoryFileSystemProvider,
  type CompileOptions,
} from "../index.js";

// #4357, #4377 / TPL-219: the page of a node outside any system is the page of the
// same node inside one, but for the frame around it. Its cards' paths used to start
// with the pseudo-system, which no index keyed by path has, so every lookup missed.
// Each case draws both and compares what the reader sees.

const HEAD = `facet pii { label "PII" }
organization O { team T { owns Web.A
  owns Web.B } }`;

interface Parent {
  kind: string;
  child: string;
}
const PARENTS: Parent[] = [
  { kind: "service", child: "domain" },
  { kind: "domain", child: "usecase" },
  { kind: "database", child: "table" },
];

const web = ({ kind, child }: Parent, scoped: boolean): string => `${kind} Web {
  ${child} A { facets pii }
  ${child} B {}
  ${child} C {}
  ${scoped ? `boundary Core { label "Core frame" contains A contains B }` : ""}
}`;
const fileBoundary = `boundary Core { label "Core frame" contains Web.A contains Web.B }`;

const FRAMED = (parent: Parent, scoped: boolean) => {
  const body = `${HEAD}\n${scoped ? "" : fileBoundary}`;
  return {
    top: `${body}\n${web(parent, scoped)}`,
    inside: `${body}\nsystem S {\n${web(parent, scoped)}\n}`,
  };
};

const draw = (krs: string, viewPath: string[], options: CompileOptions = {}) => {
  const result = compile(krs, { ...options, diagramType: "system", viewPath });
  if (result.diagramType !== "system") throw new Error("expected the system view");
  return result;
};

/** The SVG with the name of the outer frame taken out, so the two forms compare whole. */
const neutral = (svg: string): string =>
  svg
    .replaceAll("&quot;S&quot;,&quot;Web&quot;", "&quot;Web&quot;")
    .replaceAll("__unassigned__", "S")
    .replaceAll(">Unassigned<", ">S<")
    .replaceAll("S.Web", "Web");

const FRAME = />Core frame</;

describe("the page of a node outside any system (#4357)", () => {
  for (const parent of PARENTS) {
    for (const scoped of [true, false]) {
      const where = scoped ? "inside it" : "at the top of the file";
      it(`frames a boundary ${where} on the page of a ${parent.kind}`, () => {
        const { top, inside } = FRAMED(parent, scoped);
        const options = { groupBy: "boundary" } as const;
        const svg = draw(top, ["Web"], options).svg;
        expect(svg).toMatch(FRAME);
        expect(neutral(svg)).toBe(neutral(draw(inside, ["S", "Web"], options).svg));
      });
    }
  }

  const SERVICE = FRAMED(PARENTS[0], true);
  const EXTERNAL = (krs: string) => krs.replace("domain A {", "domain A [external] {");
  it.each<[string, CompileOptions, RegExp]>([
    ["the frames and badges of a team", { groupBy: "team" }, /data-container-id="__group_/],
    ["the facet ring", { selectedFacets: ["pii"] }, /data-facet-ring="pii"/],
    [
      "the ring of a collapsed team",
      { groupBy: "team", collapsedGroups: new Set(["T"]), selectedFacets: ["pii"] },
      /data-node-id="__group_collapsed_[^]*data-facet-ring="pii"/,
    ],
    [
      "the ring of the collapsed external cards",
      { collapsedCategories: new Set(["external"] as const), selectedFacets: ["pii"] },
      /data-node-id="__collapsed_external__"[^]*data-facet-ring="pii"/,
    ],
  ])("draws %s", (_, options, expected) => {
    const svg = draw(EXTERNAL(SERVICE.top), ["Web"], options).svg;
    expect(svg).toMatch(expected);
    expect(neutral(svg)).toBe(neutral(draw(EXTERNAL(SERVICE.inside), ["S", "Web"], options).svg));
  });

  it("gives the details of a card its team, by the path on the card", () => {
    const { svg, nodeMetadataByPath } = draw(SERVICE.top, ["Web"]);
    expect(svg).toContain('data-node-path="Web.A"');
    expect(svg).not.toContain('data-node-path="__unassigned__');
    expect(nodeMetadataByPath.get("Web.A")?.team).toBe("T");
  });

  it("names a top-level service by the same path where it is a ghost of another page", () => {
    const krs = `system Shop { service Pay { domain P {} } }
service Web { domain A {} Web -> Shop.Pay }`;
    const { svg, nodeMetadataByPath } = draw(krs, ["Shop", "Pay"]);
    expect(svg).toContain('data-source-node-path="Web"');
    expect([...nodeMetadataByPath.keys()].sort()).toEqual(["Shop.Pay.P", "Web"]);
  });

  it.each<[string, CompileOptions, RegExp]>([
    ["boundary", { groupBy: "boundary" }, FRAME],
    ["team", { groupBy: "team" }, /data-container-id="__group_/],
    ["facet", { selectedFacets: ["pii"] }, /data-facet-ring="pii"/],
  ])("gives a card that a compare removed its %s back", async (_, options, expected) => {
    const compare = async (krs: string, viewPath: string[]) => {
      const fs = new InMemoryFileSystemProvider();
      await fs.writeFile("/before.krs", krs);
      // Nothing of the after side has the boundary, the team or the facet of `A`.
      await fs.writeFile(
        "/after.krs",
        krs
          .replace("domain A { facets pii }", "")
          .replace("domain B {}", "")
          .replace(/boundary Core \{.*\}/, "")
          .replace(/organization O[^]*?\} \}/, ""),
      );
      const { svg } = await compileSystemDiff({
        beforeEntryPath: "/before.krs",
        afterEntryPath: "/after.krs",
        fs,
        viewPath,
        ...options,
      });
      return svg;
    };
    const svg = await compare(SERVICE.top, ["Web"]);
    expect(svg).toMatch(/data-node-id="A"[^>]*data-diff-state="removed"/);
    expect(svg).toMatch(expected);
    expect(neutral(svg)).toBe(neutral(await compare(SERVICE.inside, ["S", "Web"])));
  });

  it.each([
    ["the drill-down bundle", buildDrillDownSvg],
    ["Show All Layers", buildAllLayersSvg],
  ])("frames and rings the page in %s", (_, build) => {
    const krs = SERVICE.top;
    const svg = (groupBy: "team" | "boundary") =>
      build(krs, undefined, undefined, undefined, undefined, undefined, groupBy, ["pii"]).svg;
    expect(svg("boundary")).toMatch(FRAME);
    expect(svg("boundary")).toMatch(/data-facet-ring="pii"/);
    expect(svg("team")).toMatch(/data-container-id="__group_/);
  });

  // The bare id answers for one of the two nodes only, so a miss by path showed
  // the style, the size and the column of the other (#2934).
  it("draws a card with its own style and column where a system has one of the same id", () => {
    const krs = `system Shop { service Web { domain A {} domain B {} domain C {} } }
service Web { domain A [external] {} domain B {} domain C {} }`;
    const styleSource = "domain[external] { background-color: #123456; column: right; }";
    const alone = krs.slice(krs.indexOf("\n") + 1);
    const svg = draw(krs, ["Web"], { styleSource }).svg;
    expect(svg).toContain("#123456");
    expect(svg).not.toBe(
      draw(krs, ["Web"], { styleSource: styleSource.replace("column: right;", "") }).svg,
    );
    expect(svg).toBe(draw(alone, ["Web"], { styleSource }).svg);
    expect(draw(krs, ["Shop", "Web"], { styleSource }).svg).not.toContain("#123456");
  });
});
