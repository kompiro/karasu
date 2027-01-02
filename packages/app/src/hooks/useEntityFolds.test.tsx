// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";
import { useSystemView } from "./useSystemView.js";
import { useEntityFoldsOnScreen } from "./useEntityFolds.js";

// An entity view with many foreign entities opens folded, and the reader's folds are kept (#4541).

const ENTRY = "/project/index.krs";
const BEFORE = "/project/before.krs";
const STYLE = "/project/index.krs.style";
const CORE = ["Shop", "App", "Core"];
const CALLERS = "ghost-band:above:Callers";
const TARGETS = "ghost-band:below:Targets";

const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => prefix + i);

/** `Core` with `Hub`, which `foreign - 6` entities of Callers refer to, and which refers to 6 of Targets. */
function model(foreign: number, extra = ""): string {
  return `@import "./index.krs.style"
system Shop {
  service App {
    domain Core {
      entity Hub {
        ${ids("T", 6)
          .map((t) => `Hub -> Targets.${t}`)
          .join("\n")}
      }
      ${extra}
    }
    domain Callers {
      ${ids("C", foreign - 6)
        .map((c) => `entity ${c} { ${c} -> Core.Hub }`)
        .join("\n")}
    }
    domain Targets { ${ids("T", 6)
      .map((t) => `entity ${t} {}`)
      .join("\n")} }
  }
}
`;
}

const foreignIn = (svg: string) =>
  [...svg.matchAll(/data-source-node-path="Shop\.App\.\w+\.(\w+)"/g)]
    .map((match) => match[1])
    .sort();
const foldedIn = (svg: string) =>
  [...svg.matchAll(/class="krs-group-stub" data-collapse-group="([^"]+)"/g)].map((m) => m[1]);

const settle = () => act(() => vi.advanceTimersByTimeAsync(300));

interface Shown {
  path?: string[];
  compareWith?: string | null;
  opening?: number;
  entry?: string;
  highlight?: { id: string; path: string | null } | null;
  /** Whether the entity view is on, and not the usecase view. */
  isShown?: boolean;
}

async function show(source: string, first: Shown = {}) {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile(STYLE, "");
  await fs.writeFile(ENTRY, source);
  const dispatch = vi.fn<(action: AppAction) => void>();
  const hook = renderHook(
    ({
      path = CORE,
      compareWith = null,
      opening = 0,
      entry = ENTRY,
      highlight = null,
      isShown = true,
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
        null,
      );
      useEntityFoldsOnScreen(
        {
          nodeId: highlight?.id ?? null,
          nodePath: highlight?.path ?? null,
          isShown,
          dispatch,
        },
        view.entityFolds,
      );
      return view;
    },
    { initialProps: first },
  );
  const view = () => hook.result.current;
  await settle();
  return {
    view,
    dispatch,
    svg: () => view().entityView?.svg ?? "",
    folds: () => view().entityFolds,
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
  vi.useRealTimers();
});

describe("an entity view in the app (#4541)", () => {
  it("opens with every foreign entity at 19, and folded at 20", async () => {
    const few = await show(model(19));
    expect(foreignIn(few.svg())).toHaveLength(19);
    expect(few.folds()).toMatchObject({ anyCollapsible: true, allCollapsed: false });
    cleanup();
    const many = await show(model(20));
    expect(foreignIn(many.svg())).toEqual([]);
    expect(foldedIn(many.svg()).sort()).toEqual([CALLERS, TARGETS]);
    expect(many.folds()).toMatchObject({ anyCollapsible: true, allCollapsed: true });
  });

  it("opens the pressed domain alone, and folds it again", async () => {
    const page = await show(model(20));
    await page.press(() => page.folds().toggleGroup(TARGETS));
    expect(foreignIn(page.svg())).toEqual(ids("T", 6));
    expect(foldedIn(page.svg())).toEqual([CALLERS]);
    await page.press(() => page.folds().toggleGroup(TARGETS));
    expect(foreignIn(page.svg())).toEqual([]);
  });

  it("opens and folds all", async () => {
    const page = await show(model(20));
    await page.press(() => page.folds().onCollapseAllToggle());
    expect(foreignIn(page.svg())).toHaveLength(20);
    expect(page.folds().allCollapsed).toBe(false);
    await page.press(() => page.folds().onCollapseAllToggle());
    expect(foreignIn(page.svg())).toEqual([]);
  });

  it("keeps an opened domain while the reader goes to another level and back", async () => {
    const page = await show(model(20));
    await page.press(() => page.folds().toggleGroup(TARGETS));
    await page.go({ path: ["Shop", "App"] });
    expect(page.folds().anyCollapsible).toBe(false);
    await page.go({});
    expect(foreignIn(page.svg())).toEqual(ids("T", 6));
    await page.go({ opening: 1 });
    expect(foreignIn(page.svg())).toEqual([]);
  });

  it("does not fold what is on screen when an edit adds the 20th entity", async () => {
    const page = await show(model(19));
    await page.edit(ENTRY, model(20));
    expect(foreignIn(page.svg())).toHaveLength(20);
    await page.go({ opening: 1 });
    expect(foreignIn(page.svg())).toEqual([]);
  });

  it("decides by the entities there are when the reader turns it on", async () => {
    const page = await show(model(19), { isShown: false });
    await page.edit(ENTRY, model(20));
    await page.go({});
    expect(foreignIn(page.svg())).toEqual([]);
    await page.edit(ENTRY, model(19));
    expect(foreignIn(page.svg())).toEqual([]);
  });

  it("decides by the entities there are on the way back to a level it was never on for", async () => {
    const page = await show(model(19), { isShown: false });
    page.open({ path: ["Shop", "App"], isShown: false });
    await settle();
    await page.edit(ENTRY, model(20));
    page.open({ isShown: true });
    await settle();
    expect(foldedIn(page.svg())).toEqual([CALLERS, TARGETS]);
  });

  it("takes no press while the source has errors, and keeps the picture", async () => {
    const page = await show(model(20));
    const drawn = page.svg();
    const usecases = page.view().svg;
    await page.edit(ENTRY, model(20, "entity"));
    await page.press(() => page.folds().toggleGroup(TARGETS));
    await page.press(() => page.folds().onCollapseAllToggle());
    expect(page.svg()).toBe(drawn);
    expect(page.view().svg).toBe(usecases);
    await page.edit(ENTRY, model(20));
    expect(page.svg()).toBe(drawn);
  });

  it("decides from the first picture without errors", async () => {
    const page = await show(model(19, "entity"));
    await page.edit(ENTRY, model(20));
    expect(foreignIn(page.svg())).toEqual([]);
  });

  it("decides again on the way into a compare and out, and keeps what the reader opened", async () => {
    const page = await show(model(19));
    await page.edit(BEFORE, model(19));
    await page.edit(ENTRY, model(20));
    expect(foldedIn(page.svg())).toEqual([]);
    await page.go({ compareWith: BEFORE });
    expect(foldedIn(page.svg())).toHaveLength(2);
    await page.press(() => page.folds().toggleGroup(TARGETS));
    await page.go({});
    expect(foreignIn(page.svg())).toEqual(ids("T", 6));
  });

  it("takes no press on the picture of the file or the level before", async () => {
    const page = await show(model(20));
    await page.edit(BEFORE, model(20));
    page.open({ entry: BEFORE, opening: 1 });
    act(() => page.folds().toggleGroup(TARGETS));
    act(() => page.folds().onCollapseAllToggle());
    await settle();
    expect(foldedIn(page.svg())).toHaveLength(2);
    page.open({ entry: BEFORE, opening: 1, path: ["Shop", "App", "Targets"] });
    act(() => page.folds().onCollapseAllToggle());
    await page.go({ entry: BEFORE, opening: 1 });
    expect(foldedIn(page.svg())).toHaveLength(2);
  });

  it("leaves the folds of the other drawings of the level alone", async () => {
    const page = await show(model(20));
    const { svg } = page.view();
    await page.press(() => page.folds().onCollapseAllToggle());
    expect(page.view().svg).toBe(svg);
    expect(page.view()).toMatchObject({ groupBy: "none" });
  });
});

