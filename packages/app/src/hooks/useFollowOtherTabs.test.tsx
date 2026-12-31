// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useReducer, useRef, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InMemoryFileSystemProvider, type Project } from "@karasu-tools/core";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import { META_PATH, ProjectManager } from "../fs/project-manager.js";
import type { OutsideEvent } from "../fs/tab-store.js";
import { LocaleProvider } from "../i18n/index.js";
import { appReducer, initialState } from "../state/app-reducer.js";
import { useEditorDocument } from "./useEditorDocument.js";
import type { EditorSaves } from "./useEditorSaves.js";
import { useFileSelection } from "./useFileSelection.js";
import { useFollowOtherTabs } from "./useFollowOtherTabs.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const project = (id: string, name = id): Project => ({
  id,
  name,
  rootPath: `/projects/${id}`,
  createdAt: "",
  updatedAt: "",
});
const SHOP = project("shop");
const BLOG = project("blog");
const OPEN = "/projects/shop/parts/a.krs";
const noop = () => {};
const inEnglish = {
  wrapper: ({ children }: { children: ReactNode }) => (
    <LocaleProvider initialLocale="en">{children}</LocaleProvider>
  ),
};

function editorSaves() {
  return {
    settle: vi.fn<EditorSaves["settle"]>(async () => {}),
    settleBeforeMove: vi.fn<EditorSaves["settleBeforeMove"]>(async () => {}),
    moved: vi.fn<EditorSaves["moved"]>(),
    saveBuffer: vi.fn<EditorSaves["saveBuffer"]>(async () => {}),
    contentInStep: vi.fn<EditorSaves["contentInStep"]>(),
    drop: vi.fn<EditorSaves["drop"]>(),
    follow: vi.fn<EditorSaves["follow"]>(),
    settleAt: vi.fn<EditorSaves["settleAt"]>(async () => {}),
    editsOf: vi.fn<EditorSaves["editsOf"]>(() => 0),
    checkOutside: vi.fn<EditorSaves["checkOutside"]>(async () => {}),
  };
}

async function setup(projects = [SHOP, BLOG], loading = false) {
  const store = new InMemoryFileSystemProvider();
  await store.writeFile(META_PATH, JSON.stringify(projects));
  await store.writeFile(OPEN, "system A {}");
  let send: (event: OutsideEvent) => void = () => {};
  const fs = new ObservableFileSystemProvider(store, {
    send: () => {},
    listen: (callback) => {
      send = callback;
      return { dispose: () => {} };
    },
  });
  const saves = editorSaves();
  const recompile = vi.fn<() => void>();
  const navigateToProject = vi.fn<(to: Project) => void>();
  const pm = new ProjectManager(fs);
  const followFileChange = vi.fn<(from: string, to: string | null) => void>();
  const reportError = vi.fn<(message: string) => void>();
  const { result } = renderHook(() => {
    const [state, dispatch] = useReducer(appReducer, {
      ...initialState,
      loading,
      projects,
      currentProject: projects[0] ?? null,
      currentFilePath: OPEN,
      lastKrsFilePath: OPEN,
    });
    const editorSavesRef = useRef<EditorSaves | null>(saves);
    const followed = useFollowOtherTabs({
      fs,
      pm,
      state,
      dispatch,
      navigateToProject,
      followFileChange,
      editorSavesRef,
      reportError,
    });
    followed.recompileRef.current = recompile;
    return { state, dispatch, revision: followed.sourceRevision };
  }, inEnglish);
  const outside = (...events: OutsideEvent[]) =>
    act(async () => {
      for (const event of events) send(event);
    });
  const openPath = () => result.current.state.currentFilePath;
  return { store, saves, recompile, navigateToProject, reportError, result, outside, openPath };
}

