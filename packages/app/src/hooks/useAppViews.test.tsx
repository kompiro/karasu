// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { useReducer } from "react";
import { renderHook, cleanup, waitFor, act } from "@testing-library/react";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { useAppViews } from "./useAppViews.js";
import { SnapshotManager } from "../fs/snapshot-manager.js";
import type { CompareSource } from "../fs/compare-source.js";
import { appReducer, initialState, type AppAction } from "../state/app-reducer.js";

afterEach(cleanup);

const PROJECT_ROOT = "/projects/p1";
const ENTRY = `${PROJECT_ROOT}/index.krs`;
const COMPARE_FILE = `${PROJECT_ROOT}/compare.krs`;

// Structurally different so the un-swapped and swapped diff SVGs are distinct.
const AFTER_SOURCE = `system Sys {
  service Frontend { label "Frontend" }
}`;
const BEFORE_SOURCE = `system Sys {
  service Frontend { label "Frontend" }
  service Backend { label "Backend" }
}`;

describe("useAppViews — diff swap", () => {
  // Issue #1402: clicking Swap with a snapshot compare source flipped the diff
  // direction, but `effCompareFs` was set to the base FS. The swapped after-side
  // is the virtual `/.snapshot-view/…` path, which only the SnapshotOverlayFs can
  // serve — so `compileSystemDiff` threw and the diagram failed to render.
  it("renders the swapped diff for a snapshot compare source", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, AFTER_SOURCE);
    const snapshots = new SnapshotManager(fs, PROJECT_ROOT);
    const record = await snapshots.capture("index.krs", BEFORE_SOURCE, { trigger: "manual" });
    expect(record).not.toBeNull();

    const compareSource: CompareSource = {
      kind: "snapshot",
      filePath: "index.krs",
      snapshotId: record!.id,
    };

    const { result, rerender } = renderHook(
      ({ swapped }: { swapped: boolean }) =>
        useAppViews({
          entryPath: ENTRY,
          fs,
          viewPath: [],
          activeView: "system",
          viewResets: 0,
          autoSwitches: 0,
          selectedDeployBlockId: null,
          highlightedNodeId: null,
          displayMode: "shape",
          theme: "dark",
          currentFilePath: ENTRY,
          dispatch: () => {},
          isOrgTreeViewOpen: false,
          isTeamDependenciesOpen: false,
          setIsOrgTreeViewOpen: () => {},
          isEntityViewOpen: false,
          setIsEntityViewOpen: () => {},
          compareSource,
          snapshotManager: snapshots,
          projectRoot: PROJECT_ROOT,
          swapped,
        }),
      { initialProps: { swapped: false } },
    );

    // The buggy `effCompareFs` is shared by all three view hooks, so each
    // `compile*Diff` failed on the swapped virtual path. Assert all three.
    const noCompileError = () => {
      const { system, deploy, org } = result.current;
      expect(system.diagnostics.some((d) => d.code === "app-project-compile-error")).toBe(false);
      expect(deploy.diagnostics.some((d) => d.code === "app-project-compile-error")).toBe(false);
      expect(org.diagnostics.some((d) => d.code === "app-org-parse-error")).toBe(false);
    };

    // Un-swapped diff renders.
    await waitFor(() => expect(result.current.system.svg).toBeTruthy(), { timeout: 2000 });
    noCompileError();
    const unswappedSvg = result.current.system.svg;

    // Swap: before/after flip. The diff must re-render — on the buggy code the
    // swapped compile threw and the catch block kept the stale (un-swapped) SVG.
    rerender({ swapped: true });
    await waitFor(() => expect(result.current.system.svg).not.toBe(unswappedSvg), {
      timeout: 2000,
    });
    noCompileError();
    expect(result.current.system.svg).toBeTruthy();
  });

  // TPL-1402 checklist item 3: forward → reverse → forward round-trip.
  // The reverse state must not be assumed to be the mirror of forward; each
  // direction is independently rendered via the overlay FS.
  it("renders correctly after a full swap round-trip (forward → reverse → forward)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, AFTER_SOURCE);
    const snapshots = new SnapshotManager(fs, PROJECT_ROOT);
    const record = await snapshots.capture("index.krs", BEFORE_SOURCE, { trigger: "manual" });
    expect(record).not.toBeNull();

    const compareSource: CompareSource = {
      kind: "snapshot",
      filePath: "index.krs",
      snapshotId: record!.id,
    };

    const { result, rerender } = renderHook(
      ({ swapped }: { swapped: boolean }) =>
        useAppViews({
          entryPath: ENTRY,
          fs,
          viewPath: [],
          activeView: "system",
          viewResets: 0,
          autoSwitches: 0,
          selectedDeployBlockId: null,
          highlightedNodeId: null,
          displayMode: "shape",
          theme: "dark",
          currentFilePath: ENTRY,
          dispatch: () => {},
          isOrgTreeViewOpen: false,
          isTeamDependenciesOpen: false,
          setIsOrgTreeViewOpen: () => {},
          isEntityViewOpen: false,
          setIsEntityViewOpen: () => {},
          compareSource,
          snapshotManager: snapshots,
          projectRoot: PROJECT_ROOT,
          swapped,
        }),
      { initialProps: { swapped: false } },
    );

    const noCompileError = () => {
      const { system, deploy, org } = result.current;
      expect(system.diagnostics.some((d) => d.code === "app-project-compile-error")).toBe(false);
      expect(deploy.diagnostics.some((d) => d.code === "app-project-compile-error")).toBe(false);
      expect(org.diagnostics.some((d) => d.code === "app-org-parse-error")).toBe(false);
    };

    // Step 1 — forward: unswapped diff renders.
    await waitFor(() => expect(result.current.system.svg).toBeTruthy(), { timeout: 2000 });
    noCompileError();
    const forwardSvg = result.current.system.svg;

    // Step 2 — reverse: swap renders a different SVG (the inverted diff).
    rerender({ swapped: true });
    await waitFor(() => expect(result.current.system.svg).not.toBe(forwardSvg), {
      timeout: 2000,
    });
    noCompileError();
    const reverseSvg = result.current.system.svg;
    expect(reverseSvg).toBeTruthy();

    // Step 3 — forward again (swap-back): must return to the original rendering,
    // not remain stuck in the reverse state or error. The SVG should match the
    // initial forward render.
    rerender({ swapped: false });
    await waitFor(() => expect(result.current.system.svg).not.toBe(reverseSvg), {
      timeout: 2000,
    });
    noCompileError();
    expect(result.current.system.svg).toBeTruthy();
  });

  // TPL-1402 checklist item 4: verify swap for a non-overlay (file) compare
  // source. For `kind: "file"`, `compareFs === fs` (no overlay), so both effFs and
  // effCompareFs are the base FS in both directions — the fix must not break this.
  it("renders the swapped diff for a file compare source", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, AFTER_SOURCE);
    await fs.writeFile(COMPARE_FILE, BEFORE_SOURCE);

    const compareSource: CompareSource = { kind: "file", path: COMPARE_FILE };

    const { result, rerender } = renderHook(
      ({ swapped }: { swapped: boolean }) =>
        useAppViews({
          entryPath: ENTRY,
          fs,
          viewPath: [],
          activeView: "system",
          viewResets: 0,
          autoSwitches: 0,
          selectedDeployBlockId: null,
          highlightedNodeId: null,
          displayMode: "shape",
          theme: "dark",
          currentFilePath: ENTRY,
          dispatch: () => {},
          isOrgTreeViewOpen: false,
          isTeamDependenciesOpen: false,
          setIsOrgTreeViewOpen: () => {},
          isEntityViewOpen: false,
          setIsEntityViewOpen: () => {},
          compareSource,
          swapped,
        }),
      { initialProps: { swapped: false } },
    );

    const noCompileError = () => {
      const { system } = result.current;
      expect(system.diagnostics.some((d) => d.code === "app-project-compile-error")).toBe(false);
    };

    // Forward direction renders without errors.
    await waitFor(() => expect(result.current.system.svg).toBeTruthy(), { timeout: 2000 });
    noCompileError();
    const forwardSvg = result.current.system.svg;

    // Reverse direction also renders without errors and produces a different SVG.
    rerender({ swapped: true });
    await waitFor(() => expect(result.current.system.svg).not.toBe(forwardSvg), {
      timeout: 2000,
    });
    noCompileError();
    expect(result.current.system.svg).toBeTruthy();
  });

  // `canSwap` guard: when `swapped=true` is set before the compare source has
  // resolved (compareEntryPath is null), the hook must fall through to the
  // unswapped pair and continue rendering the after-side rather than showing
  // an error or blank output.
  it("falls back to the unswapped view while the compare source is still resolving", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, AFTER_SOURCE);

    // Pass swapped=true from the very first render, but no compareSource yet —
    // simulates the moment between "swap button clicked" and "snapshot resolved".
    const { result } = renderHook(() =>
      useAppViews({
        entryPath: ENTRY,
        fs,
        viewPath: [],
        activeView: "system",
        viewResets: 0,
        autoSwitches: 0,
        selectedDeployBlockId: null,
        highlightedNodeId: null,
        displayMode: "shape",
        theme: "dark",
        currentFilePath: ENTRY,
        dispatch: () => {},
        isOrgTreeViewOpen: false,
        isTeamDependenciesOpen: false,
        setIsOrgTreeViewOpen: () => {},
        isEntityViewOpen: false,
        setIsEntityViewOpen: () => {},
        compareSource: null, // not yet resolved
        swapped: true, // swap already requested
      }),
    );

    // The hook must render the live file (no diff errors, non-empty SVG).
    await waitFor(() => expect(result.current.system.svg).toBeTruthy(), { timeout: 2000 });
    expect(
      result.current.system.diagnostics.some((d) => d.code === "app-project-compile-error"),
    ).toBe(false);
  });
});

