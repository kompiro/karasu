// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import * as core from "@karasu-tools/core";
import { useSystemView } from "./useSystemView.js";

afterEach(cleanup);

/** A team frame's id as the SVG's attribute text (#4237): the team's key names its organization. */
function frameId(team: string, collapsed = false): string {
  const id = `__group_${collapsed ? "collapsed_" : ""}${core.teamKey(["Org", team])}__`;
  return id.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
}

const ENTRY = "/project/index.krs";

// Sources must have child nodes so the SVG renderer produces visible output
const SOURCE_A = `system SysA {
  service FrontendSvc {
    label "FrontendA"
  }
}`;
const SOURCE_B = `system SysB {
  service BackendSvc {
    label "BackendB"
  }
}`;
// Two teams each owning a service — exercises the Group-by: team axis (#1858).
const SOURCE_TWO_TEAMS = `system Shop {
  service Billing { label "Billing" }
  service Search { label "Search" }
  Billing -> Search "lookup"
}
organization Org {
  team "payments" { owns Billing }
  team "catalog" { owns Search }
}`;
const INVALID_SOURCE = "!!! invalid krs !!!";

// Duplicate node ID under the same parent — triggers a semantic error (not a
// parse error). Both services parse successfully, but the duplicate service ID
// under one system is flagged as an error in buildNodePathIndex.
// (A duplicate *domain* ID across services is no longer an error — it is an
// informational `domain-dispersal` diagnostic per ADR-1386 — so this
// fixture uses a duplicate service ID, which still errors.)
const SOURCE_DUPLICATE_NODE_ID = `system SysA {
  service SvcB {
    label "ServiceB"
    domain DomD {}
  }
  service SvcB {
    label "ServiceB again"
    domain DomE {}
  }
}`;

function makeFs(source: string) {
  const fs = new InMemoryFileSystemProvider();
  fs.writeFile(ENTRY, source);
  return fs;
}

