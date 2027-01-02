import { describe, it, expect } from "vitest";
import {
  buildAllViewsSvg,
  buildDrillDownSvg,
  compile,
  renderEntityView,
  type EntityViewFoldOptions,
  type EntityViewFolds,
  type SystemCompileResult,
} from "../index.js";

// An entity view with many foreign entities opens with their domains folded (#4541).

const ABOVE = "ghost-band:above:Callers";
const BELOW = "ghost-band:below:Targets";
const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => prefix + i);

interface ModelShape {
  /** Foreign entities in all. Six are referenced from here, one is alone in its domain. */
  foreign: number;
  /** More of the entity `Hub`, and the body of `Side`. */
  hub?: string;
  side?: string;
  /** More of `Core`. */
  core?: string;
  /** More of `Callers`. */
  callers?: string;
}

/**
 * `Core` with the entities `Hub` and `Side`. Every `C` of `Callers` refers to Hub, `Hub`
 * to every `T` of `Targets`, and to the only entity of `Lone`.
 */
const model = ({ foreign, hub = "", side = "", core = "", callers = "" }: ModelShape) => `
system Shop {
  service App {
    domain Core {
      entity Hub {
        label "The hub"
        ${ids("T", 6)
          .map((t) => `Hub -> Targets.${t} "${t} of"`)
          .join("\n")}
        Hub -> Lone.Only
        ${hub}
      }
      entity Side { ${side} }
      ${core}
    }
    domain Callers {
      label "呼ぶ側"
      ${ids("C", foreign - 7)
        .map((c) => `entity ${c} { ${c} -> Core.Hub "${c} to" }`)
        .join("\n")}
      ${callers}
    }
    domain Targets { ${ids("T", 6)
      .map((t) => `entity ${t} {}`)
      .join("\n")} }
    domain Lone { entity Only {} }
  }
}
`;

interface Drawn {
  svg: string;
  folds: EntityViewFolds;
  result: SystemCompileResult;
}

function draw(
  source: string,
  entityViewFolds: EntityViewFoldOptions = {},
  options: { interactive?: boolean; selectedFacets?: string[]; groupBy?: "boundary" } = {},
): Drawn {
  const result = compile(source, {
    diagramType: "system",
    viewPath: ["Shop", "App", "Core"],
    interactive: true,
    entityViewFolds,
    ...options,
  });
  if (result.diagramType !== "system") throw new Error("expected the system view");
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return { svg: result.entityView!.svg, folds: result.entityView!.folds!, result };
}

const foreignIn = (svg: string) =>
  [...svg.matchAll(/data-source-node-path="Shop\.App\.\w+\.(\w+)"/g)].map((m) => m[1]).sort();
const cards = (svg: string) =>
  [...svg.matchAll(/class="krs-group-stub" data-collapse-group="([^"]+)"/g)].map((m) => m[1]);