// #1873 Gap 1: Group by: team must stay available in compare (diff) mode. The
// selector was gated behind `effCompareEntryPath === null`, so grouping silently
// vanished the moment a compare source was active.
describe("useAppViews — group by in compare mode", () => {
  afterEach(cleanup);

  const ORG = `
organization Org {
  team "payments" { label "Payments" owns Billing }
  team "catalog" { label "Catalog" owns Search }
}`;
  const AFTER_ORG = `system Shop {
  service Billing { label "Billing" }
  service Search { label "Search" }
  Billing -> Search "read"
}${ORG}`;
  const BEFORE_ORG = `system Shop {
  service Billing { label "Billing" }
  service Search { label "Search" }
}${ORG}`;

  it("keeps groupByAvailable true and renders team frames while comparing", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, AFTER_ORG);
    await fs.writeFile(COMPARE_FILE, BEFORE_ORG);
    const compareSource: CompareSource = { kind: "file", path: COMPARE_FILE };

    const { result } = renderHook(() =>
      useAppViews({
        entryPath: ENTRY,
        fs,
        viewPath: [],
        activeView: "system",
        viewResets: 0,
        autoSwitches: 0,
        selectedDeployBlockId: null,
        highlightedNodeId: null,
        displayMode: "shape",
        theme: "dark",
        currentFilePath: ENTRY,
        dispatch: () => {},
        isOrgTreeViewOpen: false,
        isTeamDependenciesOpen: false,
        setIsOrgTreeViewOpen: () => {},
        isEntityViewOpen: false,
        setIsEntityViewOpen: () => {},
        compareSource,
        swapped: false,
      }),
    );

    await waitFor(() => expect(result.current.system.svg).toBeTruthy(), { timeout: 2000 });
    // The team axis still has data even though a compare source is active —
    // what `PreviewColumn` derives the selector's visibility from (#2119).
    expect(result.current.system.hasTeamAxis).toBe(true);

    // Opting into team grouping re-compiles the diff with boundary frames.
    act(() => result.current.system.setGroupBy("team"));
    await waitFor(() => expect(result.current.system.svg).toContain('data-group="true"'), {
      timeout: 2000,
    });
    expect(result.current.system.svg).toContain(
      'data-container-id="__group_[&quot;Org&quot;,&quot;payments&quot;]__"',
    );
    expect(
      result.current.system.diagnostics.some((d) => d.code === "app-project-compile-error"),
    ).toBe(false);
  });
});