describe("useFollowOtherTabs", () => {
  it("reads the diagram anew for a write in the open project only", async () => {
    const { recompile, result, outside } = await setup();
    await outside({ type: "change", path: "/projects/blog/index.krs" });
    expect(recompile).not.toHaveBeenCalled();
    await outside({ type: "change", path: "/projects/shop/index.krs.style" });
    expect(recompile).toHaveBeenCalledTimes(1);
    expect(result.current.revision).toBe(1);
  });

  it("compares the open file once, after the other tab has paused", async () => {
    const { saves, outside } = await setup();
    vi.useFakeTimers();
    const typed: OutsideEvent = { type: "change", path: OPEN };
    await outside(typed, typed);
    await act(() => vi.advanceTimersByTimeAsync(299));
    await outside(typed);
    await act(() => vi.advanceTimersByTimeAsync(299));
    expect(saves.checkOutside).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(saves.checkOutside).toHaveBeenCalledTimes(1);
  });

  it("does not stop at a name in between", async () => {
    const { saves, outside, openPath } = await setup();
    await outside(
      { type: "delete", path: "/projects/shop/parts", movedTo: "/projects/shop/lib" },
      { type: "delete", path: "/projects/shop/lib/a.krs", movedTo: "/projects/shop/lib/b.krs" },
    );
    expect(openPath()).toBe("/projects/shop/lib/b.krs");
    expect(saves.follow.mock.calls).toEqual([
      ["/projects/shop/parts", "/projects/shop/lib"],
      ["/projects/shop/lib/a.krs", "/projects/shop/lib/b.krs"],
    ]);
    expect(saves.checkOutside).toHaveBeenCalledTimes(2);
  });

  it("follows a rename only after the deletion before it is dealt with", async () => {
    const { saves, outside, openPath } = await setup();
    let settle = () => {};
    saves.settleAt.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    await outside(
      { type: "delete", path: "/projects/shop/old.krs" },
      { type: "delete", path: OPEN, movedTo: "/projects/shop/b.krs" },
    );
    expect(openPath()).toBe(OPEN);
    await act(async () => settle());
    expect(openPath()).toBe("/projects/shop/b.krs");
  });

  it("closes a deleted file, but not one that is there again", async () => {
    const { store, outside, openPath } = await setup();
    const deleted: OutsideEvent = { type: "delete", path: "/projects/shop/parts" };
    await outside(deleted);
    expect(openPath()).toBe(OPEN);
    await store.delete(OPEN);
    await outside(deleted);
    expect(openPath()).not.toBe(OPEN);
  });

  it("keeps the file open when nobody can tell whether it is there", async () => {
    const { store, outside, openPath } = await setup();
    vi.spyOn(store, "exists").mockRejectedValue(new Error("store failed"));
    await outside({ type: "delete", path: OPEN });
    expect(openPath()).toBe(OPEN);
  });

  it("looks again when a key was pressed while it looked", async () => {
    const { store, saves, outside, openPath } = await setup();
    await store.delete(OPEN);
    let edits = 0;
    saves.editsOf.mockImplementation(() => edits);
    vi.spyOn(store, "exists").mockImplementationOnce(async () => {
      edits = 1;
      // That edit is saved, and makes the file again.
      await store.writeFile(OPEN, "typed");
      return false;
    });
    await outside({ type: "delete", path: OPEN });
    expect(saves.settleAt).toHaveBeenCalledTimes(2);
    expect(openPath()).toBe(OPEN);
  });

  it("looks again when another file was opened while it looked", async () => {
    const { store, saves, result, outside, openPath } = await setup();
    const entry = "/projects/shop/parts/b.krs";
    await store.delete(OPEN);
    vi.spyOn(store, "exists").mockImplementationOnce(async () => {
      result.current.dispatch({ type: "SELECT_FILE", path: entry, content: "" });
      // Typed there, and saved.
      await store.writeFile(entry, "typed");
      return false;
    });
    await outside({ type: "delete", path: "/projects/shop/parts" });
    expect(saves.settleAt).toHaveBeenCalledTimes(2);
    expect(openPath()).toBe(entry);
  });

  it("leaves a deleted project at once, also while a deletion in it waits", async () => {
    const { saves, navigateToProject, result, outside } = await setup();
    let settle = () => {};
    saves.settleAt.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    await outside(
      { type: "delete", path: OPEN },
      { type: "delete", path: OPEN, movedTo: "/projects/shop/b.krs" },
      { type: "delete", path: SHOP.rootPath },
    );
    expect(saves.drop).toHaveBeenCalledWith(SHOP.rootPath);
    expect(result.current.state.projects).toEqual([BLOG]);
    expect(navigateToProject.mock.calls).toEqual([[BLOG]]);

    await act(async () => settle());
    expect(saves.follow).not.toHaveBeenCalled();
  });

  it("reads the project list, and keeps the one it has, and says so, when that fails", async () => {
    const { store, reportError, result, outside } = await setup();
    const listed: OutsideEvent = { type: "change", path: META_PATH };
    const renamed = [project("shop", "Store"), BLOG, project("new")];
    await store.writeFile(META_PATH, JSON.stringify(renamed));
    await outside(listed);
    await waitFor(() => expect(result.current.state.projects).toEqual(renamed));
    expect(result.current.state.currentProject?.name).toBe("Store");
    expect(result.current.state.currentFilePath).toBe(OPEN);

    vi.spyOn(store, "readFile").mockRejectedValue(new Error("store failed"));
    await outside(listed);
    expect(result.current.state.projects).toEqual(renamed);
    expect(reportError).toHaveBeenCalledWith("⚠ Failed to read the project list: store failed");
  });

  it("opens the first project made after the last was deleted", async () => {
    const { store, navigateToProject, result, outside } = await setup([SHOP]);
    await outside({ type: "delete", path: SHOP.rootPath });
    expect(result.current.state.currentProject).toBeNull();
    expect(navigateToProject).not.toHaveBeenCalled();
    await store.writeFile(META_PATH, JSON.stringify([BLOG]));
    await outside({ type: "change", path: META_PATH });
    await waitFor(() => expect(navigateToProject.mock.calls).toEqual([[BLOG]]));
  });

  it("does not list a deleted project again from a list written before", async () => {
    const { navigateToProject, result, outside } = await setup([SHOP]);
    // The store still has the old list: the other tab writes it after the deletion.
    await outside({ type: "delete", path: SHOP.rootPath }, { type: "change", path: META_PATH });
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(result.current.state.projects).toEqual([]);
    expect(navigateToProject).not.toHaveBeenCalled();
  });

  it("follows what happened while the app was starting once it has", async () => {
    const { result, outside, openPath } = await setup([SHOP], true);
    await outside({ type: "delete", path: OPEN, movedTo: "/projects/shop/b.krs" });
    expect(openPath()).toBe(OPEN);
    await act(async () => result.current.dispatch({ type: "SET_LOADING", loading: false }));
    expect(openPath()).toBe("/projects/shop/b.krs");
  });

  it("reads the diagram and the list on coming back, for what nobody told of", async () => {
    const { store, recompile, result } = await setup();
    await store.writeFile(META_PATH, JSON.stringify([SHOP]));
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(recompile).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.state.projects).toEqual([SHOP]));
  });
});