const edgesIn = (svg: string) =>
  svg.split(/(?=<g[^>]* class="krs-edge)/).filter((part) => /^<g[^>]* class="krs-edge/.test(part));
const listed = (edge: string) =>
  JSON.parse(
    (edge.match(/data-folded-relations="([^"]*)"/)?.[1] ?? "[]").replaceAll("&quot;", '"'),
  );
const frame = (id: string) => `data-container-id="${id}"`;

describe("how an entity view opens (#4541)", () => {
  it("opens with every foreign entity at 19, and folded at 20", () => {
    const at19 = draw(model({ foreign: 19 }));
    expect(at19.folds).toMatchObject({ opening: { folded: false }, foldedFrames: [] });
    expect(foreignIn(at19.svg)).toHaveLength(19);

    const at20 = draw(model({ foreign: 20 }));
    expect(at20.folds).toMatchObject({ opening: { folded: true } });
    expect([...at20.folds.foldedFrames].sort()).toEqual([ABOVE, BELOW]);
    expect(cards(at20.svg).sort()).toEqual([ABOVE, BELOW]);
    expect(at20.svg).toContain("呼ぶ側 (13)");
    expect(at20.svg).toContain("Targets (6)");
  });

  it("keeps the only foreign entity of a domain as a card", () => {
    expect(foreignIn(draw(model({ foreign: 20 })).svg)).toEqual(["Only"]);
  });

  it("opens one frame, and leaves the other folded", () => {
    const { svg, folds } = draw(model({ foreign: 20 }), {
      reader: { groups: new Map([[BELOW, false]]) },
    });
    expect(folds.foldedFrames).toEqual([ABOVE]);
    expect(foreignIn(svg)).toEqual(["Only", ...ids("T", 6)]);
    expect(svg).toContain(frame(BELOW));
  });

  it("keeps how it opened, whatever an edit adds or takes away", () => {
    const { opening } = draw(model({ foreign: 19 })).folds;
    expect(draw(model({ foreign: 25 }), { opening }).folds.foldedFrames).toEqual([]);
    const dense = draw(model({ foreign: 20 })).folds.opening;
    expect(draw(model({ foreign: 12 }), { opening: dense }).folds.foldedFrames).toHaveLength(2);
  });

  it("folds the two frames of a domain that stands on both sides one by one", () => {
    const callers = `entity C90 {}\nentity C91 {}`;
    const source = model({
      foreign: 20,
      callers,
      side: "Side -> Callers.C90\nSide -> Callers.C91",
    });
    const below = "ghost-band:below:Callers";
    expect([...draw(source).folds.foldedFrames].sort()).toEqual([ABOVE, below, BELOW].sort());
    const { svg } = draw(source, { reader: { groups: new Map([[below, false]]) } });
    expect(cards(svg).sort()).toEqual([ABOVE, BELOW].sort());
    expect(foreignIn(svg)).toEqual(["C90", "C91", "Only"]);
  });

  it("keeps a folded card on the side its frame was on", () => {
    // C80 refers to Side once, and Hub and Side each refer to it: it is below on its own.
    const source = model({
      foreign: 20,
      callers: `entity C80 { C80 -> Core.Side }\nentity C81 { C81 -> Core.Side }`,
      hub: "Hub -> Callers.C80\nHub -> Callers.C81",
      side: "Side -> Callers.C80\nSide -> Callers.C81",
    });
    const yOf = (svg: string, id: string) =>
      Number(svg.split(`data-collapse-group="${id}"`)[1].match(/ y="([\d.-]+)"/)![1]);
    const { svg, folds } = draw(source);
    expect(folds.foldedFrames).toContain("ghost-band:below:Callers");
    const hub = Number(svg.split('data-node-id="Hub"')[1].match(/ y="([\d.-]+)"/)![1]);
    expect(yOf(svg, "ghost-band:below:Callers")).toBeGreaterThan(hub);
    expect(yOf(svg, ABOVE)).toBeLessThan(hub);
  });
});

describe("a line to a folded domain (#4541)", () => {
  it("counts its relations and lists each one", () => {
    const edges = edgesIn(draw(model({ foreign: 20 })).svg).filter((e) => listed(e).length > 0);
    const relations = edges.map(listed);
    expect(relations.map((r) => r.length).sort((a, b) => a - b)).toEqual([6, 13]);
    const toHub = relations.find((r) => r.length === 13);
    expect(toHub[0]).toMatchObject({
      from: "Callers.C0",
      fromLabel: "C0",
      to: "Hub",
      toLabel: "The hub",
      label: "C0 to",
      marks: [],
    });
    for (const edge of edges) expect(edge).toMatch(/role="button"/);
  });

  it("loses no relation, folded or open", () => {
    const source = model({ foreign: 20, side: "Side -> Targets.T1", hub: "Hub --> Targets.T2" });
    const count = (svg: string) =>
      edgesIn(svg).reduce((sum, edge) => sum + (listed(edge).length || 1), 0);
    const { svg, folds } = draw(source);
    expect(count(svg)).toBe(count(folds.renderUnfolded()));
  });

  it("keeps the label of the only relation, and the two kinds of arrow apart", () => {
    const { svg } = draw(
      model({ foreign: 20, side: 'Side -> Targets.T1 "picks"', hub: "Hub --> Targets.T2" }),
    );
    expect(svg).toContain(">picks<");
    const kinds = edgesIn(svg)
      .filter((e) => e.includes('data-edge-from="Hub"') && listed(e).length > 0)
      .map((e) => e.match(/data-edge-kind="(\w+)"/)![1]);
    expect(kinds.sort()).toEqual(["async", "sync"]);
  });

  it("looks confirmed only when every relation is", () => {
    const source = model({ foreign: 20, side: "Side -> Targets.T1 [inferred]" });
    const styled = (src: string, from: string) =>
      edgesIn(draw(src).svg)
        .find((e) => e.includes(`data-edge-from="${from}"`) && listed(e).length > 0)!
        .match(/stroke="(?!transparent)([^"]+)"/)![1];
    expect(styled(source, "Side")).not.toBe(styled(source, "Hub"));
  });
});