describe("a highlighted entity in a folded domain (#4541)", () => {
  it("opens its domain alone", async () => {
    const page = await show(model(20));
    await page.go({ highlight: { id: "T3", path: "Shop.App.Targets.T3" } });
    await settle();
    expect(foreignIn(page.svg())).toEqual(ids("T", 6));
  });

  it("is found by the id a shared link has, when one foreign entity alone has it", async () => {
    const named = { type: "SET_HIGHLIGHTED_NODE", nodeId: "T3", nodePath: "Shop.App.Targets.T3" };
    const page = await show(model(20), { highlight: { id: "T3", path: null } });
    expect(page.dispatch.mock.calls).toEqual([[named]]);
    const own = await show(model(20, "entity T3 {}"), { highlight: { id: "T3", path: null } });
    expect(own.dispatch).not.toHaveBeenCalled();
    const twice = model(20).replace("entity C0 {", "entity T3 { T3 -> Core.Hub }\nentity C0 {");
    const two = await show(twice, { highlight: { id: "T3", path: null } });
    expect(two.dispatch).not.toHaveBeenCalled();
  });

  it("ends the highlight when the reader folds the domain again", async () => {
    const page = await show(model(20));
    await page.go({ highlight: { id: "T3", path: "Shop.App.Targets.T3" } });
    await settle();
    expect(page.dispatch).not.toHaveBeenCalled();
    await page.press(() => page.folds().toggleGroup(TARGETS));
    expect(page.dispatch).toHaveBeenCalledWith({ type: "SET_HIGHLIGHTED_NODE", nodeId: null });
    expect(foreignIn(page.svg())).toEqual([]);
  });

  it("waits for a picture without errors", async () => {
    const page = await show(model(20));
    const drawn = page.svg();
    await page.edit(ENTRY, model(20, "entity"));
    await page.go({ highlight: { id: "T3", path: "Shop.App.Targets.T3" } });
    expect(page.svg()).toBe(drawn);
    await page.edit(ENTRY, model(20));
    await settle();
    expect(foreignIn(page.svg())).toEqual(ids("T", 6));
  });
});

describe("Export SVG of an entity view (#4541)", () => {
  it("has every foreign entity, as after “Expand all”, and changes nothing on screen", async () => {
    const page = await show(model(20));
    const before = page.view();
    const exported = before.entityFolds.getExportSvg();
    expect(foreignIn(exported)).toHaveLength(20);
    expect(page.view()).toBe(before);
    await page.press(() => page.folds().onCollapseAllToggle());
    expect(exported).toBe(page.svg());
  });

  it("has an edit that only a hidden entity shows", async () => {
    const page = await show(model(20));
    const drawn = page.svg();
    await page.edit(STYLE, "#T3 { background-color: #123456; }");
    expect(page.svg()).toBe(drawn);
    expect(page.folds().getExportSvg()).toContain("#123456");
  });

  it("is the picture on screen while the source has errors", async () => {
    const page = await show(model(20));
    await page.edit(ENTRY, model(20, "entity"));
    expect(foreignIn(page.svg())).toEqual([]);
    expect(foreignIn(page.folds().getExportSvg())).toHaveLength(20);
  });
});
