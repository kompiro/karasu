// @vitest-environment jsdom
import { useReducer } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { appReducer, initialState } from "../state/app-reducer.js";
import { useFileSelection } from "./useFileSelection.js";
import { useFileTreeOps } from "./useFileTreeOps.js";
import { useOpenFileTracking } from "./useOpenFileTracking.js";

afterEach(cleanup);

/** The editor state and the tree's operations, wired as in `ProjectModeApp`. */
async function setup(files: string[], open: string) {
  const fs = new InMemoryFileSystemProvider();
  for (const file of files) await fs.writeFile(`/p/${file}`, `content of ${file}`);
  const { result } = renderHook(() => {
    const [state, dispatch] = useReducer(appReducer, initialState);
    const { selectFile } = useFileSelection(fs, dispatch);
    const { handleFileDeleted, handleFileRenamed } = useOpenFileTracking({
      currentFilePath: state.currentFilePath,
      dispatch,
      selectFile,
    });
    const ops = useFileTreeOps({
      fs,
      reload: async () => {},
      onFileDeleted: handleFileDeleted,
      onFileRenamed: handleFileRenamed,
      confirm: () => true,
    });
    return { state, dispatch, selectFile, ops };
  });
  const select = (file: string) =>
    act(async () => void (await result.current.selectFile(`/p/${file}`)));
  await select(open);
  return { fs, result, select, state: () => result.current.state };
}

describe("useOpenFileTracking (#4082)", () => {
  it("moves the open file along with its folder, at any depth", async () => {
    const { fs, result, state } = await setup(["src/sub/a.krs"], "src/sub/a.krs");

    await act(async () => void (await result.current.ops.renameItem("/p/src", "lib", "directory")));

    expect(state().currentFilePath).toBe("/p/lib/sub/a.krs");
    expect(state().fileContent).toBe("content of src/sub/a.krs");
    expect(state().lastKrsFilePath).toBe("/p/lib/sub/a.krs");
    expect(await fs.exists("/p/src")).toBe(false);
  });

  it("clears the editor when the folder of the open file is deleted", async () => {
    const { result, state } = await setup(["src/sub/a.krs", "index.krs"], "src/sub/a.krs");

    await act(async () => void (await result.current.ops.deleteItem("/p/src")));

    expect(state().currentFilePath).toBe("");
    expect(state().fileContent).toBe("");
    expect(state().lastKrsFilePath).toBeNull();
  });

  it.each(["src2/a.krs", "src.krs", "other/src/a.krs"])(
    "leaves the open %s alone when src is renamed or deleted",
    async (open) => {
      const { result, state } = await setup(["src/a.krs", open], open);
      act(() => result.current.dispatch({ type: "UPDATE_FILE_CONTENT", content: "unsaved" }));

      await act(
        async () => void (await result.current.ops.renameItem("/p/src", "lib", "directory")),
      );
      await act(async () => void (await result.current.ops.deleteItem("/p/lib")));

      expect(state().currentFilePath).toBe(`/p/${open}`);
      expect(state().fileContent).toBe("unsaved");
      expect(state().lastKrsFilePath).toBe(`/p/${open}`);
    },
  );

  it("follows the file that is open when the rename ends, not when it started", async () => {
    const { fs, result, select, state } = await setup(["src/a.krs", "src/b.krs"], "src/a.krs");
    const readDir = fs.readDir.bind(fs);
    let copy = (): void => {};
    const held = new Promise<void>((resolve) => (copy = resolve));
    fs.readDir = async (path) => {
      await held;
      return readDir(path);
    };

    const rename = result.current.ops.renameItem("/p/src", "lib", "directory");
    await select("src/b.krs");
    await act(async () => {
      copy();
      await rename;
    });

    expect(state().currentFilePath).toBe("/p/lib/b.krs");
  });

  // The diagram is drawn from the last `.krs` while a style sheet is open.
  it("moves the diagram's entry and the compared file while another file is open", async () => {
    const files = ["src/a.krs", "src/old.krs", "index.krs.style"];
    const { result, select, state } = await setup(files, "src/a.krs");
    await select("index.krs.style");
    act(() =>
      result.current.dispatch({
        type: "SET_COMPARE_SOURCE",
        source: { kind: "file", path: "/p/src/old.krs" },
      }),
    );

    await act(async () => void (await result.current.ops.renameItem("/p/src", "lib", "directory")));
    expect(state().currentFilePath).toBe("/p/index.krs.style");
    expect(state().lastKrsFilePath).toBe("/p/lib/a.krs");
    expect(state().compareSource).toEqual({ kind: "file", path: "/p/lib/old.krs" });

    await act(async () => void (await result.current.ops.deleteItem("/p/lib")));
    expect(state().currentFilePath).toBe("/p/index.krs.style");
    expect(state().lastKrsFilePath).toBeNull();
    expect(state().compareSource).toBeNull();
  });
});