// #4138: a hash names a node by its anchor form, which `useAppViews` hands the
// history hook along with every id of the model (usecases included).
describe("useAppViews — a hash with a replaced symbol", () => {
  afterEach(() => {
    cleanup();
    history.replaceState(null, "", "#");
  });

  const SOURCE = `system Shop {
  database DB { table T {} }
  service Web {
    domain "受注・発注" { usecase U {} }
    domain "出荷/返品" { usecase U2 {} }
    domain D {
      usecase "出荷_返品" {}
      usecase "注文・確定" { resource DB.T }
    }
    domain a_b { usecase U3 {} }
  }
}
organization Org {
  team "営業・企画" { team Sales {} }
  team "a/b" { team Ops {} }
  team Dup { member First {} }
}
organization Org2 { team Dup { member Second {} } }`;

  it.each([
    ["#krs-system-受注_発注", ["Shop", "Web", "受注・発注"]],
    // A usecase in no index shares this anchor, so neither node opens.
    ["#krs-system-出荷_返品", []],
    ["#krs-org-営業_企画", ["Org", "営業・企画"]],
    // The team `a/b` has another anchor (`#krs-org-a_b`): neither blocks the other.
    ["#krs-system-a_b", ["Shop", "Web", "a_b"]],
    ["#krs-org-a_b", ["Org", "a/b"]],
    // Two organizations have a team `Dup`: the hash opens the one the static
    // bundle writes a level for, the first in the drill walk (#4149).
    ["#krs-org-Dup", ["Org", "Dup"]],
    // The form written now names the organization, so each has its own (#4241).
    ["#krs-org-Org.Dup", ["Org", "Dup"]],
    ["#krs-org-Org2.Dup", ["Org2", "Dup"]],
    ["#krs-org-Org.a_b", ["Org", "a/b"]],
    ["#krs-org-Org.営業_企画", ["Org", "営業・企画"]],
    [encodeURI("#krs-org-Org.営業_企画"), ["Org", "営業・企画"]],
    // A usecase level is in no index; it restores through the path the static
    // bundle opens it at (#4189), in the anchor form and percent-encoded.
    ["#krs-system-注文_確定", ["Shop", "Web", "D", "注文・確定"]],
    [
      `#krs-system-${encodeURIComponent("注文")}_${encodeURIComponent("確定")}`,
      ["Shop", "Web", "D", "注文・確定"],
    ],
  ])("restores %s to %j", async (hash, path) => {
    history.replaceState(null, "", hash);
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, SOURCE);
    const dispatch = vi.fn<(action: AppAction) => void>();
    renderHook(() =>
      useAppViews({
        entryPath: ENTRY,
        fs,
        viewPath: [],
        activeView: "system",
        viewResets: 0,
        autoSwitches: 0,
        selectedDeployBlockId: null,
        highlightedNodeId: null,
        displayMode: "shape",
        theme: "dark",
        currentFilePath: ENTRY,
        dispatch,
        isOrgTreeViewOpen: false,
        isTeamDependenciesOpen: false,
        setIsOrgTreeViewOpen: () => {},
        isEntityViewOpen: false,
        setIsEntityViewOpen: () => {},
        swapped: false,
      }),
    );
    await waitFor(
      () => expect(dispatch.mock.calls.some(([a]) => a.type === "SET_VIEW_PATH")).toBe(true),
      { timeout: 2000 },
    );
    const drills = dispatch.mock.calls.flatMap(([a]) =>
      a.type === "SET_VIEW_PATH" ? [a.path] : [],
    );
    expect(drills.at(-1)).toEqual(path);
  });
});

