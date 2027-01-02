import { describe, expect, it } from "vitest";
import {
  buildAllLayersSvg,
  buildAllLayersSvgOrg,
  buildAllViewsSvg,
  buildAllViewsSvgProject,
  buildDrillDownSvg,
  buildDrillDownSvgOrg,
  InMemoryFileSystemProvider,
  loadProjectBundles,
  type BundleOptions,
} from "../index.js";

const MODEL = `facet pii { label "Personal data" }
system Shop {
  service Payment @deprecated { label "Payment" facets pii domain Billing { label "Billing" } }
  service Orders { label "Orders" }
}
organization Org { team Core { label "Core" owns Payment } }
`;
const SHEET = "#Payment, #Core { background-color: #abcdef; }";

const OPTIONS: Required<BundleOptions> = {
  displayMode: "icon",
  emptyStateLabels: { systemNoDiagram: "nothing", orgPlaceholder: "nobody" },
  theme: "light",
  annotationBadgeLabels: { deprecated: "Old one" },
  groupBy: "team",
  selectedFacets: ["pii"],
};

async function project(files: Record<string, string>) {
  const fs = new InMemoryFileSystemProvider();
  for (const [path, text] of Object.entries(files)) await fs.writeFile(path, text);
  return fs;
}

describe("loadProjectBundles (#4564)", () => {
  it.each([
    ["no options", {}],
    ["every option", OPTIONS],
  ] as [string, BundleOptions][])(
    "draws one file as the builders that take its text do, with %s",
    async (_, o) => {
      const fs = await project({
        "/index.krs": `@import "a.krs.style"\n${MODEL}`,
        "/a.krs.style": SHEET,
      });
      const bundles = await loadProjectBundles("/index.krs", fs);
      const org = [
        MODEL,
        SHEET,
        o.displayMode,
        o.emptyStateLabels,
        o.theme,
        o.annotationBadgeLabels,
      ] as const;
      const system = [...org, o.groupBy, o.selectedFacets] as const;
      expect(bundles.drillDown(o)).toBe(buildDrillDownSvg(...system).svg);
      expect(bundles.allLayers(o)).toBe(buildAllLayersSvg(...system).svg);
      expect(bundles.allViews(o)).toBe(buildAllViewsSvg(...system).svg);
      expect(bundles.orgDrillDown(o)).toBe(buildDrillDownSvgOrg(...org).svg);
      expect(bundles.orgAllLayers(o)).toBe(buildAllLayersSvgOrg(...org).svg);
      for (const build of Object.values(bundles)) expect(build(o)).toContain("#abcdef");
    },
  );

  it("draws what the files import, with their sheets, as `karasu render` does", async () => {
    const fs = await project({
      "/index.krs": `import "./shop.krs"\nsystem Shop { service Entry { label "Entry" } }`,
      "/shop.krs": `@import "a.krs.style"\n${MODEL}`,
      "/a.krs.style": SHEET,
    });
    const bundles = await loadProjectBundles("/index.krs", fs);
    expect(bundles.allViews()).toBe((await buildAllViewsSvgProject("/index.krs", fs)).svg);
    for (const build of [bundles.drillDown, bundles.allLayers]) {
      expect(build()).toContain(">Entry<");
      expect(build()).toContain(">Billing<");
      expect(build()).toContain("#abcdef");
    }
  });
});
