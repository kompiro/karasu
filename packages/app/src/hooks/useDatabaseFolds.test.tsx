// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";
import { useSystemView } from "./useSystemView.js";
import { requestReveal } from "../state/preview-reveal.js";
import { useUnfoldForReveal } from "./useUnfoldForReveal.js";
import { useUnfoldHighlighted } from "./useUnfoldHighlighted.js";

// A `database` canvas with many lines opens folded, and the reader's folds are kept (#4540).

const ENTRY = "/project/index.krs";
const BEFORE = "/project/before.krs";
const STYLE = "/project/index.krs.style";
const DB = ["Shop", "Db"];
const TABLES = Array.from({ length: 12 }, (_, i) => `t${i}`);

/** Twelve tables in four boundaries and three domains, with `lines` lines. */
function model(lines: number, extra = ""): string {
  const pairs = TABLES.flatMap((from) =>
    TABLES.filter((to) => to !== from).map((to) => [from, to]),
  );
  const dealt = (count: number, i: number) => TABLES.filter((_, t) => t % count === i);
  return `@import "./index.krs.style"
system Shop {
  database Db {
    ${TABLES.map((t) => `table ${t} {}`).join("\n")}
    ${pairs
      .slice(0, lines)
      .map(([from, to]) => `${from} -> ${to}`)
      .join("\n")}
    ${[0, 1, 2, 3]
      .map(
        (i) =>
          `boundary b${i} {\n${dealt(4, i)
            .map((t) => `contains ${t}`)
            .join("\n")}\n}`,
      )
      .join("\n")}
    ${extra}
  }
  service App {
    ${[0, 1, 2]
      .map(
        (i) =>
          `domain D${i} {\n${dealt(3, i)
            .map((t) => `entity E${t} { table Db.${t} }`)
            .join("\n")}\n}`,
      )
      .join("\n")}
  }
  App -> Db
}
organization Org { team Ops { owns App } }
`;
}

const cardsIn = (svg: string) =>
  [...svg.matchAll(/data-node-id="(t\d+)"/g)].map((match) => match[1]).sort();
const groupsIn = (svg: string) =>
  [...svg.matchAll(/class="krs-group-stub" data-collapse-group="([^"]+)"/g)].map((m) =>
    m[1].replaceAll("&quot;", '"'),
  );

const settle = () => act(() => vi.advanceTimersByTimeAsync(300));

interface Shown {
  path?: string[];
  compareWith?: string | null;
  opening?: number;
  comparison?: unknown;
  entry?: string;
  highlight?: { id: string; path: string | null } | null;
}