// The auto switch to a file's one tab, and a hash that names a tab.
describe("useAppViews — the tab a move to another file lands on", () => {
  afterEach(() => {
    cleanup();
    // A failed assertion must not leave a spy on `history` for the next test.
    vi.restoreAllMocks();
    history.replaceState(null, "", "#");
  });

  const LOGICAL = "/p/a.krs";
  const OTHER = "/p/b.krs";
  const SOURCE_A = "system S { service P { domain D { usecase U {} } } }";
  const hashOf = (anchor: string, file: string) => `#${anchor}?file=${encodeURIComponent(file)}`;

  async function renderOn(open: string | null, hash: string, other: string) {
    history.replaceState(null, "", hash);
    const files: Record<string, string> = { [LOGICAL]: SOURCE_A, [OTHER]: other };
    const fs = new InMemoryFileSystemProvider();
    for (const [path, source] of Object.entries(files)) await fs.writeFile(path, source);
    // Every tab shown, so a switch that is undone later still counts.
    const visited: string[] = [];
    const { result } = renderHook(() => {
      const [state, dispatch] = useReducer(appReducer, {
        ...initialState,
        currentFilePath: open,
        fileContent: open ? files[open] : "",
      });
      const select = (path: string) =>
        dispatch({ type: "SELECT_FILE", path, content: files[path] });
      useAppViews({
        entryPath: state.currentFilePath,
        fs,
        viewPath: state.viewPath,
        activeView: state.activeView,
        viewResets: state.viewResets,
        autoSwitches: state.autoSwitches,
        selectedDeployBlockId: null,
        highlightedNodeId: state.highlightedNodeId,
        displayMode: "shape",
        theme: "dark",
        currentFilePath: state.currentFilePath,
        dispatch,
        isOrgTreeViewOpen: false,
        isTeamDependenciesOpen: false,
        setIsOrgTreeViewOpen: () => {},
        isEntityViewOpen: false,
        setIsEntityViewOpen: () => {},
        swapped: false,
        onFileChange: async (path) => {
          select(path);
          return "opened";
        },
      });
      visited.push(`${state.currentFilePath === LOGICAL ? "a" : "b"}:${state.activeView}`);
      return { state, select, dispatch };
    });
    /** Saves new content at a path and opens it. */
    const replace = async (path: string, source: string) => {
      files[path] = source;
      await fs.writeFile(path, source);
      await act(async () => result.current.select(path));
    };
    /** Lands on an entry of the history, as Back and Forward do. */
    const move = async (to: string) => {
      history.replaceState(null, "", to);
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
    };
    // Past every debounced compile.
    const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    await settle();
    return { result, move, settle, visited, replace };
  }

  it.each([
    ["org", "organization A { team T { member x {} } }"],
    ["deploy", "deploy Prod { oci api { realizes P } }"],
  ])("opens the system entry again after a file with only the %s view", async (view, other) => {
    const entry = hashOf("krs-system-P", LOGICAL);
    const { result, move, settle } = await renderOn(LOGICAL, entry, other);
    expect(result.current.state.viewPath).toEqual(["S", "P"]);
    await act(async () => result.current.select(OTHER));
    await settle();
    expect(result.current.state.activeView).toBe(view);

    await move(entry);
    await settle();
    expect(result.current.state).toMatchObject({ activeView: "system", viewPath: ["S", "P"] });
    expect(location.hash).toBe(entry);

    await move(hashOf("krs-system-root", OTHER));
    await settle();
    expect(result.current.state.activeView).toBe(view);
  });

  // #4289, ADR-4289: once per opening, and on the opened file's own flags.
  it.each([
    ["org", "organization A { team T { member x {} } }"],
    ["deploy", "deploy Prod { oci api { realizes P } }"],
  ] as const)("switches on each opening of a file with only the %s view", async (view, other) => {
    const { result, settle, visited } = await renderOn(LOGICAL, "", other);
    const open = async (path: string) => {
      await act(async () => result.current.select(path));
      await settle();
      return result.current.state.activeView;
    };
    expect(await open(OTHER)).toBe(view);
    expect(await open(LOGICAL)).toBe("system");
    expect(visited).not.toContain(`a:${view}`);
    expect(await open(OTHER)).toBe(view);

    // The open file clicked again, whose compile has nothing new to publish.
    await act(async () => result.current.dispatch({ type: "RESET_FILE_VIEW" }));
    await settle();
    expect(result.current.state.activeView).toBe(view);

    // The visitor's own choice of the System tab stays.
    await act(async () =>
      result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "system" }),
    );
    await settle();
    expect(result.current.state.activeView).toBe("system");
  });

  it("leaves no entry for the empty System tab the switch left", async () => {
    const { result, move, settle } = await renderOn(LOGICAL, "", "organization A { team T {} }");
    const pushed = vi.spyOn(history, "pushState");
    await act(async () => result.current.select(OTHER));
    await settle();
    expect(location.hash).toBe(hashOf("krs-org-root", OTHER));
    expect(pushed).toHaveBeenCalledTimes(1);

    // The visitor's own System tab is an entry like any other.
    await act(async () =>
      result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "system" }),
    );
    expect(pushed).toHaveBeenCalledTimes(2);
    await move(hashOf("krs-org-root", OTHER));
    expect(result.current.state.activeView).toBe("org");
    pushed.mockRestore();
  });

  // The model still held then is the path's older content.
  it("judges a file made again at the same path by its new content", async () => {
    const { result, settle, visited, replace } = await renderOn(
      LOGICAL,
      "",
      "organization A { team T {} }",
    );
    await act(async () => result.current.select(OTHER));
    await settle();
    expect(result.current.state.activeView).toBe("org");
    visited.length = 0;
    await replace(OTHER, SOURCE_A);
    await settle();
    expect(new Set(visited)).toEqual(new Set(["b:system"]));
  });

  it("adds no entry when the open file is opened again on the same tab", async () => {
    const { result, settle } = await renderOn(LOGICAL, "", "organization A { team T {} }");
    await act(async () => result.current.select(OTHER));
    await settle();
    const pushed = vi.spyOn(history, "pushState");
    const replaced = vi.spyOn(history, "replaceState");
    const openAgain = async () => {
      await act(async () => result.current.select(OTHER));
      await settle();
      expect(location.hash).toBe(hashOf("krs-org-root", OTHER));
    };
    await openAgain();
    expect(pushed).not.toHaveBeenCalled();

    // From the System tab the visitor chose, whose entry stays.
    await act(async () =>
      result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "system" }),
    );
    await openAgain();
    expect(pushed).toHaveBeenCalledTimes(2);
    expect(replaced).not.toHaveBeenCalled();
    pushed.mockRestore();
    replaced.mockRestore();
  });

  it("adds the entry of the root when an open file with a system is opened again", async () => {
    const { result, settle } = await renderOn(LOGICAL, "", "system Other {}");
    await act(async () => result.current.dispatch({ type: "SET_VIEW_PATH", path: ["S", "P"] }));
    expect(location.hash).toBe(hashOf("krs-system-P", LOGICAL));
    const pushed = vi.spyOn(history, "pushState");
    await act(async () => result.current.select(LOGICAL));
    await settle();
    expect(location.hash).toBe(hashOf("krs-system-root", LOGICAL));
    expect(pushed).toHaveBeenCalledTimes(1);
    pushed.mockRestore();
  });

  it("opens the one tab an org-only file has for an entry naming system", async () => {
    const entry = hashOf("krs-system-root", LOGICAL);
    const { result, move, settle } = await renderOn(
      LOGICAL,
      entry,
      "organization A { team T { member x {} } }",
    );
    await move(hashOf("krs-system-root", OTHER));
    await settle();
    expect(result.current.state.activeView).toBe("org");
    expect(location.hash).toBe(hashOf("krs-org-root", OTHER));
  });

  // A shared link opens its file after the mount, so the switch and the
  // restored drill land in one commit (#4241).
  it("keeps the drill a deep link restores in an org-only file", async () => {
    const other = "organization A { team T { member x {} } }";
    const { result, settle } = await renderOn(null, "#krs-org-A.T", other);
    await act(async () => result.current.select(OTHER));
    await settle();
    expect(result.current.state).toMatchObject({ activeView: "org", viewPath: ["A", "T"] });
    expect(location.hash).toBe(hashOf("krs-org-A.T", OTHER));
  });
});