describe("the controls of the frames (#4541)", () => {
  it("has a ⊖ on each frame, named after its domain", () => {
    const { svg } = draw(model({ foreign: 19 }));
    const buttons = [...svg.matchAll(/class="krs-group-collapse" data-collapse-group="([^"]+)"/g)];
    expect(buttons.map((m) => m[1]).sort()).toEqual([ABOVE, BELOW]);
    expect(svg).toContain('aria-label="Collapse 呼ぶ側"');
  });

  it("has none on the frames of Group by, which do not fold here", () => {
    const { svg } = draw(
      model({ foreign: 19, core: "boundary Inner { contains Hub contains Side }" }),
      {},
      { groupBy: "boundary" },
    );
    expect(svg).toMatch(/data-container-id="__group_/);
    expect(svg.match(/class="krs-group-collapse"/g)).toHaveLength(2);
  });

  it("has none in a drawing that nobody can press", () => {
    const { svg } = draw(model({ foreign: 20 }), {}, { interactive: false });
    expect(svg).toContain("Targets (6)");
    expect(svg).not.toContain('role="button"');
  });
});

describe("what a folded entity view keeps (#4541)", () => {
  it("rings a folded card with the facets of its members", () => {
    const source = model({
      foreign: 20,
      callers: `entity C70 { facets pii\nC70 -> Core.Hub }`,
    });
    const { svg } = draw(source, {}, { selectedFacets: ["pii"] });
    const card = svg.split(`data-collapse-group="${ABOVE}"`)[1].split("krs-group-controls")[0];
    expect(card).toContain("pii");
  });

  it("says which frame holds each foreign entity", () => {
    const { frameOf } = draw(model({ foreign: 20 })).folds;
    expect(frameOf.get("Shop.App.Callers.C0")).toBe(ABOVE);
    expect(frameOf.get("Shop.App.Targets.T0")).toBe(BELOW);
    expect(frameOf.has("Shop.App.Lone.Only")).toBe(false);
  });

  it("is unfolded as “Expand all” draws it, and adds no finding to the screen", () => {
    const source = model({ foreign: 20 });
    const { folds, result } = draw(source);
    const before = result.entityView!.diagnostics.length;
    expect(folds.renderUnfolded()).toBe(draw(source, { reader: { foldsAll: false } }).svg);
    expect(result.entityView!.diagnostics).toHaveLength(before);
  });

  it("keeps the details of every entity", () => {
    const { result } = draw(model({ foreign: 20 }));
    expect(result.entityView!.nodeMetadataByPath.has("Shop.App.Callers.C0")).toBe(true);
  });
});

describe("the controls of an entity view (#4541)", () => {
  it("has no ⊖ for external entities, which it cannot fold", () => {
    const external = "entity Out [external] { Out -> Core.Hub }";
    const source = model({ foreign: 20, callers: external, core: "entity Own [external] {}" });
    for (const entityViewFolds of [{}, { reader: { foldsAll: false } }]) {
      const { svg } = draw(source, entityViewFolds);
      expect(svg).toContain("data-collapse-group");
      expect(svg).not.toContain("data-collapse-category");
    }
  });
});

describe("outputs that draw every foreign entity (#4541)", () => {
  const source = model({ foreign: 20 });

  it("does when it is not asked to fold, as the CLI does", () => {
    const result = compile(source, { diagramType: "system", viewPath: ["Shop", "App", "Core"] });
    if (result.diagramType !== "system") throw new Error("expected the system view");
    expect(result.entityView!.folds).toBeUndefined();
    expect(foreignIn(result.entityView!.svg)).toHaveLength(20);
    const single = renderEntityView(source, ["Shop", "App", "Core"]);
    expect(foreignIn(single.svg)).toHaveLength(20);
  });

  it("does in the files of several views", () => {
    for (const svg of [buildAllViewsSvg(source).svg, buildDrillDownSvg(source).svg]) {
      for (const id of [...ids("C", 13), ...ids("T", 6)]) expect(svg).toContain(`.${id}"`);
      expect(svg).not.toContain("呼ぶ側 (13)");
    }
  });
});