describe("useSystemView", () => {
  it("compiles after debounce on mount", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_A);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));

    expect(result.current.svg).toBe("");

    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.svg).not.toBe("");
    expect(result.current.svg).toContain("FrontendA");
    vi.useRealTimers();
  });

  it("threads the theme into the rendered system-view SVG (Issue #1479)", async () => {
    // Regression: the system view is the default preview surface. Its hook
    // must forward `theme` into compileProject, or switching the app theme
    // re-skins the chrome but leaves the diagram dark.
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_A);
    const dark = renderHook(() => useSystemView(ENTRY, fs, [], "shape", null, null, "dark"));
    const light = renderHook(() => useSystemView(ENTRY, fs, [], "shape", null, null, "light"));
    await act(() => vi.advanceTimersByTimeAsync(300));

    const darkSvg = dark.result.current.svg;
    const lightSvg = light.result.current.svg;
    expect(darkSvg).not.toBe("");
    expect(lightSvg).not.toBe("");
    // The canvas background rect follows the theme palette.
    expect(darkSvg).toContain("#0F172A");
    expect(lightSvg).toContain("#FFFFFF");
    expect(lightSvg).not.toBe(darkSvg);
    vi.useRealTimers();
  });

  it("recompiles into team boundary frames when groupBy is set to team (#1858)", async () => {
    // The hook owns `groupBy` as view-state and threads it into compileProject
    // (like `theme` / `collapsedCategories`), so flipping it re-lays-out the
    // system view without touching the .krs.
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_TWO_TEAMS);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Default: ungrouped, no group frames.
    expect(result.current.groupBy).toBe("none");
    expect(result.current.svg).not.toContain('data-group="true"');

    // Switch to team grouping → recompile draws a boundary frame per team.
    act(() => result.current.setGroupBy("team"));
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.groupBy).toBe("team");
    expect(result.current.svg).toContain('data-group="true"');
    expect(result.current.svg).toContain(frameId("payments"));
    vi.useRealTimers();
  });

  it("recompiles the overlay when a facet is toggled (#2174)", async () => {
    // The recompile deps are hand-listed, so a new view-state key is easy to
    // add to the cache key and forget in `deps`. When that happens the state
    // changes and the diagram does not — the control looks dead, and no test
    // that mocks the context can see it. Only driving the real hook can.
    vi.useFakeTimers();
    const fs = makeFs(`
facet pii { label "Personal data" }
system Shop {
  service Api { facets pii }
  service Search {}
}
`);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.facets).toEqual([{ id: "pii", label: "Personal data" }]);
    expect(result.current.svg).not.toContain("data-facet-ring");

    act(() => result.current.toggleFacet("pii"));
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.selectedFacets).toEqual(["pii"]);
    expect(result.current.svg).toContain('data-facet-ring="pii"');

    // …and back off again, so the toggle is genuinely involutive (TPL-1402).
    act(() => result.current.toggleFacet("pii"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.svg).not.toContain("data-facet-ring");
    vi.useRealTimers();
  });

  it("toggleGroup collapses a team to a stub on recompile (#1858 slice B)", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_TWO_TEAMS);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    act(() => result.current.setGroupBy("team"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    // Expanded: the owned service card is drawn.
    expect(result.current.svg).toContain('data-node-id="Billing"');

    // Collapse the payments team → recompile folds it to a stub.
    act(() => result.current.toggleGroup(core.teamKey(["Org", "payments"])));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.svg).not.toContain('data-node-id="Billing"');
    expect(result.current.svg).toContain(`data-node-id="${frameId("payments", true)}"`);
    vi.useRealTimers();
  });

  it("keeps Group-by working on a drilled view — members frame at the drill level (#1983)", async () => {
    // Grouping resolves per view against the nodes drawn at the level being
    // drawn, so the selector stays functional while drilled: switching the
    // axis on a service view frames that view's own members.
    const SOURCE_DRILL_BOUNDARY = `system Shop {
  service Orders {
    domain OrderDomain {}
    domain ShippingDomain {}
  }
  service Billing {}
}
boundary cluster {
  label "Cluster"
  contains OrderDomain
}`;
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_DRILL_BOUNDARY);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, ["Shop", "Orders"]));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Drilled + ungrouped: the nested domains render without frames.
    expect(result.current.svg).toContain('data-node-id="OrderDomain"');
    expect(result.current.svg).not.toContain('data-group="true"');

    // Switch the axis while drilled → the member domain gets its frame.
    act(() => result.current.setGroupBy("boundary"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.groupBy).toBe("boundary");
    expect(result.current.svg).toContain('data-container-id="__group_cluster__"');
    // The non-member sibling stays a regular node on the same view.
    expect(result.current.svg).toContain('data-node-id="ShippingDomain"');
    vi.useRealTimers();
  });

  it("exposes group ids from the rendered SVG when grouped by team (#1872)", async () => {
    // `groupIds` is read from the SVG's `data-collapse-group` frames, so it is
    // axis-agnostic and matches the frames actually drawn.
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_TWO_TEAMS);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Ungrouped and no categories in this source → nothing collapsible.
    expect(result.current.groupIds).toEqual([]);
    expect(result.current.anyCollapsible).toBe(false);
    expect(result.current.allCollapsed).toBe(false);

    act(() => result.current.setGroupBy("team"));
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect([...result.current.groupIds].sort()).toEqual(
      ["catalog", "payments"].map((t) => core.teamKey(["Org", t])),
    );
    expect(result.current.anyCollapsible).toBe(true);
    // Nothing collapsed yet.
    expect(result.current.allCollapsed).toBe(false);
    vi.useRealTimers();
  });

  it("onCollapseAllToggle folds every team then expands them all (#1872)", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_TWO_TEAMS);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    act(() => result.current.setGroupBy("team"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    // Expanded: owned service cards drawn.
    expect(result.current.svg).toContain('data-node-id="Billing"');
    expect(result.current.svg).toContain('data-node-id="Search"');

    // Collapse all → every team folds to its stub (group-DAG view).
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(true);
    expect(result.current.svg).toContain(`data-node-id="${frameId("payments", true)}"`);
    expect(result.current.svg).toContain(`data-node-id="${frameId("catalog", true)}"`);
    expect(result.current.svg).not.toContain('data-node-id="Billing"');

    // Toggle again → expand all, service cards return.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(false);
    expect(result.current.svg).toContain('data-node-id="Billing"');
    expect(result.current.svg).not.toContain(`data-node-id="${frameId("payments", true)}"`);
    vi.useRealTimers();
  });

  it("expands several containers at once and Collapse all clears them (#1923)", async () => {
    vi.useFakeTimers();
    const SOURCE = `system Shop {
  service A { label "A" domain Da { usecase U } }
  service B { label "B" domain Db { usecase V } }
  service C { label "C" domain Dc { usecase W } }
  service D { label "D" domain Dd { usecase X } }
}`;
    const fs = makeFs(SOURCE);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Expand two containers simultaneously — Phase 2 lifts the single cap.
    act(() => result.current.toggleExpand("A"));
    act(() => result.current.toggleExpand("B"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.expandedContainers.has("A")).toBe(true);
    expect(result.current.expandedContainers.has("B")).toBe(true);
    expect(result.current.svg).toContain('data-node-id="Da"');
    expect(result.current.svg).toContain('data-node-id="Db"');
    expect(result.current.expansionOverload).toBe(false); // 2 < threshold (4)

    // Two more → soft overload hint flag trips at the threshold.
    act(() => result.current.toggleExpand("C"));
    act(() => result.current.toggleExpand("D"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.expandedContainers.size).toBe(4);
    expect(result.current.expansionOverload).toBe(true);

    // Collapse all folds every expansion back to the overview.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.expandedContainers.size).toBe(0);
    expect(result.current.svg).not.toContain('data-node-id="Da"');
    expect(result.current.svg).toContain('data-node-id="A"');
    vi.useRealTimers();
  });

  it("Expand all expands every drillable service in place from the overview (#1955)", async () => {
    // The bulk toggle's Expand-all direction opens every service in place, the
    // inverse of Collapse all. An un-grouped single-system view with only
    // services (no team frames / category bands) still offers the toggle because
    // there are drillable services to expand.
    vi.useFakeTimers();
    const SOURCE = `system Shop {
  service A { label "A" domain Da { usecase U } }
  service B { label "B" domain Db { usecase V } }
  service C { label "C" domain Dc { usecase W } }
  service D { label "D" domain Dd { usecase X } }
}`;
    const fs = makeFs(SOURCE);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Overview: nothing expanded, no frames/bands, but drillable services exist.
    expect(result.current.groupIds).toEqual([]);
    expect(result.current.expandedContainers.size).toBe(0);
    expect(result.current.anyCollapsible).toBe(true);
    expect(result.current.allCollapsed).toBe(true); // → toggle shows "Expand all"

    // Expand all → every service opens in place; the soft overload hint trips.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect([...result.current.expandedContainers].sort()).toEqual(["A", "B", "C", "D"]);
    expect(result.current.svg).toContain('data-node-id="Da"');
    expect(result.current.svg).toContain('data-node-id="Db"');
    expect(result.current.svg).toContain('data-node-id="Dc"');
    expect(result.current.svg).toContain('data-node-id="Dd"');
    expect(result.current.expansionOverload).toBe(true); // 4 >= threshold
    expect(result.current.allCollapsed).toBe(false);

    // Collapse all → one click back to the scoped-glance overview.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.expandedContainers.size).toBe(0);
    expect(result.current.allCollapsed).toBe(true);
    expect(result.current.svg).not.toContain('data-node-id="Da"');
    expect(result.current.svg).toContain('data-node-id="A"');
    vi.useRealTimers();
  });

  it("counts no service as open on a canvas of several systems (#4096)", async () => {
    vi.useFakeTimers();
    const services = ["A", "B", "C", "D"].map((id) => `service ${id} { domain D${id} {} }`);
    const SHOP = `system Shop { ${services.join(" ")} }`;
    const fs = makeFs(SHOP);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.expansionOverload).toBe(true);

    const edit = async (source: string) => {
      await fs.writeFile(ENTRY, source);
      act(() => result.current.recompile());
      await act(() => vi.advanceTimersByTimeAsync(300));
    };
    await edit(`${SHOP}\nsystem Admin { service Console {} }`);
    expect(result.current.svg).toContain('data-node-id="A"');
    expect(result.current.anyCollapsible).toBe(false);
    expect(result.current.expansionOverload).toBe(false);

    // With a band to fold, folding it is all there is to collapse.
    await edit(`${SHOP}\nsystem Admin { service Mail [external] {} }`);
    expect(result.current.allCollapsed).toBe(false);
    act(() => result.current.toggleCategory("external"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(true);
    // Expand all opens the band, and forgets no service it cannot open here.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(false);

    await edit(SHOP);
    expect(result.current.svg).toContain('data-node-id="DA"');
    expect(result.current.expansionOverload).toBe(true);
    vi.useRealTimers();
  });

  it("Expand all does not expand services under Group by: team (#1955)", async () => {
    // In-place expansion is suppressed under Group-by team (no `data-expand-node`
    // is emitted), so the service set is empty and Expand all only unfolds the
    // team frames — services are never expanded. Scope is renderer-gated, not
    // branched on `groupBy` in the app (TPL-1094).
    vi.useFakeTimers();
    const SOURCE = `system Shop {
  service Billing { label "Billing" domain Db { usecase U } }
  service Search { label "Search" domain Ds { usecase V } }
}
organization Org {
  team "payments" { owns Billing }
  team "catalog" { owns Search }
}`;
    const fs = makeFs(SOURCE);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Un-grouped, the two services are drillable.
    expect(result.current.svg).toContain('data-expand-node="Billing"');

    // Group by: team suppresses in-place expansion controls entirely.
    act(() => result.current.setGroupBy("team"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.svg).not.toContain("data-expand-node=");

    // Collapse all folds the team frames, then Expand all reopens them — but no
    // service is expanded in place (the service set is empty under team).
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(true);
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.expandedContainers.size).toBe(0);
    vi.useRealTimers();
  });

  it("with a layer band present, Expand all is reached from the collapsed state — two clicks (#1955)", async () => {
    // The overloaded toggle is binary (fully collapsed ⇄ fully expanded), so its
    // label follows `allCollapsed`. A model with a store renders an infra band
    // that starts expanded, so at mount allCollapsed=false and the toggle reads
    // "Collapse all". Expanding every service therefore takes two clicks:
    // Collapse all (fold the band) → Expand all (unfold + expand services). This
    // is the accepted Option-3 tradeoff (#1955 / design doc); the test locks it.
    vi.useFakeTimers();
    const SOURCE = `system Shop {
  service A { label "A" domain Da { usecase U } }
  service B { label "B" domain Db { usecase V } }
  database ShopDB { table Orders { label "Orders" } }
}`;
    const fs = makeFs(SOURCE);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // The infra band is present and expanded → not yet the overview.
    expect(result.current.svg).toContain('data-collapse-category="infra"');
    expect(result.current.svg).toContain('data-expand-node="A"');
    expect(result.current.allCollapsed).toBe(false); // → toggle reads "Collapse all"

    // First click (Collapse all) folds the band and clears expansions — it does
    // NOT expand services; it only reaches the overview.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(true);
    expect(result.current.expandedContainers.size).toBe(0);

    // Second click (now "Expand all") unfolds the band and expands every service.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect([...result.current.expandedContainers].sort()).toEqual(["A", "B"]);
    expect(result.current.svg).toContain('data-node-id="Da"');
    expect(result.current.svg).toContain('data-node-id="Db"');
    vi.useRealTimers();
  });

  it("collapse-all folds external/infra categories too, not just team frames (#1872)", async () => {
    // "Collapse all" spans both collapse axes so its label is honest: team
    // frames (#1858) AND the external/infra category bands (#1821). The two
    // per-axis states stay separate; the bulk toggle drives both.
    vi.useFakeTimers();
    const SOURCE_TEAMS_AND_CATEGORIES = `system Shop {
  service Billing { label "Billing" }
  service ExtApi [external] { label "Ext API" }
  database ShopDB { table Orders { label "Orders" } }
}
organization Org {
  team "payments" { owns Billing }
}`;
    const fs = makeFs(SOURCE_TEAMS_AND_CATEGORIES);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    act(() => result.current.setGroupBy("team"));
    await act(() => vi.advanceTimersByTimeAsync(300));
    // A team frame plus both category bands are present and expanded.
    expect(result.current.groupIds).toEqual([core.teamKey(["Org", "payments"])]);
    expect(result.current.svg).toContain('data-collapse-category="external"');
    expect(result.current.svg).toContain('data-collapse-category="infra"');
    expect(result.current.collapsedCategories.size).toBe(0);

    // Collapse all → the team AND both categories fold; the toggle flips only
    // when every collapsible thing is folded.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(true);
    expect([...result.current.collapsedCategories].sort()).toEqual(["external", "infra"]);
    expect(result.current.svg).toContain(`data-node-id="${frameId("payments", true)}"`);
    // Category members are dropped when their band is collapsed (#1821).
    expect(result.current.svg).not.toContain('data-node-id="ExtApi"');

    // Expand all → both axes reopen.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(false);
    expect(result.current.collapsedCategories.size).toBe(0);
    expect(result.current.svg).toContain('data-node-id="ExtApi"');
    vi.useRealTimers();
  });

  it("collapse-all works in an un-grouped view with only external/infra categories (#1872)", async () => {
    // No organization → Group by stays "none" and there are no team frames, but
    // the external/infra category bands are still collapsible. `anyCollapsible`
    // is true (so the toolbar button shows), and collapse-all folds the
    // categories with no groups involved.
    vi.useFakeTimers();
    const SOURCE_CATEGORIES_ONLY = `system Shop {
  service Web { label "Web" }
  service ExtApi [external] { label "Ext API" }
  database ShopDB { table Orders { label "Orders" } }
}`;
    const fs = makeFs(SOURCE_CATEGORIES_ONLY);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Un-grouped, but categories make it collapsible.
    expect(result.current.groupBy).toBe("none");
    expect(result.current.groupIds).toEqual([]);
    expect(result.current.anyCollapsible).toBe(true);
    expect(result.current.allCollapsed).toBe(false);
    expect(result.current.svg).toContain('data-node-id="ExtApi"');

    // Collapse all → categories fold (no groups touched), toggle flips.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(true);
    expect([...result.current.collapsedCategories].sort()).toEqual(["external", "infra"]);
    expect(result.current.svg).not.toContain('data-node-id="ExtApi"');

    // Expand all restores.
    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.allCollapsed).toBe(false);
    expect(result.current.collapsedCategories.size).toBe(0);
    expect(result.current.svg).toContain('data-node-id="ExtApi"');
    vi.useRealTimers();
  });

  it("decodes XML-escaped group ids so collapse-all matches special-char team ids (#1872)", async () => {
    // The renderer escapes `data-collapse-group` values; a team id with `&`
    // (e.g. "R&D") is stamped as `R&amp;D`. `groupIds` must decode it back so
    // collapse-all pushes the real id the core folds on — otherwise the
    // group is silently never collapsed and `allCollapsed` never flips.
    vi.useFakeTimers();
    const SOURCE_AMP_TEAM = `system Shop {
  service Billing { label "Billing" }
  service Search { label "Search" }
}
organization Org {
  team "R&D" { owns Billing }
  team "catalog" { owns Search }
}`;
    const fs = makeFs(SOURCE_AMP_TEAM);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    act(() => result.current.setGroupBy("team"));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // The raw id (not the escaped `R&amp;D`) is exposed.
    expect(result.current.groupIds).toContain(core.teamKey(["Org", "R&D"]));

    act(() => result.current.onCollapseAllToggle());
    await act(() => vi.advanceTimersByTimeAsync(300));
    // Every team — including "R&D" — is folded, so the toggle flips.
    expect(result.current.allCollapsed).toBe(true);
    expect(result.current.svg).toContain(`data-node-id="${frameId("R&D", true)}"`);
    expect(result.current.svg).not.toContain('data-node-id="Billing"');
    vi.useRealTimers();
  });

  it("hasOrgDiagram tracks the source's organization blocks (Issue #923)", async () => {
    vi.useFakeTimers();
    // Start with a source that has an organization block. After the editor is
    // edited to a source without one, hasOrgDiagram must flip to false in the
    // SAME tick that the system result settles. Without this single source of
    // truth, the org auto-switch (useAutoSwitchView) would race a stale orgCompile result and
    // wrongly switch tabs.
    const SOURCE_WITH_ORG = `system Sys {
  service Svc { label "Svc" }
}
organization Acme {
  team Backend { label "Backend" }
}`;
    const SOURCE_WITHOUT_ORG = `service Svc { label "Svc" }`;
    const fs = makeFs(SOURCE_WITH_ORG);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.hasOrgDiagram).toBe(true);

    await act(async () => {
      await fs.writeFile(ENTRY, SOURCE_WITHOUT_ORG);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.hasOrgDiagram).toBe(false);
    vi.useRealTimers();
  });

  it("source changes are debounced by 300ms", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_A);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    const svgA = result.current.svg;
    expect(svgA).toContain("FrontendA");

    await act(async () => {
      await fs.writeFile(ENTRY, SOURCE_B);
      result.current.recompile();
    });

    // Not yet updated — still showing previous SVG
    expect(result.current.svg).toBe(svgA);

    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.svg).toContain("BackendB");
    vi.useRealTimers();
  });

  it("retains previous valid svg when updated source has errors", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_A);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    const validSvg = result.current.svg;

    await act(async () => {
      await fs.writeFile(ENTRY, INVALID_SOURCE);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.svg).toBe(validSvg);
    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(true);
    vi.useRealTimers();
  });

  it("clears diagnostics when errors are fixed and SVG reverts to same last-valid content", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_A);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.svg).toContain("FrontendA");
    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(false);

    // Introduce an error
    await act(async () => {
      await fs.writeFile(ENTRY, INVALID_SOURCE);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(true);

    // Fix the error by reverting to the exact same source — SVG will be identical to lastValidSvg
    await act(async () => {
      await fs.writeFile(ENTRY, SOURCE_A);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Diagnostics must be cleared even though SVG bytes didn't change
    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(false);
    expect(result.current.svg).toContain("FrontendA");
    vi.useRealTimers();
  });

  it("clears a warning after the source is fixed even when SVG topology is identical", async () => {
    vi.useFakeTimers();
    // Phase 4 introduced an `unresolved-handles` warning. The bug fixed by
    // Issue #891: when the user repairs the typo, the rendered SVG topology
    // is the same as the broken version (both render the same nodes /
    // edges), so the previous svg-only equality check would short-circuit
    // setState and leave the stale warning visible.
    const WITH_TYPO = `system S {
  client WebApp [web] { handles Ordr }
  service Backend { domain Order {} }
  WebApp -> Backend
}`;
    const FIXED = `system S {
  client WebApp [web] { handles Order }
  service Backend { domain Order {} }
  WebApp -> Backend
}`;
    const fs = makeFs(WITH_TYPO);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.warnings.some((w) => w.kind === "unresolved-handles")).toBe(true);

    await act(async () => {
      await fs.writeFile(ENTRY, FIXED);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.warnings.some((w) => w.kind === "unresolved-handles")).toBe(false);
    vi.useRealTimers();
  });

  it("surfaces a new warning when one is introduced after a clean compile", async () => {
    vi.useFakeTimers();
    const CLEAN = `system S {
  client WebApp [web] { handles Order }
  service Backend { domain Order {} }
  WebApp -> Backend
}`;
    const WITH_TYPO = `system S {
  client WebApp [web] { handles Ordr }
  service Backend { domain Order {} }
  WebApp -> Backend
}`;
    const fs = makeFs(CLEAN);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.warnings.some((w) => w.kind === "unresolved-handles")).toBe(false);

    await act(async () => {
      await fs.writeFile(ENTRY, WITH_TYPO);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.warnings.some((w) => w.kind === "unresolved-handles")).toBe(true);
    vi.useRealTimers();
  });

  it("skips setState when recompile produces the same SVG", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_A);

    let renderCount = 0;
    const { result } = renderHook(() => {
      renderCount++;
      return useSystemView(ENTRY, fs, []);
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    const svgAfterFirstCompile = result.current.svg;
    expect(svgAfterFirstCompile).not.toBe("");

    // Recompile without changing the source — SVG should be identical
    const renderCountBefore = renderCount;
    await act(async () => {
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    // SVG is still the same — no unnecessary re-render from compile result
    expect(result.current.svg).toBe(svgAfterFirstCompile);
    // Only 1 re-render from recompile()'s setState, not 2 (compile result setState is skipped)
    expect(renderCount - renderCountBefore).toBe(1);
    vi.useRealTimers();
  });

  it("shows empty svg when navigating to a different viewPath while errors exist", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_A);
    // Compile at root viewPath first to establish a lastValidSvg
    const { result, rerender } = renderHook(
      ({ vp }: { vp: string[] }) => useSystemView(ENTRY, fs, vp),
      { initialProps: { vp: [] as string[] } },
    );
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.svg).toContain("FrontendA");

    // Introduce an error while still at viewPath=[]
    await act(async () => {
      await fs.writeFile(ENTRY, INVALID_SOURCE);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));
    // Still at viewPath=[] — last valid SVG for this path is shown
    expect(result.current.svg).not.toBe("");
    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(true);

    // Navigate to a different viewPath (simulate drilling down) while errors remain
    rerender({ vp: ["SomeService"] });
    await act(() => vi.advanceTimersByTimeAsync(300));

    // No valid SVG has ever been compiled for viewPath=["SomeService"], so svg should be ""
    expect(result.current.svg).toBe("");
    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(true);
    vi.useRealTimers();
  });

  it("restores diagram after transitioning from semantic error (duplicate node id) back to valid", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_A);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.svg).not.toBe("");
    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(false);

    // Step 1: introduce semantic error (duplicate service ID)
    await act(async () => {
      await fs.writeFile(ENTRY, SOURCE_DUPLICATE_NODE_ID);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(true);

    // Step 2: fix the error — revert to valid content
    await act(async () => {
      await fs.writeFile(ENTRY, SOURCE_B);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Diagram should show and no errors should remain
    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(false);
    expect(result.current.svg).not.toBe("");
    expect(result.current.svg).toContain("BackendB");
    vi.useRealTimers();
  });

  it("clears diagnostics when compile exception is resolved", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SOURCE_A);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.svg).toContain("FrontendA");

    // Simulate a compile-time exception via the catch block
    const spy = vi.spyOn(core, "compileProject").mockRejectedValueOnce(new Error("render crash"));
    await act(async () => {
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(true);
    spy.mockRestore();

    // Fix: next compile succeeds — diagnostics must clear even though SVG is identical to lastValidSvg
    await act(async () => {
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(result.current.diagnostics.some((d) => d.severity === "error")).toBe(false);
    expect(result.current.svg).toContain("FrontendA");
    vi.useRealTimers();
  });

  // TPL-1032 checklist item 5 — cross-surface timing alignment.
  // After one source edit + one recompile cycle, every surface derived
  // from the source must reflect the new shape in the same React tick:
  // none of `svg`, `warnings`, `nodeMetadata`, `systems`, `hasOrgDiagram`
  // is allowed to stay on the old value. Generalizes #891 (warnings-only)
  // to every surface the publish path feeds.
  //
  // If a future refactor splits the single `setState({...})` in
  // useSystemView's compile callback into multiple effects (or drops one
  // field from the payload), the assertion against that surface fails on
  // the very same recompile that updates the others — surfacing the skew
  // before users see a half-stale UI.
  it("publishes svg / warnings / nodeMetadata / systems / hasOrgDiagram together in one recompile (TPL-1032 item 5)", async () => {
    vi.useFakeTimers();

    // BEFORE: a clean system with one service, no warnings, no
    // organization block.
    const BEFORE = `system Shop {
  service Catalog { label "Catalog" }
}`;
    // AFTER: same file path, but every observed surface should change in
    // one go — new service node (svg + nodeMetadata + systems), typo'd
    // handles ref (warnings), new organization block (hasOrgDiagram).
    const AFTER = `system Shop {
  service Catalog { label "Catalog" }
  client WebApp [web] { handles Ordr }
  WebApp -> Catalog
}
organization Acme {
  team Backend { label "Backend" }
}`;

    const fs = makeFs(BEFORE);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));

    // Sanity: BEFORE shape on every surface
    expect(result.current.svg).toContain("Catalog");
    expect(result.current.svg).not.toContain("WebApp");
    expect(result.current.warnings.some((w) => w.kind === "unresolved-handles")).toBe(false);
    expect(result.current.nodeMetadata.has("WebApp")).toBe(false);
    expect(result.current.hasOrgDiagram).toBe(false);

    // Single source edit, single recompile.
    await act(async () => {
      await fs.writeFile(ENTRY, AFTER);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    // AFTER shape must be reflected on EVERY surface — not just one of them.
    // If a future change publishes one field on a separate tick / drops it,
    // the corresponding assertion below catches the skew.
    expect(result.current.svg).toContain("WebApp");
    expect(result.current.warnings.some((w) => w.kind === "unresolved-handles")).toBe(true);
    expect(result.current.nodeMetadata.has("WebApp")).toBe(true);
    expect(result.current.systems.some((s) => s.id === "Shop")).toBe(true);
    expect(result.current.hasOrgDiagram).toBe(true);

    vi.useRealTimers();
  });

  // #4289: the tab switch must not read the last entry's flags as this one's.
  it("keeps naming the entry its model came from when the next one cannot compile", async () => {
    vi.useFakeTimers();
    const OTHER = "/project/other.krs";
    const fs = makeFs("organization Acme { team Backend {} }");
    fs.writeFile(OTHER, SOURCE_A);
    const { result, rerender } = renderHook(({ entry }) => useSystemView(entry, fs, []), {
      initialProps: { entry: ENTRY },
    });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current).toMatchObject({ hasOrgDiagram: true, compiledEntryPath: ENTRY });

    const spy = vi.spyOn(core, "compileProject").mockRejectedValueOnce(new Error("render crash"));
    rerender({ entry: OTHER });
    await act(() => vi.advanceTimersByTimeAsync(300));
    spy.mockRestore();
    expect(result.current).toMatchObject({
      hasOrgDiagram: true,
      compiledEntryPath: ENTRY,
      settledEntryPath: OTHER,
    });
    vi.useRealTimers();
  });

  // Each edit leaves the drawing, the warnings and the metadata as they were, so
  // only the published model can tell the two apart (#4314).
  const SHOP = "system Shop { service A { domain D { usecase U {} } } service B {} }\n";
  it.each([
    ["organizations", "", "organization A { team T { member x {} } }"],
    ["an empty deploy block", "", "deploy Prod {}"],
    ["a boundary", SHOP, `${SHOP}boundary c { contains A }`],
    ["a facet", SHOP, `${SHOP}facet pii { label "Personal data" }`],
    ["a usecase below the open level", SHOP, SHOP.replace("U {}", "U {} usecase V {}")],
  ])("publishes %s when it is added and when it is removed", async (_name, without, withIt) => {
    vi.useFakeTimers();
    const modelOf = (view: ReturnType<typeof useSystemView>) => ({
      hasDeployDiagram: view.hasDeployDiagram,
      hasOrgDiagram: view.hasOrgDiagram,
      hasBoundaries: view.hasBoundaries,
      facets: view.facets,
      facetOverview: view.facetOverview,
      systems: view.systems,
      nodeFileIndex: [...view.nodeFileIndex],
    });
    const freshModel = async (source: string) => {
      const freshFs = makeFs(source);
      const { result, unmount } = renderHook(() => useSystemView(ENTRY, freshFs, []));
      await act(() => vi.advanceTimersByTimeAsync(300));
      const model = modelOf(result.current);
      unmount();
      return model;
    };
    const fs = makeFs(without);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    const drawn = result.current.svg;
    for (const source of [withIt, without]) {
      const expected = await freshModel(source);
      expect(modelOf(result.current)).not.toEqual(expected);
      await act(async () => {
        await fs.writeFile(ENTRY, source);
        result.current.recompile();
      });
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(result.current.svg).toBe(drawn);
      expect(modelOf(result.current)).toEqual(expected);
    }
    vi.useRealTimers();
  });

  it("keeps the published model when an edit only moves it down a line", async () => {
    vi.useFakeTimers();
    const fs = makeFs(SHOP);
    const { result } = renderHook(() => useSystemView(ENTRY, fs, []));
    await act(() => vi.advanceTimersByTimeAsync(300));
    const { systems } = result.current;
    await act(async () => {
      await fs.writeFile(ENTRY, `\n${SHOP}`);
      result.current.recompile();
    });
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.systems).toBe(systems);
    vi.useRealTimers();
  });

  // #3179: the diagnostics panel reads a new entry as a model being opened.
  it("settles on the new entry even when it compiles to the same view, or fails to", async () => {
    vi.useFakeTimers();
    const OTHER = "/project/other.krs";
    const BROKEN = "/project/broken.krs";
    const fs = makeFs(SOURCE_A);
    fs.writeFile(OTHER, SOURCE_A);
    fs.writeFile(BROKEN, INVALID_SOURCE);
    const { result, rerender } = renderHook(({ entry }) => useSystemView(entry, fs, []), {
      initialProps: { entry: ENTRY },
    });
    expect(result.current.settledEntryPath).toBeNull();
    for (const entry of [ENTRY, OTHER, BROKEN]) {
      rerender({ entry });
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(result.current.settledEntryPath).toBe(entry);
    }
    vi.useRealTimers();
  });

  // The cards of a compare tell a top-level node from a system of either side, so
  // the maps the details, the Outline and the jumps read must spell it alike.
  it("keys the model as the cards of a compare whose other side has a system of the id (#4357)", async () => {
    vi.useFakeTimers();
    const service = `service Web { domain A { description "dom" } }`;
    const fs = makeFs(service);
    await fs.writeFile("/project/before.krs", `system Web { service A {} }\n${service}`);
    const { result } = renderHook(() =>
      useSystemView(ENTRY, fs, ["__unassigned__", "Web"], "shape", "/project/before.krs"),
    );
    await act(() => vi.advanceTimersByTimeAsync(300));

    const { svg, nodeMetadataByPath, nodeFileIndexByPath, systems } = result.current;
    expect(svg).toContain('data-node-path="__unassigned__.Web.A"');
    expect(nodeMetadataByPath.get("__unassigned__.Web.A")?.description).toBe("dom");
    expect(nodeFileIndexByPath.has("__unassigned__.Web.A")).toBe(true);
    expect(core.modelPathAmong(systems, ["__unassigned__", "Web", "A"])).toHaveLength(3);
    vi.useRealTimers();
  });

  it("names the level of the svg, also where two levels draw the same, and keeps it when a compile throws (#3083)", async () => {
    vi.useFakeTimers();
    const fs = makeFs("system S { service A {} service B {} }");
    const { result, rerender } = renderHook(({ id }) => useSystemView(ENTRY, fs, ["S", id]), {
      initialProps: { id: "A" },
    });
    const settle = async (id: string) => {
      rerender({ id });
      await act(() => vi.advanceTimersByTimeAsync(300));
      return result.current.svgViewPath;
    };
    expect(await settle("A")).toEqual(["S", "A"]);
    expect(await settle("B")).toEqual(["S", "B"]);
    const spy = vi.spyOn(core, "compileProject").mockRejectedValueOnce(new Error("crash"));
    expect(await settle("A")).toEqual(["S", "B"]);
    spy.mockRestore();
    vi.useRealTimers();
  });
});
