// @vitest-environment jsdom
import { StrictMode, createElement, useReducer } from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, renderHook, cleanup, waitFor } from "@testing-library/react";
import {
  CLIENT_MCP_PROJECT,
  EC_PLATFORM_PROJECTS,
  EC_PLATFORM_PROJECTS_EN,
  FACET_STYLING_PROJECT,
  FEATURE_SAMPLES_PROJECT,
  GETTING_STARTED_PROJECT,
  GETTING_STARTED_PROJECT_EN,
  InMemoryFileSystemProvider,
  MULTI_FILE_SYSTEM_PROJECT,
  MULTI_FILE_SYSTEM_PROJECT_EN,
  type Project,
} from "@karasu-tools/core";
import { appReducer, initialState } from "../state/app-reducer.js";
import { useFileSelection } from "./useFileSelection.js";
import { useProjectInitialization } from "./useProjectInitialization.js";
import { LAST_PROJECT_KEY, useProjectNavigation } from "./useProjectNavigation.js";
import { ProjectManager } from "../fs/project-manager.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function makeProject(id: string, name = `Project ${id}`): Project {
  return {
    id,
    name,
    rootPath: `/projects/${id}`,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

function makePm(listResult: Project[] = []): ProjectManager {
  let counter = 0;
  const stored = [...listResult];
  return {
    listProjects: vi.fn<() => Promise<Project[]>>(async () => [...stored]),
    createProject: vi.fn<(name: string, files?: unknown) => Promise<Project>>(async (name) => {
      counter += 1;
      const project = makeProject(`p${counter}`, name);
      stored.push(project);
      return project;
    }),
    renameProject: vi.fn<() => Promise<Project>>(),
    deleteProject: vi.fn<() => Promise<void>>(),
  } as unknown as ProjectManager;
}

describe("useProjectInitialization — bootstrap", () => {
  it("seeds the Japanese Getting Started + ec-platform when locale is 'ja'", async () => {
    localStorage.setItem("karasu-locale", "ja");
    const pm = makePm([]);
    const dispatch = vi.fn<(action: unknown) => void>();
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});

    renderHook(() =>
      useProjectInitialization({
        pm,
        fs: new InMemoryFileSystemProvider(),
        dispatch,
        currentProject: null,
        selectFile,
      }),
    );

    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "SET_PROJECTS" })),
    );

    // Getting Started first, then one createProject per ec-platform example,
    // then the client-mcp sample, the multi-file-system sample, the
    // feature-samples catalog, and finally the facet-styling pair (#2175).
    const expectedCalls = 1 + EC_PLATFORM_PROJECTS.length + 4;
    expect(pm.createProject).toHaveBeenCalledTimes(expectedCalls);
    expect(pm.createProject).toHaveBeenNthCalledWith(
      1,
      GETTING_STARTED_PROJECT.name,
      GETTING_STARTED_PROJECT.files,
    );
    // The ec-platform drill-down is seeded as the Japanese variant.
    expect(pm.createProject).toHaveBeenNthCalledWith(
      2,
      EC_PLATFORM_PROJECTS[0].name,
      EC_PLATFORM_PROJECTS[0].files,
    );
    expect(pm.createProject).toHaveBeenNthCalledWith(
      1 + EC_PLATFORM_PROJECTS.length + 1,
      CLIENT_MCP_PROJECT.name,
      CLIENT_MCP_PROJECT.files,
    );
    expect(pm.createProject).toHaveBeenNthCalledWith(
      1 + EC_PLATFORM_PROJECTS.length + 2,
      MULTI_FILE_SYSTEM_PROJECT.name,
      MULTI_FILE_SYSTEM_PROJECT.files,
    );
    expect(pm.createProject).toHaveBeenNthCalledWith(
      1 + EC_PLATFORM_PROJECTS.length + 3,
      FEATURE_SAMPLES_PROJECT.name,
      FEATURE_SAMPLES_PROJECT.files,
    );
    // Locale-matched like the rest, and seeded as a pair — the `.krs.style` is
    // the subject of this example, so a seed that dropped it would produce a
    // project that opens and demonstrates nothing (#2175).
    expect(pm.createProject).toHaveBeenLastCalledWith(FACET_STYLING_PROJECT.name, [
      expect.objectContaining({ path: "index.krs" }),
      expect.objectContaining({ path: "facets.krs.style" }),
    ]);

    const setProjectsCall = dispatch.mock.calls.find(
      (c) => (c[0] as { type: string }).type === "SET_PROJECTS",
    );
    expect(setProjectsCall).toBeDefined();
    const projects = (setProjectsCall![0] as { projects: Project[] }).projects;
    expect(projects).toHaveLength(expectedCalls);
    expect(projects[0].name).toBe(GETTING_STARTED_PROJECT.name);
    expect(projects[projects.length - 1].name).toBe(FACET_STYLING_PROJECT.name);

    expect(dispatch).toHaveBeenCalledWith({ type: "SET_LOADING", loading: false });
  });

  it("seeds the English Getting Started + ec-platform + multi-file-system when locale is 'en'", async () => {
    localStorage.setItem("karasu-locale", "en");
    const pm = makePm([]);
    const dispatch = vi.fn<(action: unknown) => void>();
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});

    renderHook(() =>
      useProjectInitialization({
        pm,
        fs: new InMemoryFileSystemProvider(),
        dispatch,
        currentProject: null,
        selectFile,
      }),
    );

    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "SET_PROJECTS" })),
    );

    expect(pm.createProject).toHaveBeenNthCalledWith(
      1,
      GETTING_STARTED_PROJECT_EN.name,
      GETTING_STARTED_PROJECT_EN.files,
    );
    // #1777: the ec-platform drill-down is locale-matched too — en gets the
    // English variant (same stage names, English-labeled content).
    expect(pm.createProject).toHaveBeenNthCalledWith(
      2,
      EC_PLATFORM_PROJECTS_EN[0].name,
      EC_PLATFORM_PROJECTS_EN[0].files,
    );
    // #1642: the multi-file-system seed is locale-matched like Getting Started.
    expect(pm.createProject).toHaveBeenNthCalledWith(
      1 + EC_PLATFORM_PROJECTS_EN.length + 2,
      MULTI_FILE_SYSTEM_PROJECT_EN.name,
      MULTI_FILE_SYSTEM_PROJECT_EN.files,
    );
  });

  it("uses the existing project list without seeding when it is non-empty", async () => {
    const existing = [makeProject("abc"), makeProject("xyz")];
    const pm = makePm(existing);
    const dispatch = vi.fn<(action: unknown) => void>();
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});

    renderHook(() =>
      useProjectInitialization({
        pm,
        fs: new InMemoryFileSystemProvider(),
        dispatch,
        currentProject: null,
        selectFile,
      }),
    );

    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_PROJECTS", projects: existing }),
    );
    expect(pm.createProject).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_LOADING", loading: false });
  });

  it("sweeps stale .karasu-paste-compare.krs files from every project on startup (Issue #739)", async () => {
    const existing = [makeProject("abc"), makeProject("xyz")];
    const fs = new InMemoryFileSystemProvider();
    await fs.mkdir("/projects");
    await fs.mkdir("/projects/abc");
    await fs.mkdir("/projects/xyz");
    await fs.writeFile("/projects/abc/index.krs", "system A {}");
    await fs.writeFile("/projects/abc/.karasu-paste-compare.krs", "stale");
    await fs.writeFile("/projects/xyz/.karasu-paste-compare.krs", "stale");
    const pm = makePm(existing);
    const dispatch = vi.fn<(action: unknown) => void>();
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});

    renderHook(() =>
      useProjectInitialization({ pm, fs, dispatch, currentProject: null, selectFile }),
    );

    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_LOADING", loading: false }),
    );
    expect(await fs.exists("/projects/abc/.karasu-paste-compare.krs")).toBe(false);
    expect(await fs.exists("/projects/xyz/.karasu-paste-compare.krs")).toBe(false);
    // Untouched: non-paste files in the project remain.
    expect(await fs.exists("/projects/abc/index.krs")).toBe(true);
  });

  // #1530: a throw during bootstrap (OPFS unavailable, quota, corrupt metadata)
  // must surface an error and still clear loading — never hang on "Loading…".
  it("dispatches SET_INIT_ERROR and clears loading when listProjects throws", async () => {
    const pm = makePm([]);
    (pm.listProjects as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("OPFS unavailable"));
    const dispatch = vi.fn<(action: unknown) => void>();
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});

    renderHook(() =>
      useProjectInitialization({
        pm,
        fs: new InMemoryFileSystemProvider(),
        dispatch,
        currentProject: null,
        selectFile,
      }),
    );

    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({
        type: "SET_INIT_ERROR",
        error: "OPFS unavailable",
      }),
    );
    // Loading is always cleared (finally), so the app cannot hang.
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_LOADING", loading: false });
    expect(pm.createProject).not.toHaveBeenCalled();
  });

  // #4091: read as "no index yet", the failure would seed the defaults and save
  // an index without the visitor's projects.
  it("shows the error and writes nothing when the look at the project index fails", async () => {
    const fs = new InMemoryFileSystemProvider();
    const pm = new ProjectManager(fs);
    const own = await pm.createProject("Mine");
    vi.spyOn(fs, "exists").mockRejectedValueOnce(new Error("storage is locked"));
    const writeFile = vi.spyOn(fs, "writeFile");
    const dispatch = vi.fn<(action: unknown) => void>();
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});

    renderHook(() =>
      useProjectInitialization({ pm, fs, dispatch, currentProject: null, selectFile }),
    );

    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_LOADING", loading: false }),
    );
    expect(dispatch).toHaveBeenCalledWith({ type: "SET_INIT_ERROR", error: "storage is locked" });
    expect(writeFile).not.toHaveBeenCalled();
    expect(await pm.listProjects()).toEqual([own]);
  });

  // #1530: React StrictMode double-invokes effects in dev; the guard must keep
  // the defaults from being seeded twice.
  it("seeds only once under StrictMode's double effect invocation", async () => {
    const pm = makePm([]);
    const dispatch = vi.fn<(action: unknown) => void>();
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});
    const fs = new InMemoryFileSystemProvider();

    renderHook(
      () => useProjectInitialization({ pm, fs, dispatch, currentProject: null, selectFile }),
      { wrapper: ({ children }) => createElement(StrictMode, null, children) },
    );

    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_LOADING", loading: false }),
    );
    const expectedSeedCalls = 1 + EC_PLATFORM_PROJECTS.length + 4;
    expect(pm.createProject).toHaveBeenCalledTimes(expectedSeedCalls);
  });
});