/** The editor's saves over the store, and what follows the other tab, as in the app. */
async function setupEditor() {
  const store = new InMemoryFileSystemProvider();
  await store.writeFile(META_PATH, JSON.stringify([SHOP]));
  let send: (event: OutsideEvent) => void = () => {};
  const fs = new ObservableFileSystemProvider(store, {
    send: () => {},
    listen: (callback) => {
      send = callback;
      return { dispose: () => {} };
    },
  });
  const pm = new ProjectManager(fs);
  const reportError = noop;
  const { result } = renderHook(() => {
    const [state, dispatch] = useReducer(appReducer, {
      ...initialState,
      loading: false,
      projects: [SHOP],
      currentProject: SHOP,
    });
    const { currentFilePath, fileContent, loadedFile } = state;
    const { selectFile, followFileChange } = useFileSelection(fs, dispatch);
    const editorSavesRef = useRef<EditorSaves | null>(null);
    const doc = useEditorDocument({
      fs,
      currentFilePath,
      fileContent,
      loadedFile,
      dispatch,
      recompile: noop,
      savesRef: editorSavesRef,
    });
    useFollowOtherTabs({
      fs,
      pm,
      state,
      dispatch,
      navigateToProject: noop,
      followFileChange,
      editorSavesRef,
      reportError,
    });
    return { state, selectFile, doc, savesRef: editorSavesRef };
  }, inEnglish);
  const outside = (...events: OutsideEvent[]) =>
    act(async () => {
      for (const event of events) send(event);
    });
  return { store, result, outside };
}

// The tab was asleep, or held by a confirmation, and hears of both at once.
describe("another file has taken the name of the open one", () => {
  const A = "/projects/shop/a.krs";
  const B = "/projects/shop/b.krs";

  it("is loaded, not taken for what the editor already shows", async () => {
    const { store, result, outside } = await setupEditor();
    await store.writeFile(A, "AAA");
    await store.writeFile(B, "BBB");
    await act(() => result.current.selectFile(B));
    await act(() => result.current.selectFile(A));

    await store.writeFile(A, "BBB");
    await store.delete(B);
    await outside({ type: "delete", path: A }, { type: "delete", path: B, movedTo: A });

    await waitFor(() => expect(result.current.state.fileContent).toBe("BBB"));
    await act(async () => void (await result.current.doc.handleEditorChange("BBB typed")));
    expect(await store.readFile(A)).toBe("BBB typed");
  });

  it("waits for a save begun during the wait for another", async () => {
    const { store, result } = await setupEditor();
    await store.writeFile(A, "AAA");
    await act(() => result.current.selectFile(A));
    const write = store.writeFile.bind(store);
    const goOn: Array<() => void> = [];
    vi.spyOn(store, "writeFile").mockImplementation(async (path, content) => {
      await new Promise<void>((resolve) => goOn.push(resolve));
      await write(path, content);
    });
    await act(async () => void result.current.doc.handleEditorChange("one"));
    await waitFor(() => expect(goOn).toHaveLength(1));
    let settled = false;
    const waiting = result.current.savesRef.current?.settleAt(A).then(() => (settled = true));
    await act(async () => void result.current.doc.handleEditorChange("two"));
    await act(async () => goOn[0]());
    await waitFor(() => expect(goOn).toHaveLength(2));
    expect(settled).toBe(false);
    await act(async () => goOn[1]());
    await waiting;
    expect(await store.readFile(A)).toBe("two");
  });
});