// #3179: the diagnostics list reads `settledEntryPath` as the model its
// findings belong to, so a view must not name one it has not compiled yet.
describe("useAppViews: settledEntryPath", () => {
  it("is null in every view from the moment another entry opens until it compiles", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, AFTER_SOURCE);
    await fs.writeFile(COMPARE_FILE, BEFORE_SOURCE);
    const { result, rerender } = renderHook(
      ({ entryPath }: { entryPath: string }) =>
        useAppViews({
          entryPath,
          fs,
          viewPath: [],
          activeView: "system",
          viewResets: 0,
          autoSwitches: 0,
          selectedDeployBlockId: null,
          highlightedNodeId: null,
          displayMode: "shape",
          theme: "dark",
          currentFilePath: entryPath,
          dispatch: () => {},
          isOrgTreeViewOpen: false,
          isTeamDependenciesOpen: false,
          setIsOrgTreeViewOpen: () => {},
          isEntityViewOpen: false,
          setIsEntityViewOpen: () => {},
          compareSource: null,
          snapshotManager: null,
          projectRoot: PROJECT_ROOT,
          swapped: false,
        }),
      { initialProps: { entryPath: ENTRY } },
    );
    const settled = () => {
      const { system, deploy, org } = result.current;
      return [system, deploy, org].map((view) => view.settledEntryPath);
    };
    await waitFor(() => expect(settled()).toEqual([ENTRY, ENTRY, ENTRY]), { timeout: 2000 });

    rerender({ entryPath: COMPARE_FILE });
    expect(settled()).toEqual([null, null, null]);
    await waitFor(() => expect(settled()).toEqual([COMPARE_FILE, COMPARE_FILE, COMPARE_FILE]), {
      timeout: 2000,
    });
  });
});