describe("useProjectInitialization — project switch", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("persists the current project id to localStorage and auto-selects index.krs", async () => {
    const pm = makePm([]);
    const dispatch = vi.fn<(action: unknown) => void>();
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});
    const project = makeProject("abc");

    renderHook(() =>
      useProjectInitialization({
        pm,
        fs: new InMemoryFileSystemProvider(),
        dispatch,
        currentProject: project,
        selectFile,
      }),
    );

    await waitFor(() => expect(selectFile).toHaveBeenCalled());
    expect(localStorage.getItem(LAST_PROJECT_KEY)).toBe("abc");
    expect(selectFile).toHaveBeenCalledWith("/projects/abc/index.krs");
  });

  // #3598: the file a deep link names is the boot's first, so nothing opens
  // over it once the hash has been restored. It is handed over, not read back
  // from the URL: a child's effect may already have rewritten the hash
  // without `?file=` by the time this runs.
  it("opens the boot's file on the boot's switch, and index.krs on later ones", async () => {
    history.replaceState(null, "", "/projects/abc#krs-system-root");
    const bootFile = { current: "/projects/abc/planned.krs" as string | null };
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});
    const { rerender } = renderHook(
      ({ project }: { project: Project }) =>
        useProjectInitialization({
          pm: makePm([]),
          fs: new InMemoryFileSystemProvider(),
          dispatch: vi.fn<(action: unknown) => void>(),
          currentProject: project,
          selectFile,
          bootFile,
        }),
      { initialProps: { project: makeProject("abc") } },
    );
    await waitFor(() =>
      expect(selectFile).toHaveBeenCalledWith(
        "/projects/abc/planned.krs",
        "/projects/abc/index.krs",
      ),
    );

    rerender({ project: makeProject("def") });
    await waitFor(() => expect(selectFile).toHaveBeenCalledWith("/projects/def/index.krs"));
    expect(selectFile).toHaveBeenCalledTimes(2);
    history.replaceState(null, "", "/");
  });

  // #4056: the reducer replaces the project object on a rename. Only another
  // project is a switch.
  it("keeps the open file when the open project is renamed", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/projects/abc/index.krs", "index");
    await fs.writeFile("/projects/abc/b.krs", "b");
    await fs.writeFile("/projects/def/index.krs", "def index");
    const pm = makePm([makeProject("abc"), makeProject("def")]);
    const { result } = renderHook(() => {
      const [state, dispatch] = useReducer(appReducer, initialState);
      const selection = useFileSelection(fs, dispatch);
      useProjectInitialization({
        pm,
        fs,
        dispatch,
        currentProject: state.currentProject,
        selectFile: selection.selectFile,
      });
      return { state, dispatch, selection };
    });
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
    await settle();
    act(() =>
      result.current.dispatch({ type: "SET_CURRENT_PROJECT", project: makeProject("abc") }),
    );
    await settle();
    await act(() => result.current.selection.selectFile("/projects/abc/b.krs"));
    act(() => result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "org" }));

    act(() => result.current.dispatch({ type: "RENAME_PROJECT", id: "abc", name: "Renamed" }));
    await settle();
    expect(result.current.state.currentProject?.name).toBe("Renamed");
    expect(result.current.state.currentFilePath).toBe("/projects/abc/b.krs");
    expect(result.current.state.activeView).toBe("org");

    act(() =>
      result.current.dispatch({ type: "SET_CURRENT_PROJECT", project: makeProject("def") }),
    );
    await settle();
    expect(result.current.state.currentFilePath).toBe("/projects/def/index.krs");
  });

  // The command palette's project picker offers the open project too.
  it.each([false, true])(
    "keeps the open file when the open project is picked again (renamed: %s)",
    async (renamed) => {
      history.replaceState(null, "", "/projects/abc");
      const fs = new InMemoryFileSystemProvider();
      await fs.writeFile("/projects/abc/index.krs", "index");
      await fs.writeFile("/projects/abc/b.krs", "b");
      const pm = makePm([makeProject("abc")]);
      const { result } = renderHook(() => {
        const [state, dispatch] = useReducer(appReducer, initialState);
        const selection = useFileSelection(fs, dispatch);
        const navigation = useProjectNavigation(state.projects, state.currentProject, dispatch);
        useProjectInitialization({
          pm,
          fs,
          dispatch,
          currentProject: state.currentProject,
          selectFile: selection.selectFile,
          bootFile: navigation.bootFile,
        });
        return { state, dispatch, selection, navigation };
      });
      const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
      await settle();
      expect(result.current.state.currentFilePath).toBe("/projects/abc/index.krs");
      await act(() => result.current.selection.selectFile("/projects/abc/b.krs"));
      if (renamed) {
        act(() => result.current.dispatch({ type: "RENAME_PROJECT", id: "abc", name: "Renamed" }));
        await settle();
      }

      act(() => result.current.navigation.navigateToProject(result.current.state.projects[0]));
      await settle();
      expect(result.current.state.currentFilePath).toBe("/projects/abc/b.krs");
      expect(result.current.state.fileContent).toBe("b");
      history.replaceState(null, "", "/");
    },
  );

  it("is a no-op when currentProject is null", async () => {
    const pm = makePm([makeProject("a")]);
    const dispatch = vi.fn<(action: unknown) => void>();
    const selectFile = vi.fn<(path: string) => Promise<void>>(async () => {});

    renderHook(() =>
      useProjectInitialization({
        pm,
        fs: new InMemoryFileSystemProvider(),
        dispatch,
        currentProject: null,
        selectFile,
      }),
    );

    // Wait for bootstrap to settle so we can assert the switch-effect did not fire.
    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({ type: "SET_LOADING", loading: false }),
    );
    expect(selectFile).not.toHaveBeenCalled();
    expect(localStorage.getItem(LAST_PROJECT_KEY)).toBeNull();
  });
});
