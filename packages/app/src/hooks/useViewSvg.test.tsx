// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";
import {
  InMemoryFileSystemProvider,
  loadProjectBundles,
  type ProjectBundles,
} from "@karasu-tools/core";
import { useViewSvg } from "./useViewSvg.js";

afterEach(cleanup);

/** The bundles of a project of one file, each a spy that still builds. */
async function bundlesOf(source: string) {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/index.krs", source);
  const { drillDown, orgDrillDown, allLayers, orgAllLayers, allViews } = await loadProjectBundles(
    "/index.krs",
    fs,
  );
  return {
    drillDown: vi.fn<ProjectBundles["drillDown"]>(drillDown),
    orgDrillDown: vi.fn<ProjectBundles["orgDrillDown"]>(orgDrillDown),
    allLayers: vi.fn<ProjectBundles["allLayers"]>(allLayers),
    orgAllLayers: vi.fn<ProjectBundles["orgAllLayers"]>(orgAllLayers),
    allViews: vi.fn<ProjectBundles["allViews"]>(allViews),
  };
}

/** How often each bundle of {@link bundlesOf} was built, in the order it lists them. */
const buildCounts = (bundles: Awaited<ReturnType<typeof bundlesOf>>) =>
  Object.values(bundles).map((build) => build.mock.calls.length);

/**
 * `useViewSvg` with the All-layers panel open, so `allLayersSvg` is built:
 * every bundle is on demand otherwise (#2758), and these suites read the
 * bundles as values.
 */
function useViewSvgOpen(...args: Parameters<typeof useViewSvg>) {
  const [bundles, mode, theme, groupBy, facets] = args;
  return useViewSvg(bundles, mode, theme, groupBy, facets, { allLayersOpen: true });
}

// Source must have at least one child node so the All Layers SVG renders
// something. `displayMode: "icon"` switches `service` (and other kinds) to
// an icon shape via the appended icon-theme stylesheet; in shape mode the
// node uses the default geometric shape. The two outputs must differ —
// regression #183 was the bug where `useFullViewSvg` / `useViewSvg` failed
// to forward `displayMode` to `buildAllLayersSvg`, leaving Full View stuck
// in shape mode regardless of the toolbar toggle.
// See TPL-1001 and Issue #1245.
const SOURCE = `system EC {
  service Frontend {
    label "Frontend"
  }
}`;

describe("useViewSvg > displayMode threading to Full View / All Layers", () => {
  it("returns an All Layers SVG that differs between icon and shape modes (regression for #183)", async () => {
    const bundles = await bundlesOf(SOURCE);
    const { result: iconResult } = renderHook(() => useViewSvgOpen(bundles, "icon"));
    const { result: shapeResult } = renderHook(() => useViewSvgOpen(bundles, "shape"));

    expect(iconResult.current.allLayersSvg).toBeDefined();
    expect(shapeResult.current.allLayersSvg).toBeDefined();
    expect(iconResult.current.allLayersSvg).not.toBe(shapeResult.current.allLayersSvg);
  });

  it("draws the fixed icon card in All Layers SVG, and a measured card in shape mode", async () => {
    const bundles = await bundlesOf(SOURCE);
    // Icon mode sizes every card to the fixed icon card (160×56 without a
    // description); shape mode measures the card from its text. Reading the
    // card back from the emitted SVG keeps the marker on what is drawn
    // (TPL-2385). The card frame itself no longer tells the modes apart —
    // since #2696 a `url()` icon paints its declared frame in both.
    const { result: icon } = renderHook(() => useViewSvgOpen(bundles, "icon"));
    const { result: shape } = renderHook(() => useViewSvgOpen(bundles, "shape"));

    // Scoped to the node's own group so the marker cannot drift onto a badge
    // or the next node's card if `service` ever stops being drawn as a rect.
    const cardOf = (svg: string): { width: number; height: number } => {
      const start = svg.indexOf('data-node-id="Frontend"');
      expect(start).toBeGreaterThan(-1);
      const rest = svg.slice(start);
      const next = rest.indexOf("data-node-id=", 1);
      const group = next === -1 ? rest : rest.slice(0, next);
      const rect = /<rect\s[^>]*\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/.exec(group);
      expect(rect).not.toBeNull();
      return { width: Number(rect![1]), height: Number(rect![2]) };
    };

    const iconCard = cardOf(icon.current.allLayersSvg!);
    expect(iconCard).toEqual({ width: 160, height: 56 });
    expect(cardOf(shape.current.allLayersSvg!)).not.toEqual(iconCard);
  });

  it("reactively re-renders All Layers SVG when displayMode flips", async () => {
    const bundles = await bundlesOf(SOURCE);
    const { result, rerender } = renderHook(
      ({ mode }: { mode: "icon" | "shape" }) => useViewSvgOpen(bundles, mode),
      { initialProps: { mode: "shape" as "icon" | "shape" } },
    );

    const shapeSvg = result.current.allLayersSvg;
    expect(shapeSvg).toBeDefined();

    rerender({ mode: "icon" });

    const iconSvg = result.current.allLayersSvg;
    expect(iconSvg).toBeDefined();
    expect(iconSvg).not.toBe(shapeSvg);
  });

  it("forwards displayMode to the system drill-down view as well (cross-surface parity)", async () => {
    const bundles = await bundlesOf(SOURCE);
    // TPL-1001 enumerates "all surfaces consuming displayMode" —
    // useViewSvg covers drill-down, all-layers, and org variants. Cover
    // both system surfaces here so a future refactor that drops
    // displayMode from one but not the other is caught.
    const { result: icon } = renderHook(() => useViewSvgOpen(bundles, "icon"));
    const { result: shape } = renderHook(() => useViewSvgOpen(bundles, "shape"));

    expect(icon.current.getDrillDownSvg()).toBeDefined();
    expect(shape.current.getDrillDownSvg()).toBeDefined();
    expect(icon.current.getDrillDownSvg()).not.toBe(shape.current.getDrillDownSvg());
  });
});