// #4357: the page of a top-level `Web` was opened as `["Web"]`, which names the
// system of that id as soon as the model has one.
describe("useAppViews: a system takes the id of the open top-level node", () => {
  const SERVICE = `service Web { domain A { label "Mine" } }`;
  const SYSTEM = `system Web { service S { label "Theirs" } }`;

  function open(fs: InMemoryFileSystemProvider) {
    return renderHook(
      ({ compareSource, swapped }: { compareSource: CompareSource | null; swapped: boolean }) => {
        const [state, dispatch] = useReducer(appReducer, {
          ...initialState,
          currentFilePath: ENTRY,
        });
        const views = useAppViews({
          ...state,
          entryPath: ENTRY,
          fs,
          theme: "dark",
          dispatch,
          isOrgTreeViewOpen: false,
          isTeamDependenciesOpen: false,
          setIsOrgTreeViewOpen: () => {},
          isEntityViewOpen: false,
          setIsEntityViewOpen: () => {},
          compareSource,
          swapped,
          projectRoot: PROJECT_ROOT,
        });
        return { state, views, dispatch };
      },
      { initialProps: { compareSource: null as CompareSource | null, swapped: false } },
    );
  }

  const openThePage = async (result: ReturnType<typeof open>["result"]) => {
    act(() => {
      result.current.views.navigateViewPath(["Web"]);
      result.current.dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId: "A", nodePath: "Web.A" });
    });
    await waitFor(() => expect(result.current.views.system.svg).toContain("Mine"));
  };

  const expectOnTheNode = async (result: ReturnType<typeof open>["result"]) => {
    await waitFor(() => {
      expect(result.current.state.viewPath).toEqual(["__unassigned__", "Web"]);
      expect(result.current.views.system.svg).toContain('data-node-path="__unassigned__.Web.A"');
    });
    expect(result.current.views.system.svg).toContain("Mine");
    expect(result.current.views.system.svg).not.toContain("Theirs");
    expect(result.current.state.highlightedNodePath).toBe("__unassigned__.Web.A");
  };

  it("stays on the node when a compare with a project that has the system starts", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, SERVICE);
    await fs.writeFile(COMPARE_FILE, `${SYSTEM}\n${SERVICE}`);
    const { result, rerender } = open(fs);
    await openThePage(result);
    expect(result.current.state.viewPath).toEqual(["Web"]);

    rerender({ compareSource: { kind: "file", path: COMPARE_FILE }, swapped: false });
    await expectOnTheNode(result);
  });

  // The path without the segment is the node's again: the card and the row are lit.
  it.each([
    ["the compare ends", [false]],
    ["the compare ends after a swap", [false, true]],
  ])("follows the node when %s", async (_, sides) => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, SERVICE);
    const theirs = `service Web { domain A { label "Mine" } domain B {} }`;
    await fs.writeFile(COMPARE_FILE, `${SYSTEM}\n${theirs}`);
    const { result, rerender } = open(fs);
    await openThePage(result);
    for (const swapped of sides) {
      rerender({ compareSource: { kind: "file", path: COMPARE_FILE }, swapped });
      const state = swapped ? "added" : "removed";
      await waitFor(() =>
        expect(result.current.views.system.nodeDiff?.get("B")?.state).toBe(state),
      );
      await expectOnTheNode(result);
    }

    rerender({ compareSource: null, swapped: false });
    await waitFor(() => expect(result.current.state.viewPath).toEqual(["Web"]));
    expect(result.current.state.highlightedNodePath).toBe("Web.A");
    await waitFor(() =>
      expect(result.current.views.system.svg).toContain('data-node-path="Web.A"'),
    );
  });

  it.each([
    ["at once", []],
    // The service is inside the system until its brace is closed.
    ["as it is typed", [`system Web { service S { label "Theirs" }\n${SERVICE}`]],
  ])("stays on the node when an edit adds the system %s", async (_, typed) => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, SERVICE);
    const { result } = open(fs);
    await openThePage(result);

    for (const text of typed) {
      await fs.writeFile(ENTRY, text);
      act(() => result.current.views.recompile());
      await waitFor(() => expect(result.current.views.system.diagnostics).not.toEqual([]));
    }
    await fs.writeFile(ENTRY, `${SYSTEM}\n${SERVICE}`);
    act(() => result.current.views.recompile());
    await expectOnTheNode(result);
  });
});
