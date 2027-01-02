import { describe, it, expect } from "vitest";
import { appReducer, initialState } from "./app-reducer.js";
import type { AppAction, AppState } from "./app-reducer.js";

const PROJECT = {
  id: "p1",
  name: "Project",
  rootPath: "/projects/p1",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

function stateWith(overrides: Partial<AppState>): AppState {
  return { ...initialState, ...overrides };
}

describe("appReducer — activeView / highlightedNodeId", () => {
  describe("AUTO_SWITCH_VIEW", () => {
    it("opens the tab from the system tab", () => {
      const next = appReducer(initialState, { type: "AUTO_SWITCH_VIEW", activeView: "org" });
      expect(next).toMatchObject({ activeView: "org", viewPath: [] });
    });

    it("leaves another tab, and its drill, as they are", () => {
      const state = stateWith({ activeView: "org", viewPath: ["A", "T"] });
      expect(appReducer(state, { type: "AUTO_SWITCH_VIEW", activeView: "org" })).toBe(state);
    });

    it("counts the switches it makes (ADR-4289)", () => {
      const action = { type: "AUTO_SWITCH_VIEW", activeView: "org" } as const;
      const next = appReducer(initialState, action);
      expect(next.autoSwitches).toBe(1);
      expect(appReducer(next, action).autoSwitches).toBe(1);
    });
  });

  describe("SET_ACTIVE_VIEW", () => {
    it("updates activeView to deploy", () => {
      const next = appReducer(initialState, { type: "SET_ACTIVE_VIEW", activeView: "deploy" });
      expect(next.activeView).toBe("deploy");
    });

    it("updates activeView to org", () => {
      const next = appReducer(initialState, { type: "SET_ACTIVE_VIEW", activeView: "org" });
      expect(next.activeView).toBe("org");
    });

    it("resets viewPath to []", () => {
      const state = stateWith({ viewPath: ["SomeSystem"] });
      const next = appReducer(state, { type: "SET_ACTIVE_VIEW", activeView: "deploy" });
      expect(next.viewPath).toEqual([]);
    });

    it("clears highlightedNodeId when highlightNodeId is omitted", () => {
      const state = stateWith({ highlightedNodeId: "Payment" });
      const next = appReducer(state, { type: "SET_ACTIVE_VIEW", activeView: "system" });
      expect(next.highlightedNodeId).toBeNull();
    });

    it("sets highlightedNodeId atomically when highlightNodeId is provided", () => {
      const next = appReducer(initialState, {
        type: "SET_ACTIVE_VIEW",
        activeView: "deploy",
        highlightNodeId: "ECommerce",
      });
      expect(next.activeView).toBe("deploy");
      expect(next.highlightedNodeId).toBe("ECommerce");
    });

    // #2818: the attribute a highlight is matched against travels with the id,
    // set by whoever hands it over; an action that says nothing gets the node
    // attribute back, so a stale realized-node attribute cannot outlive the
    // jump that set it.
    it("carries highlightAttribute with the highlight and resets it when omitted", () => {
      const jumped = appReducer(initialState, {
        type: "SET_ACTIVE_VIEW",
        activeView: "deploy",
        highlightNodeId: "ECommerce",
        highlightAttribute: "data-realized-node-id",
      });
      expect(jumped.highlightAttribute).toBe("data-realized-node-id");

      const back = appReducer(jumped, { type: "SET_ACTIVE_VIEW", activeView: "system" });
      expect(back.highlightAttribute).toBe("data-node-id");
    });

    it("clears highlightedNodeId when highlightNodeId is explicitly null", () => {
      const state = stateWith({ highlightedNodeId: "Payment" });
      const next = appReducer(state, {
        type: "SET_ACTIVE_VIEW",
        activeView: "deploy",
        highlightNodeId: null,
      });
      expect(next.highlightedNodeId).toBeNull();
    });

    it("resets viewPath when switching to org", () => {
      const state = stateWith({ viewPath: ["TeamA"] });
      const next = appReducer(state, { type: "SET_ACTIVE_VIEW", activeView: "org" });
      expect(next.viewPath).toEqual([]);
    });
  });

  describe("SET_HIGHLIGHTED_NODE", () => {
    it("sets highlightedNodeId", () => {
      const next = appReducer(initialState, { type: "SET_HIGHLIGHTED_NODE", nodeId: "Payment" });
      expect(next.highlightedNodeId).toBe("Payment");
    });

    it("clears highlightedNodeId when nodeId is null", () => {
      const state = stateWith({ highlightedNodeId: "Payment" });
      const next = appReducer(state, { type: "SET_HIGHLIGHTED_NODE", nodeId: null });
      expect(next.highlightedNodeId).toBeNull();
    });

    it("does not affect other state fields", () => {
      const state = stateWith({ activeView: "deploy", viewPath: ["A"] });
      const next = appReducer(state, { type: "SET_HIGHLIGHTED_NODE", nodeId: "X" });
      expect(next.activeView).toBe("deploy");
      expect(next.viewPath).toEqual(["A"]);
    });
  });

  describe("RESET_FILE_VIEW", () => {
    it("resets the view as SELECT_FILE does, and leaves the file and its buffer", () => {
      const state: AppState = {
        ...initialState,
        currentFilePath: "/p/index.krs",
        fileContent: "edited",
        viewPath: ["ECommerce"],
        activeView: "org",
        highlightedNodeId: "Catalog",
      };
      expect(appReducer(state, { type: "RESET_FILE_VIEW" })).toEqual({
        ...state,
        viewPath: [],
        activeView: "system",
        viewResets: state.viewResets + 1,
        highlightedNodeId: null,
      });
    });
  });

  // The automatic tab switch runs once per reset (ADR-4289), so an action that
  // puts the tab back to system without counting leaves an org-only file empty.
  describe("viewResets", () => {
    const open = stateWith({ currentFilePath: "/p/a.krs", activeView: "org", viewResets: 3 });

    it.each<[string, AppAction]>([
      ["SET_CURRENT_PROJECT", { type: "SET_CURRENT_PROJECT", project: PROJECT }],
      ["SELECT_FILE", { type: "SELECT_FILE", path: "/p/b.krs", content: "" }],
      ["SELECT_FILE of the open file", { type: "SELECT_FILE", path: "/p/a.krs", content: "" }],
      ["RESET_FILE_VIEW", { type: "RESET_FILE_VIEW" }],
      [
        "a move of the open file",
        { type: "FILE_OR_FOLDER_MOVED", from: "/p/a.krs", to: "/p/c.krs" },
      ],
      ["a deletion of the open file", { type: "FILE_OR_FOLDER_DELETED", path: "/p/a.krs" }],
    ])("counts %s, which puts the tab back to system", (_name, action) => {
      expect(appReducer(open, action)).toMatchObject({ activeView: "system", viewResets: 4 });
    });

    it.each<[string, AppAction]>([
      ["the user's own tab", { type: "SET_ACTIVE_VIEW", activeView: "system" }],
      ["an edit", { type: "UPDATE_FILE_CONTENT", path: "/p/a.krs", content: "x" }],
      [
        "a move of another file",
        { type: "FILE_OR_FOLDER_MOVED", from: "/p/z.krs", to: "/p/y.krs" },
      ],
      ["a deletion of another file", { type: "FILE_OR_FOLDER_DELETED", path: "/p/z.krs" }],
    ])("does not count %s", (_name, action) => {
      expect(appReducer(open, action).viewResets).toBe(3);
    });

    // A style is open beside the diagram of a.krs, and the diagram of another file follows.
    const beside = { ...open, currentFilePath: "/p/a.krs.style", lastKrsFilePath: "/p/a.krs" };

    it.each<[string, AppAction]>([
      ["a deletion", { type: "FILE_OR_FOLDER_DELETED", path: "/p/a.krs" }],
      [
        "a rename without its extension",
        { type: "FILE_OR_FOLDER_MOVED", from: "/p/a.krs", to: "/p/a.txt" },
      ],
    ])("counts %s of the diagram's file while another is open (#4540)", (_name, action) => {
      const next = appReducer(beside, action);
      expect(next).toMatchObject({ activeView: "system", viewResets: 4, lastKrsFilePath: null });
      expect(next.currentFilePath).toBe("/p/a.krs.style");
    });
  });

  describe("SELECT_FILE", () => {
    it("resets activeView to system", () => {
      const state = stateWith({ activeView: "deploy" });
      const next = appReducer(state, { type: "SELECT_FILE", path: "/p/index.krs", content: "" });
      expect(next.activeView).toBe("system");
    });

    it("clears highlightedNodeId", () => {
      const state = stateWith({ highlightedNodeId: "Payment" });
      const next = appReducer(state, { type: "SELECT_FILE", path: "/p/index.krs", content: "" });
      expect(next.highlightedNodeId).toBeNull();
    });

    it("resets viewPath to []", () => {
      const state = stateWith({ viewPath: ["SomeSystem"] });
      const next = appReducer(state, { type: "SELECT_FILE", path: "/p/index.krs", content: "" });
      expect(next.viewPath).toEqual([]);
    });

    describe("lastKrsFilePath (Issue #811)", () => {
      it("updates lastKrsFilePath when a .krs file is selected", () => {
        const state = stateWith({ lastKrsFilePath: null });
        const next = appReducer(state, {
          type: "SELECT_FILE",
          path: "/p/before.krs",
          content: "",
        });
        expect(next.lastKrsFilePath).toBe("/p/before.krs");
      });

      it("keeps lastKrsFilePath unchanged when a .krs.style file is selected", () => {
        const state = stateWith({ lastKrsFilePath: "/p/before.krs" });
        const next = appReducer(state, {
          type: "SELECT_FILE",
          path: "/p/styles.krs.style",
          content: "",
        });
        expect(next.lastKrsFilePath).toBe("/p/before.krs");
      });

      it("keeps lastKrsFilePath unchanged when a non-.krs file is selected", () => {
        const state = stateWith({ lastKrsFilePath: "/p/before.krs" });
        const next = appReducer(state, {
          type: "SELECT_FILE",
          path: "/p/README.md",
          content: "",
        });
        expect(next.lastKrsFilePath).toBe("/p/before.krs");
      });

      it("clears lastKrsFilePath when SELECT_FILE is dispatched with empty path (deselection)", () => {
        const state = stateWith({ lastKrsFilePath: "/p/before.krs" });
        const next = appReducer(state, { type: "SELECT_FILE", path: "", content: "" });
        expect(next.lastKrsFilePath).toBeNull();
      });
    });
  });

  describe("UPDATE_FILE_CONTENT (#4057)", () => {
    const open = { ...initialState, currentFilePath: "/b.krs", fileContent: "b" };

    it("replaces the content of the open file", () => {
      const next = appReducer(open, {
        type: "UPDATE_FILE_CONTENT",
        path: "/b.krs",
        content: "b2",
      });
      expect(next.fileContent).toBe("b2");
    });

    it("leaves the open file alone when the content is for another one", () => {
      const next = appReducer(open, { type: "UPDATE_FILE_CONTENT", path: "/a.krs", content: "a2" });
      expect(next).toBe(open);
    });
  });

  // #4082. What each path held by the state does is in `useOpenFileTracking.test.ts`.
  describe("FILE_OR_FOLDER_MOVED / FILE_OR_FOLDER_DELETED", () => {
    const open = (path: string, entry: string | null): AppState => ({
      ...initialState,
      currentFilePath: path,
      fileContent: "edited",
      lastKrsFilePath: entry,
      viewPath: ["ECommerce"],
    });

    it("moves the open file with its buffer, and resets the view as a selection does", () => {
      const next = appReducer(open("/p/src/a.krs", "/p/src/a.krs"), {
        type: "FILE_OR_FOLDER_MOVED",
        from: "/p/src",
        to: "/p/lib",
      });
      expect(next).toMatchObject({
        currentFilePath: "/p/lib/a.krs",
        fileContent: "edited",
        lastKrsFilePath: "/p/lib/a.krs",
        viewPath: [],
      });
    });

    it("leaves a file open elsewhere, and its view", () => {
      const state = open("/p/src2/a.krs", "/p/src2/a.krs");
      expect(
        appReducer(state, { type: "FILE_OR_FOLDER_MOVED", from: "/p/src", to: "/p/lib" }),
      ).toEqual(state);
      expect(appReducer(state, { type: "FILE_OR_FOLDER_DELETED", path: "/p/src" })).toEqual(state);
    });

    // The diagram is drawn from a `.krs` only.
    it.each([
      ["/p/a.krs", "/p/a.krs", "/p/a.krs.style", null],
      ["/p/a.krs.style", "/p/b.krs", "/p/a.krs", "/p/a.krs"],
      ["/p/a.krs.style", "/p/b.krs", "/p/c.krs.style", "/p/b.krs"],
    ])("draws the open %s (entry %s), renamed to %s, from %s", (path, entry, to, expected) => {
      const next = appReducer(open(path, entry), { type: "FILE_OR_FOLDER_MOVED", from: path, to });
      expect(next.lastKrsFilePath).toBe(expected);
    });
  });

  // #4100: the editor keeps its undo history, cursor and composition per key.
  describe("documentKey", () => {
    const select = (state: AppState, path: string) =>
      appReducer(state, { type: "SELECT_FILE", path, content: "" });
    const rename = (state: AppState, from: string, to: string) =>
      appReducer(state, { type: "FILE_OR_FOLDER_MOVED", from, to });
    const opened = select(initialState, "/p/a.krs");

    it("differs between files, and is the same again on coming back", () => {
      const other = select(opened, "/p/b.krs");
      expect(other.documentKey).not.toBe(opened.documentKey);
      expect(select(other, "/p/a.krs").documentKey).toBe(opened.documentKey);
    });

    it("stays when the open file is renamed, and when it is read again", () => {
      const renamed = rename(opened, "/p/a.krs", "/p/b.krs");
      expect(renamed.documentKey).toBe(opened.documentKey);
      expect(select(renamed, "/p/b.krs").documentKey).toBe(opened.documentKey);
    });

    it("differs for a new file that takes the name the open one had, each time", () => {
      let state = opened;
      for (const to of ["/p/b.krs", "/p/c.krs"]) {
        const renamed = rename(state, "/p/a.krs", to);
        state = select(renamed, "/p/a.krs");
        expect(state.documentKey).not.toBe(renamed.documentKey);
      }
    });

    it("is empty once the open file is deleted or the project is left", () => {
      const deleted = appReducer(opened, { type: "FILE_OR_FOLDER_DELETED", path: "/p/a.krs" });
      const left = appReducer(opened, { type: "SET_CURRENT_PROJECT", project: PROJECT });
      expect([deleted.documentKey, left.documentKey]).toEqual(["", ""]);
    });
  });

  describe("SET_CURRENT_PROJECT", () => {
    it("resets activeView to system", () => {
      const state = stateWith({ activeView: "deploy" });
      const next = appReducer(state, { type: "SET_CURRENT_PROJECT", project: PROJECT });
      expect(next.activeView).toBe("system");
    });

    it("clears highlightedNodeId", () => {
      const state = stateWith({ highlightedNodeId: "ECommerce" });
      const next = appReducer(state, { type: "SET_CURRENT_PROJECT", project: PROJECT });
      expect(next.highlightedNodeId).toBeNull();
    });

    it("resets lastKrsFilePath (Issue #811)", () => {
      const state = stateWith({ lastKrsFilePath: "/old-project/before.krs" });
      const next = appReducer(state, { type: "SET_CURRENT_PROJECT", project: PROJECT });
      expect(next.lastKrsFilePath).toBeNull();
    });
  });

  // SET_ALL_LAYERS_OPEN / AppState.isAllLayersOpen were dead — AppShell owns
  // the "show all layers" toggle in local state and fed it through
  // preview-context; the reducer field was never dispatched or read (#1544).
  // Removed; "show all layers" coverage lives in PreviewColumn tests.

  describe("view-state reset on project switch / file selection (#1544)", () => {
    const dirty = stateWith({
      viewPath: ["A", "B"],
      activeView: "org",
      selectedDeployBlockId: "block-1",
      highlightedNodeId: "node-1",
    });

    it("SELECT_FILE resets the shared view-reset fields", () => {
      const next = appReducer(dirty, { type: "SELECT_FILE", path: "/x.krs", content: "" });
      expect(next.viewPath).toEqual([]);
      expect(next.activeView).toBe("system");
      expect(next.selectedDeployBlockId).toBeNull();
      expect(next.highlightedNodeId).toBeNull();
    });

    it("SET_CURRENT_PROJECT resets the same view-reset fields", () => {
      const next = appReducer(dirty, {
        type: "SET_CURRENT_PROJECT",
        project: PROJECT,
      });
      expect(next.viewPath).toEqual([]);
      expect(next.activeView).toBe("system");
      expect(next.selectedDeployBlockId).toBeNull();
      expect(next.highlightedNodeId).toBeNull();
    });
  });

  describe("SET_INIT_ERROR (#1530)", () => {
    it("initialState has initError=null", () => {
      expect(initialState.initError).toBeNull();
    });

    it("sets and clears the init error", () => {
      const errored = appReducer(initialState, {
        type: "SET_INIT_ERROR",
        error: "OPFS unavailable",
      });
      expect(errored.initError).toBe("OPFS unavailable");
      const cleared = appReducer(errored, { type: "SET_INIT_ERROR", error: null });
      expect(cleared.initError).toBeNull();
    });
  });
});

describe("appReducer — diff swap (Issue #765)", () => {
  it("initial state has diffSwapped=false", () => {
    expect(initialState.diffSwapped).toBe(false);
  });

  it("TOGGLE_DIFF_SWAPPED flips the flag when a compare source is set", () => {
    const state = stateWith({
      compareSource: { kind: "file", path: "/p/before.krs" },
    });
    const next = appReducer(state, { type: "TOGGLE_DIFF_SWAPPED" });
    expect(next.diffSwapped).toBe(true);
    const back = appReducer(next, { type: "TOGGLE_DIFF_SWAPPED" });
    expect(back.diffSwapped).toBe(false);
  });

  it("TOGGLE_DIFF_SWAPPED is a no-op when no compare source is set", () => {
    const next = appReducer(initialState, { type: "TOGGLE_DIFF_SWAPPED" });
    expect(next.diffSwapped).toBe(false);
    expect(next).toBe(initialState);
  });

  it("SET_COMPARE_SOURCE resets diffSwapped to false", () => {
    const state = stateWith({
      compareSource: { kind: "file", path: "/p/a.krs" },
      diffSwapped: true,
    });
    const exited = appReducer(state, { type: "SET_COMPARE_SOURCE", source: null });
    expect(exited.diffSwapped).toBe(false);
    const switched = appReducer(state, {
      type: "SET_COMPARE_SOURCE",
      source: { kind: "file", path: "/p/b.krs" },
    });
    expect(switched.diffSwapped).toBe(false);
  });

  it("SET_CURRENT_PROJECT resets diffSwapped to false", () => {
    const state = stateWith({
      compareSource: { kind: "file", path: "/p/a.krs" },
      diffSwapped: true,
    });
    const next = appReducer(state, { type: "SET_CURRENT_PROJECT", project: PROJECT });
    expect(next.diffSwapped).toBe(false);
  });
});

// #4540: another object is another compare, and decides the folds again.
it("FILE_OR_FOLDER_MOVED keeps the compare source that it does not move", () => {
  const compareSource = { kind: "file", path: "/p/a.krs" } as const;
  const state = stateWith({ compareSource });
  const move = (from: string) =>
    appReducer(state, { type: "FILE_OR_FOLDER_MOVED", from, to: "/p/c.krs" }).compareSource;
  expect(move("/p/b.krs")).toBe(compareSource);
  expect(move("/p/a.krs")).toEqual({ kind: "file", path: "/p/c.krs" });
});

// #4478: another tab may change the list at any time.
describe("appReducer — the project list", () => {
  const OTHER = { ...PROJECT, id: "p2", rootPath: "/projects/p2" };

  it("SET_PROJECTS renames the open project, and keeps its file open", () => {
    const state = stateWith({
      projects: [PROJECT],
      currentProject: PROJECT,
      currentFilePath: "/projects/p1/index.krs",
    });
    const renamed = { ...PROJECT, name: "Renamed" };
    const next = appReducer(state, { type: "SET_PROJECTS", projects: [renamed, OTHER] });
    expect(next).toEqual({ ...state, projects: [renamed, OTHER], currentProject: renamed });
  });

  it("SET_PROJECTS keeps a project open that is not in the list", () => {
    const state = stateWith({ projects: [PROJECT, OTHER], currentProject: PROJECT });
    const next = appReducer(state, { type: "SET_PROJECTS", projects: [OTHER] });
    expect(next).toMatchObject({ projects: [OTHER], currentProject: PROJECT });
  });

  it("ADD_PROJECT does not list a project twice", () => {
    const state = stateWith({ projects: [PROJECT, OTHER] });
    const next = appReducer(state, { type: "ADD_PROJECT", project: PROJECT });
    expect(next.projects.map(({ id }) => id).sort()).toEqual(["p1", "p2"]);
  });
});
