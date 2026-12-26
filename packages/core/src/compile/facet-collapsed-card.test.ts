import { describe, it, expect } from "vitest";
import {
  compile,
  compileSystemDiff,
  InMemoryFileSystemProvider,
  type CompileOptions,
} from "../index.js";

// #4356 / TPL-1886: a collapsed card stands for its members, so it wears the
// union of their selected facets. These go through `compile`, because the loss
// was in how the renderer looked the card up: the fold itself was right.

const FACETS = `facet pii { label "PII" }
facet pci { label "PCI" }`;

/** The one card whose opening tag or label contains `name`, up to the next card. */
const cardOf = (svg: string, name: string): string => {
  const cards = svg.split(/(?=<g [^>]*data-node-id=)/).slice(1);
  const found = cards.filter((c) => c.includes(`>${name}<`) || c.split(">")[0].includes(name));
  if (found.length !== 1) throw new Error(`${found.length} cards for ${name}`);
  return found[0];
};
const ringsOf = (svg: string, name: string): string[] =>
  [...cardOf(svg, name).matchAll(/data-facet-ring="([^"]+)"/g)].map((m) => m[1]);
/** A folded edge draws no label, so it is found by the authored edge it stands for. */
const isDimmed = (svg: string, from: string, to: string): boolean => {
  const edge = `data-edge-canonical-id="${from}-&gt;${to}"`;
  expect(svg).toContain(edge);
  return new RegExp(`<g opacity="0.28"><g [^>]*${edge}`).test(svg);
};
const draw = (krs: string, options: CompileOptions): string => {
  const result = compile(`${FACETS}\n${krs}`, { diagramType: "system", viewPath: [], ...options });
  return result.svg;
};

const ORG = `organization O {
  team T1 { owns A
    owns B }
  team T2 { owns C
    owns D }
}`;
const TEAMS = `system S {
  service A { facets pii }
  service B { facets pci }
  service C {}
  service D {}
  service E {}
  A -> C
  D -> E
}
${ORG}`;

describe("a collapsed card wears its members' facets (#4356)", () => {
  const collapsed = { groupBy: "team", collapsedGroups: new Set(["T1", "T2"]) } as const;

  it("rings a collapsed team with the union, in known-facet order", () => {
    const svg = draw(TEAMS, { ...collapsed, selectedFacets: ["pci", "pii"] });
    expect(ringsOf(svg, "T1 (2)")).toEqual(["pii", "pci"]);
    expect(ringsOf(svg, "T2 (2)")).toEqual([]);
  });

  it("dims an edge by the facets of the collapsed card it ends on", () => {
    const svg = draw(TEAMS, { ...collapsed, selectedFacets: ["pii"] });
    expect(isDimmed(svg, "A", "C")).toBe(false);
    expect(isDimmed(svg, "D", "E")).toBe(true);
  });

  it("draws the collapsed card the same with and without facets in the model", () => {
    const bare = TEAMS.replace(/facets \w+/g, "");
    expect(draw(TEAMS, collapsed)).toBe(draw(bare, collapsed));
  });

  it.each([
    ["external", "External (2)", "service X [external]", "service Y [external]"],
    ["infra", "Infra (2)", "database X", "queue Y"],
  ] as const)("rings the collapsed %s card only for a member's facet", (category, label, x, y) => {
    const krs = `system S {
  service A {}
  ${x} { facets pii }
  ${y} {}
  A -> X
}`;
    const options = { collapsedCategories: new Set([category]) };
    const pii = draw(krs, { ...options, selectedFacets: ["pii"] });
    expect(ringsOf(pii, label)).toEqual(["pii"]);
    expect(isDimmed(pii, "A", "X")).toBe(false);
    const both = krs.replace("service A {}", "service A { facets pci }");
    expect(ringsOf(draw(both, { ...options, selectedFacets: ["pci"] }), label)).toEqual([]);
  });

  // The root of several systems folds each system on its own, and `Api` is in
  // both: only Shop's declares the facet (#2934).
  const TWO = `system Shop {
  service Api { facets pii }
  service Web {}
  service Mail [external] { facets pci }
  Api -> Web
}
system Admin {
  service Api {}
  service Jobs {}
  service Mail [external] {}
  Api -> Jobs
}
organization O {
  team T1 { owns Shop.Api
    owns Admin.Api }
}`;

  it("rings each system's collapsed team for its own members only", () => {
    const svg = draw(TWO, {
      groupBy: "team",
      collapsedGroups: new Set(["T1"]),
      selectedFacets: ["pii"],
    });
    expect(ringsOf(svg, "__group_collapsed_Shop_")).toEqual(["pii"]);
    expect(ringsOf(svg, "__group_collapsed_Admin_")).toEqual([]);
    expect(isDimmed(svg, "Api", "Web")).toBe(false);
    expect(isDimmed(svg, "Api", "Jobs")).toBe(true);
  });

  it("rings each system's collapsed category for its own members only", () => {
    const svg = draw(TWO, {
      collapsedCategories: new Set(["external"]),
      selectedFacets: ["pci"],
    });
    expect(ringsOf(svg, "__collapsed_Shop_external__")).toEqual(["pci"]);
    expect(ringsOf(svg, "__collapsed_Admin_external__")).toEqual([]);
  });

  it.each([
    ["team", { groupBy: "team", collapsedGroups: new Set(["T1"]) }],
    ["category", { collapsedCategories: new Set(["external"] as const) }],
  ] as const)("keeps a cross-system edge into a collapsed %s lit for a member", (_, options) => {
    const svg = draw(
      `system Shop {
  service Api [external] { facets pii }
}
system Admin {
  service Jobs {}
  Jobs -> Shop.Api
}
organization O { team T1 { owns Shop.Api } }`,
      { ...options, selectedFacets: ["pii"] },
    );
    expect(ringsOf(svg, "collapsed_Shop_")).toEqual(["pii"]);
    // A cross-system edge names no authored edge, and its end reads `Shop.<card>`.
    expect(svg).toMatch(/<g data-edge-from="Jobs" data-edge-to="Shop\.__/);
    expect(svg).not.toMatch(/<g opacity="0.28"><g data-edge-from="Jobs"/);
  });

  it("rings the collapsed card in compare mode", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/before.krs", `${FACETS}\n${TEAMS}`);
    await fs.writeFile("/after.krs", `${FACETS}\n${TEAMS.replace("  A -> C\n", "")}`);
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
      viewPath: [],
      ...collapsed,
      selectedFacets: ["pii"],
    });
    expect(ringsOf(svg, "T1 (2)")).toEqual(["pii"]);
    expect(svg).toContain('data-diff-state="removed"');
    expect(isDimmed(svg, "A", "C")).toBe(false);
  });
});