async function show(source: string, first: Shown = {}) {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile(STYLE, "");
  await fs.writeFile(ENTRY, source);
  const dispatch = vi.fn<(action: AppAction) => void>();
  const svgRef = { current: document.createElement("div") };
  const hook = renderHook(
    ({
      path = DB,
      compareWith = null,
      opening = 0,
      highlight = null,
      comparison = null,
      entry = ENTRY,
    }: Shown) => {
      const view = useSystemView(
        entry,
        fs,
        path,
        "shape",
        compareWith,
        null,
        undefined,
        opening,
        comparison,
      );
      useUnfoldHighlighted({
        nodeId: highlight?.id ?? null,
        nodePath: highlight?.path ?? null,
        folds: view.folds,
        isShown: true,
        dispatch,
      });
      useUnfoldForReveal({
        svgRef,
        svg: view.svg,
        svgViewPath: view.svgViewPath,
        folds: view.folds,
      });
      return view;
    },
    { initialProps: first },
  );
  const view = () => hook.result.current;
  await settle();
  return {
    view,
    dispatch,
    /** Hands over what is open now, before it is compiled. */
    open: (next: Shown) => hook.rerender(next),
    go: async (next: Shown) => {
      hook.rerender(next);
      await settle();
    },
    edit: async (path: string, text: string) => {
      await fs.writeFile(path, text);
      act(() => view().recompile());
      await settle();
    },
    press: async (action: () => void) => {
      act(action);
      await settle();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  requestReveal(null);
  vi.useRealTimers();
});

describe("a database canvas in the app (#4540)", () => {
  it("opens with every table at 60 lines, and folded at 61", async () => {
    const few = await show(model(60));
    expect(cardsIn(few.view().svg)).toHaveLength(12);
    expect(few.view().groupBy).toBe("none");
    cleanup();
    const many = await show(model(61));
    expect(cardsIn(many.view().svg)).toEqual([]);
    expect(many.view()).toMatchObject({ groupBy: "boundary", allCollapsed: true });
  });

  it("keeps an opened group while the reader goes to another level and back", async () => {
    const page = await show(model(80));
    const [group] = groupsIn(page.view().svg);
    await page.press(() => page.view().toggleGroup(group));
    const opened = cardsIn(page.view().svg);
    expect(opened).toHaveLength(3);
    await page.go({ path: ["Shop"] });
    expect(page.view()).toMatchObject({ groupBy: "none", hasDomainAxis: false });
    await page.go({});
    expect(cardsIn(page.view().svg)).toEqual(opened);
    // The file opened again starts over.
    await page.go({ opening: 1 });
    expect(cardsIn(page.view().svg)).toEqual([]);
  });

  it("opens and folds all, and folds one again", async () => {
    const page = await show(model(80));
    const groups = groupsIn(page.view().svg);
    await page.press(() => page.view().onCollapseAllToggle());
    expect(cardsIn(page.view().svg)).toHaveLength(12);
    expect(page.view().allCollapsed).toBe(false);
    await page.press(() => page.view().toggleGroup(groups[0]));
    expect(cardsIn(page.view().svg)).toHaveLength(9);
    await page.press(() => page.view().onCollapseAllToggle());
    expect(cardsIn(page.view().svg)).toEqual([]);
  });

  it("keeps what was opened by one axis while another is taken", async () => {
    const page = await show(model(80));
    const [first] = groupsIn(page.view().svg);
    await page.press(() => page.view().toggleGroup(first));
    await page.press(() => page.view().setGroupBy("domain"));
    expect(cardsIn(page.view().svg)).toEqual([]);
    await page.press(() => page.view().onCollapseAllToggle());
    expect(cardsIn(page.view().svg)).toHaveLength(12);
    await page.press(() => page.view().setGroupBy("boundary"));
    expect(cardsIn(page.view().svg)).toHaveLength(3);
    await page.press(() => page.view().setGroupBy("domain"));
    expect(cardsIn(page.view().svg)).toHaveLength(12);
  });

  it("takes no press on a group while another axis is not drawn yet", async () => {
    const page = await show(model(80));
    const [group] = groupsIn(page.view().svg);
    act(() => page.view().setGroupBy("domain"));
    act(() => page.view().onCollapseAllToggle());
    act(() => page.view().toggleGroup(group));
    await settle();
    expect(groupsIn(page.view().svg)).toHaveLength(3);
    await page.press(() => page.view().setGroupBy("boundary"));
    expect(groupsIn(page.view().svg)).toHaveLength(4);
  });

  it("takes a second press before the first is drawn", async () => {
    const page = await show(model(80));
    const [first, second] = groupsIn(page.view().svg);
    act(() => page.view().toggleGroup(first));
    act(() => page.view().toggleGroup(second));
    await settle();
    expect(groupsIn(page.view().svg)).toHaveLength(2);
  });

  it("takes no press on the picture of the file before", async () => {
    const page = await show(model(80));
    await page.edit(BEFORE, model(80));
    const [group] = groupsIn(page.view().svg);
    page.open({ entry: BEFORE, opening: 1 });
    act(() => page.view().toggleGroup(group));
    act(() => page.view().setGroupBy("domain"));
    act(() => page.view().onCollapseAllToggle());
    await settle();
    expect(page.view()).toMatchObject({ groupBy: "boundary", modelGroupBy: "none" });
    expect(groupsIn(page.view().svg)).toHaveLength(4);
  });

  it("takes no press on its groups while another level is not drawn yet", async () => {
    const page = await show(model(80), { path: ["Shop"] });
    await page.press(() => page.view().toggleExpand("App"));
    await page.go({});
    page.open({ path: ["Shop"] });
    act(() => page.view().onCollapseAllToggle());
    await settle();
    expect([...page.view().expandedContainers]).toEqual(["App"]);
  });

  it("keeps the axis chosen here to this canvas", async () => {
    const page = await show(model(80));
    await page.press(() => page.view().setGroupBy("domain"));
    expect(page.view()).toMatchObject({ groupBy: "domain", modelGroupBy: "none" });
    expect(groupsIn(page.view().svg)).toHaveLength(3);
    await page.press(() => page.view().setGroupBy("none"));
    expect(cardsIn(page.view().svg)).toHaveLength(12);
    await page.go({ path: [] });
    expect(page.view().groupBy).toBe("none");
  });

  it("frames the boundaries chosen at the root, folding nothing, at 60 lines", async () => {
    const page = await show(model(60), { path: [] });
    await page.press(() => page.view().setGroupBy("boundary"));
    await page.go({});
    expect(page.view()).toMatchObject({ groupBy: "boundary", allCollapsed: false });
    expect(cardsIn(page.view().svg)).toHaveLength(12);
    expect(page.view().svg).toContain("data-collapse-group");
  });

  it("folds no group that was not there when the reader folded all", async () => {
    const page = await show(model(20, "table Ext [external] {}\n"));
    await page.press(() => page.view().onCollapseAllToggle());
    expect(page.view().collapsedCategories.size).toBe(1);
    await page.go({ path: [] });
    await page.press(() => page.view().setGroupBy("boundary"));
    await page.go({ path: DB });
    expect(page.view().groupBy).toBe("boundary");
    expect(cardsIn(page.view().svg)).toHaveLength(12);
  });

  it("does not take the team chosen at the root when it has more lines", async () => {
    const page = await show(model(80), { path: [] });
    await page.press(() => page.view().setGroupBy("team"));
    await page.go({});
    expect(page.view()).toMatchObject({ groupBy: "boundary", modelGroupBy: "team" });
  });

  it("does not fold what is on screen when an edit adds the 61st line", async () => {
    const page = await show(model(60));
    await page.edit(ENTRY, model(61));
    expect(cardsIn(page.view().svg)).toHaveLength(12);
    await page.go({ path: ["Shop"] });
    await page.go({});
    expect(cardsIn(page.view().svg)).toHaveLength(12);
    await page.go({ opening: 1 });
    expect(cardsIn(page.view().svg)).toEqual([]);
  });

  it("decides from the first picture without errors", async () => {
    const page = await show(model(20, "table"));
    await page.edit(ENTRY, model(80));
    expect(cardsIn(page.view().svg)).toEqual([]);
  });
});

describe("a highlighted table in a folded group (#4540)", () => {
  it.each([null, "Shop.Db.t5"])("opens its group alone, named by the path %s", async (path) => {
    const page = await show(model(80));
    await page.go({ highlight: { id: "t5", path } });
    await settle();
    expect(cardsIn(page.view().svg)).toEqual(["t1", "t5", "t9"]);
  });

  it("opens the group on a canvas that is reached with the highlight", async () => {
    const page = await show(model(80), { path: ["Shop"] });
    await page.go({ highlight: { id: "t5", path: "Shop.Db.t5" } });
    await settle();
    expect(cardsIn(page.view().svg)).toEqual(["t1", "t5", "t9"]);
  });

  it("leaves the group of a table that shares its id with the node named", async () => {
    const page = await show(model(80));
    await page.go({ highlight: { id: "t5", path: "Shop.Other.t5" } });
    await settle();
    expect(cardsIn(page.view().svg)).toEqual([]);
  });

  it("ends the highlight when the reader folds the group again", async () => {
    const highlight = { id: "t5", path: null };
    const page = await show(model(80));
    await page.go({ highlight });
    await settle();
    expect(page.dispatch).not.toHaveBeenCalled();
    await page.press(() => page.view().onCollapseAllToggle());
    expect(page.dispatch).toHaveBeenCalledWith({
      type: "SET_HIGHLIGHTED_NODE",
      nodeId: null,
    });
    expect(cardsIn(page.view().svg)).toEqual([]);
  });

  it("opens the group of the axis the reader takes next", async () => {
    const highlight = { id: "t5", path: null };
    const page = await show(model(80), { highlight });
    await page.press(() => page.view().setGroupBy("domain"));
    await settle();
    expect(cardsIn(page.view().svg)).toContain("t5");
    expect(groupsIn(page.view().svg)).toHaveLength(2);
    expect(page.dispatch).not.toHaveBeenCalled();
  });

  it("opens the group that only a compare had open, when the compare ends", async () => {
    const highlight = { id: "t0", path: null };
    const page = await show(model(80).replace("t0 -> t4\n", ""));
    await page.edit(BEFORE, model(80));
    await page.go({ compareWith: BEFORE });
    await page.go({ compareWith: BEFORE, highlight });
    expect(cardsIn(page.view().svg)).toContain("t0");
    await page.go({ highlight });
    await settle();
    expect(cardsIn(page.view().svg)).toContain("t0");
    expect(page.dispatch).not.toHaveBeenCalled();
  });

  it("waits for the picture of the file that is open now, at the same level", async () => {
    const page = await show(model(80));
    expect(page.view().folds.areDrawn).toBe(true);
    await page.edit(BEFORE, model(80));
    page.open({ entry: BEFORE, opening: 1 });
    expect(page.view().folds.areDrawn).toBe(false);
    await settle();
    expect(page.view().folds.areDrawn).toBe(true);
  });

  it("opens the group again after the highlight was on a node of another canvas", async () => {
    const page = await show(model(80), { highlight: { id: "t5", path: null } });
    await page.go({ highlight: { id: "App", path: "Shop/App" } });
    await page.press(() => page.view().onCollapseAllToggle());
    expect(cardsIn(page.view().svg)).toEqual([]);
    await page.go({ highlight: { id: "t5", path: null } });
    expect(cardsIn(page.view().svg)).toEqual(["t1", "t5", "t9"]);
    expect(page.dispatch).not.toHaveBeenCalled();
  });

  it("opens the group of a table that a document asks for", async () => {
    const page = await show(model(80));
    await page.press(() => page.view().folds.unfold("t5", null));
    expect(cardsIn(page.view().svg)).toEqual(["t1", "t5", "t9"]);
  });
});

describe("what hides a highlighted table, and no more (#4540)", () => {
  const withExternal = model(
    80,
    "table ext [external] {}\nt0 -> ext\nboundary c { contains ext\ncontains t5 }",
  );
  const has = (svg: string, id: string) => svg.includes(`data-node-id="${id}"`);

  it("keeps the axis of the picture on screen while the source has errors", async () => {
    const page = await show(model(80));
    await page.press(() => page.view().setGroupBy("domain"));
    const { svg } = page.view();
    await page.edit(ENTRY, `system Broken { capability {\n${model(80)}`);
    expect(page.view().svg).toBe(svg);
    expect(page.view().groupBy).toBe("domain");
    expect(page.view().hasDomainAxis).toBe(true);
    await page.press(() => page.view().setGroupBy("boundary"));
    expect(page.view().modelGroupBy).toBe("none");
  });

  it("waits for a picture without errors", async () => {
    const page = await show(model(80));
    const { svg } = page.view();
    await page.edit(ENTRY, model(80, "table"));
    await page.go({ highlight: { id: "t5", path: null } });
    expect(page.view().svg).toBe(svg);
    await page.edit(ENTRY, model(80));
    await settle();
    expect(cardsIn(page.view().svg)).toEqual(["t1", "t5", "t9"]);
  });

  it("opens the folded category of an external table too", async () => {
    const page = await show(withExternal);
    await page.press(() => page.view().onCollapseAllToggle());
    await page.press(() => page.view().toggleCategory("external"));
    expect(has(page.view().svg, "ext")).toBe(false);
    await page.go({ highlight: { id: "ext", path: null } });
    await settle();
    expect(has(page.view().svg, "ext")).toBe(true);
    expect(cardsIn(page.view().svg)).toHaveLength(12);
  });

  it("opens the folded category for a link of a document, which also lights the table", async () => {
    const page = await show(withExternal);
    await page.press(() => page.view().toggleCategory("external"));
    await act(async () => {
      requestReveal("ext", "Shop.Db.ext");
      await page.go({ highlight: { id: "ext", path: "Shop.Db.ext" } });
    });
    await settle();
    expect(has(page.view().svg, "ext")).toBe(true);
    expect(page.dispatch).not.toHaveBeenCalled();
  });

  it("opens one group of two, and leaves a category that does not hold the table", async () => {
    const page = await show(withExternal);
    await page.press(() => page.view().toggleCategory("external"));
    await page.go({ highlight: { id: "t5", path: null } });
    await settle();
    expect(cardsIn(page.view().svg)).toEqual(["t1", "t5", "t9"]);
    expect([...page.view().collapsedCategories]).toEqual(["external"]);
  });

  it("offers to expand all, whatever is expanded on the levels above", async () => {
    const page = await show(model(80), { path: ["Shop"] });
    for (const id of ["App", "b", "c", "d"]) await page.press(() => page.view().toggleExpand(id));
    expect(page.view().expansionOverload).toBe(true);
    await page.go({});
    expect(page.view().expansionOverload).toBe(false);
    expect(page.view().allCollapsed).toBe(true);
    await page.press(() => page.view().onCollapseAllToggle());
    expect(cardsIn(page.view().svg)).toHaveLength(12);
    expect(page.view().expandedContainers.size).toBe(4);
  });
});

describe("Export SVG of a database canvas (#4540)", () => {
  it("has every table, as after “Expand all”, and changes nothing on screen", async () => {
    const page = await show(model(80));
    const before = page.view();
    const exported = before.getExportSvg();
    expect(cardsIn(exported)).toHaveLength(12);
    expect(page.view()).toBe(before);
    await page.press(() => page.view().onCollapseAllToggle());
    expect(exported).toBe(page.view().svg);
  });

  it("has every table of a small database that the reader folded", async () => {
    const page = await show(model(20));
    await page.press(() => page.view().setGroupBy("boundary"));
    await page.press(() => page.view().onCollapseAllToggle());
    expect(cardsIn(page.view().svg)).toEqual([]);
    expect(cardsIn(page.view().getExportSvg())).toHaveLength(12);
  });

  it("has an edit that only a hidden table shows", async () => {
    const page = await show(model(80));
    const { svg } = page.view();
    await page.edit(STYLE, "#t5 { background-color: #123456; }");
    expect(page.view().svg).toBe(svg);
    expect(page.view().getExportSvg()).toContain("#123456");
  });

  it("is the picture on screen while the source has errors", async () => {
    const page = await show(model(80));
    await page.edit(ENTRY, model(80, "table"));
    const { diagnostics } = page.view();
    expect(diagnostics.some((d) => d.severity === "error")).toBe(true);
    const findings = [...diagnostics];
    expect(cardsIn(page.view().svg)).toEqual([]);
    expect(cardsIn(page.view().getExportSvg())).toHaveLength(12);
    expect(page.view().diagnostics).toEqual(findings);
  });

  it("keeps a team folded at the root as it is on screen", async () => {
    const page = await show(model(20), { path: [] });
    await page.press(() => page.view().setGroupBy("team"));
    await page.press(() => page.view().onCollapseAllToggle());
    expect(page.view().svg).toContain("data-collapsed");
    expect(page.view().getExportSvg()).toBe(page.view().svg);
  });
});

describe("a database canvas in compare mode (#4540)", () => {
  const withChange = model(80).replace("t0 -> t4\n", "");

  it("opens the group with the change, and is decided again on the way in and out", async () => {
    const page = await show(withChange);
    await page.edit(BEFORE, model(80));
    await page.go({ compareWith: BEFORE });
    expect(cardsIn(page.view().svg)).toEqual(["t0", "t4", "t8"]);
    const [other] = groupsIn(page.view().svg);
    await page.press(() => page.view().toggleGroup(other));
    expect(cardsIn(page.view().svg)).toHaveLength(6);
    // What the reader opened stays; what the compare opened does not.
    await page.go({});
    expect(cardsIn(page.view().svg)).toHaveLength(3);
    expect(cardsIn(page.view().svg)).not.toContain("t0");
  });

  it("decides again when the same path is compared with once more", async () => {
    const page = await show(model(80));
    await page.edit(BEFORE, model(80));
    await page.go({ compareWith: BEFORE, comparison: { paste: 1 } });
    expect(cardsIn(page.view().svg)).toEqual([]);
    await page.go({});
    await page.edit(ENTRY, withChange);
    expect(cardsIn(page.view().svg)).toEqual([]);
    await page.go({ compareWith: BEFORE, comparison: { paste: 2 } });
    expect(cardsIn(page.view().svg)).toEqual(["t0", "t4", "t8"]);
    // Another paste without leaving the compare.
    await page.edit(BEFORE, withChange.replace("t1 -> t5\n", ""));
    await page.go({ compareWith: BEFORE, comparison: { paste: 3 } });
    expect(cardsIn(page.view().svg)).toEqual(["t1", "t5", "t9"]);
  });

  it("keeps what the reader did when the sides are swapped", async () => {
    const page = await show(model(80));
    await page.edit(BEFORE, model(80));
    await page.go({ compareWith: BEFORE });
    await page.press(() => page.view().setGroupBy("domain"));
    await page.go({ entry: BEFORE, compareWith: ENTRY });
    expect(page.view().groupBy).toBe("domain");
  });

  it("exports an edit of the other side that only a hidden table shows", async () => {
    const page = await show(model(80));
    await page.edit(BEFORE, model(80));
    await page.go({ compareWith: BEFORE });
    const { svg } = page.view();
    await page.edit(BEFORE, model(80).replace("table t5 {}", 'table t5 { label "Old" }'));
    expect(page.view().svg).toBe(svg);
    expect(page.view().getExportSvg()).toContain('data-diff-state="changed"');
  });
});