// A two-team system so `groupBy: "team"` produces boundary frames on the
// root system band of the export SVGs.
const GROUPED_SOURCE = `system Shop {
  service Billing { label "Billing" }
  service Search { label "Search" }
  Billing -> Search "read"
}

organization Org {
  team "payments" { label "Payments" owns Billing }
  team "catalog" { label "Catalog" owns Search }
}`;

describe("useViewSvg > groupBy threading to export SVGs (#1879)", () => {
  it("threads groupBy: team into the All Layers / drill-down / all-views SVGs", async () => {
    const bundles = await bundlesOf(GROUPED_SOURCE);
    const { result: plain } = renderHook(() => useViewSvgOpen(bundles, "shape"));
    const { result: grouped } = renderHook(() =>
      useViewSvgOpen(bundles, "shape", undefined, "team"),
    );

    // Without groupBy the exports carry no team frames…
    expect(plain.current.allLayersSvg).not.toContain('data-group="true"');
    expect(plain.current.getDrillDownSvg()).not.toContain('data-group="true"');
    expect(plain.current.getAllViewsSvg()).not.toContain('data-group="true"');

    // …and with groupBy: team every system-view export surface gains them.
    expect(grouped.current.allLayersSvg).toContain('data-group="true"');
    expect(grouped.current.getDrillDownSvg()).toContain('data-group="true"');
    expect(grouped.current.getAllViewsSvg()).toContain('data-group="true"');
  });

  it("reactively re-renders the export SVGs when groupBy flips", async () => {
    const bundles = await bundlesOf(GROUPED_SOURCE);
    const { result, rerender } = renderHook(
      ({ g }: { g?: "team" }) => useViewSvgOpen(bundles, "shape", undefined, g),
      { initialProps: { g: undefined as "team" | undefined } },
    );

    expect(result.current.allLayersSvg).not.toContain('data-group="true"');
    rerender({ g: "team" });
    expect(result.current.allLayersSvg).toContain('data-group="true"');
  });

  it("threads groupBy: boundary into the export SVGs (#2033)", async () => {
    // The boundary axis must reach the same export surfaces as team — the
    // AppShell pass-through once hardcoded `=== "team"` and dropped it.
    const BOUNDARY_SOURCE = `system Shop {
  service Billing { label "Billing" }
  service Search { label "Search" }
  Billing -> Search "read"
}

boundary money {
  label "Money"
  contains Billing
}`;
    const bundles = await bundlesOf(BOUNDARY_SOURCE);
    const { result: plain } = renderHook(() => useViewSvgOpen(bundles, "shape"));
    const { result: grouped } = renderHook(() =>
      useViewSvgOpen(bundles, "shape", undefined, "boundary"),
    );

    expect(plain.current.allLayersSvg).not.toContain('data-group="true"');
    expect(grouped.current.allLayersSvg).toContain('data-container-id="__group_money__"');
    expect(grouped.current.getDrillDownSvg()).toContain('data-container-id="__group_money__"');
    expect(grouped.current.getAllViewsSvg()).toContain('data-container-id="__group_money__"');
  });
});

describe("useViewSvg > export bundles are built on demand, from settled content (#2758)", () => {
  it("builds nothing until a getter asks, then that bundle once (TC-B)", async () => {
    const bundles = await bundlesOf(SOURCE);
    const { result } = renderHook(() => useViewSvg(bundles, "shape"));
    expect(result.current.exportAvailable).toBe(true);
    expect(result.current.allLayersSvg).toBeUndefined(); // the panel is closed
    expect(buildCounts(bundles)).toEqual([0, 0, 0, 0, 0]);

    const allViews = result.current.getAllViewsSvg();
    expect(allViews).toContain("Frontend");
    expect(result.current.getAllViewsSvg()).toBe(allViews);
    expect(buildCounts(bundles)).toEqual([0, 0, 0, 0, 1]);
    expect(result.current.getDrillDownSvg()).toBeDefined();
    expect(result.current.getOrgDrillDownSvg()).toBeDefined();
    expect(buildCounts(bundles)).toEqual([1, 1, 0, 0, 1]);
  });

  it("has nothing to export without a project", () => {
    const { result } = renderHook(() => useViewSvgOpen(undefined, "shape"));
    expect(result.current.exportAvailable).toBe(false);
    expect(result.current.getDrillDownSvg()).toBeUndefined();
    expect(result.current.allLayersSvg).toBeUndefined();
  });

  it("applies a display-mode flip at once (TPL-219 parity) (TC-D)", async () => {
    const bundles = await bundlesOf(SOURCE);
    const { result, rerender } = renderHook(
      ({ mode }: { mode: "icon" | "shape" }) => useViewSvg(bundles, mode),
      { initialProps: { mode: "shape" as "icon" | "shape" } },
    );
    const shape = result.current.getAllViewsSvg();
    rerender({ mode: "icon" });
    expect(result.current.getAllViewsSvg()).not.toBe(shape);
  });

  it("builds the All-layers SVGs only while the panel is open (TC-E)", async () => {
    const bundles = await bundlesOf(SOURCE);
    const { result, rerender } = renderHook(
      ({ open }: { open: boolean }) =>
        useViewSvg(bundles, "shape", undefined, undefined, undefined, { allLayersOpen: open }),
      { initialProps: { open: false } },
    );
    expect(result.current.allLayersSvg).toBeUndefined();
    rerender({ open: true });
    expect(result.current.allLayersSvg).toContain("Frontend");
    expect(buildCounts(bundles)).toEqual([0, 0, 1, 1, 0]);
    rerender({ open: false });
    expect(result.current.allLayersSvg).toBeUndefined();
  });

  it("builds nothing again for an equal facet selection in a new array, and rebuilds for another one (#3974)", async () => {
    // useSystemView filters the selection on every render, so the array is new
    // each time AppShell renders, keystrokes included.
    const FACET_SOURCE = `facet pii { label "Personal data" }
facet pci { label "Card data" }
system EC {
  service Frontend { facets pii }
  service Billing { facets pci }
}`;
    const bundles = await bundlesOf(FACET_SOURCE);
    const { result, rerender } = renderHook(
      ({ facets }: { facets: readonly string[] }) =>
        useViewSvgOpen(bundles, "shape", undefined, undefined, facets),
      { initialProps: { facets: ["pii"] } },
    );
    const { getDrillDownSvg, getAllViewsSvg, allLayersSvg } = result.current;
    getDrillDownSvg();
    getAllViewsSvg();
    expect(allLayersSvg).toContain('data-facet-ring="pii"');
    const built = buildCounts(bundles);

    rerender({ facets: ["pii"] });
    expect(result.current.getDrillDownSvg).toBe(getDrillDownSvg);
    expect(result.current.getAllViewsSvg).toBe(getAllViewsSvg);
    result.current.getDrillDownSvg();
    result.current.getAllViewsSvg();
    expect(buildCounts(bundles)).toEqual(built);

    rerender({ facets: ["pci"] });
    for (const svg of [
      result.current.allLayersSvg,
      result.current.getDrillDownSvg(),
      result.current.getAllViewsSvg(),
    ]) {
      expect(svg).toContain('data-facet-ring="pci"');
      expect(svg).not.toContain('data-facet-ring="pii"');
    }
  });

  it("keeps the facet rings when quoted ids contain a newline", async () => {
    const source = `facet "p\\ni" { label "Personal data" }
system Shop {
  service Orders {
    facets "p\\ni"
    domain "Order\\nDomain" {
      entity Order { facets "p\\ni" }
    }
  }
}`;
    const bundles = await bundlesOf(source);
    const { result } = renderHook(() =>
      useViewSvgOpen(bundles, "shape", undefined, undefined, ["p\ni"]),
    );
    expect(result.current.allLayersSvg).toContain("data-facet-ring=");
    expect(result.current.getDrillDownSvg()).toContain("data-facet-ring=");
    expect(result.current.getAllViewsSvg()).toContain("data-facet-ring=");
  });
});
