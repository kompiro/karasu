// @vitest-environment jsdom
import { useReducer } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
    const { selectFile, followFileChange } = useFileSelection(fs, dispatch);
    const { handleFileDeleted, handleFileRenamed, handleFileRenameStart } = useOpenFileTracking({
      fs,
      currentFilePath: state.currentFilePath,
      fileContent: state.fileContent,
      dispatch,
      selectFile,
      followFileChange,
    });
    const ops = useFileTreeOps({
      fs,
      reload: async () => {},
      onFileDeleted: handleFileDeleted,
      onFileRenamed: handleFileRenamed,
      onFileRenameStart: handleFileRenameStart,
      confirm: () => true,
    });
    return { state, dispatch, selectFile, ops };
  });
  const select = (file: string) =>
    act(async () => void (await result.current.selectFile(`/p/${file}`)));
  /** An edit and its auto-save, as the editor does them. */
  const type = (content: string) =>
    act(async () => {
      result.current.dispatch({ type: "UPDATE_FILE_CONTENT", content });
      await fs.writeFile(result.current.state.currentFilePath!, content);
    });
  await select(open);
  return { fs, result, select, type, state: () => result.current.state };
}

/** Holds the next call of `method`, and lets it run once the returned function is called. */
function holdNext(fs: InMemoryFileSystemProvider, method: "readDir" | "readFile" | "delete") {
  const original = fs[method].bind(fs) as (path: string) => Promise<never>;
  let release = (): void => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  vi.spyOn(fs, method).mockImplementationOnce(async (path: string) => {
    await held;
    return original(path);
  });
  return release;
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
    const copy = holdNext(fs, "readDir");

    const rename = result.current.ops.renameItem("/p/src", "lib", "directory");
    await select("src/b.krs");
    await act(async () => {
      copy();
      await rename;
    });

    expect(state().currentFilePath).toBe("/p/lib/b.krs");
  });

  // The copy was made before the edit, whose save went to the old path.
  it.each([
    ["the file", "/p/src/a.krs", "b.krs", "file", "/p/src/b.krs"],
    ["its folder", "/p/src", "lib", "directory", "/p/lib/a.krs"],
  ] as const)(
    "keeps what was typed while %s was being renamed, and saves it under the new name",
    async (_what, from, to, kind, movedPath) => {
      const { fs, result, type, state } = await setup(["src/a.krs"], "src/a.krs");
      const finish = holdNext(fs, "delete");

      const rename = result.current.ops.renameItem(from, to, kind);
      await vi.waitFor(() => expect(fs.delete).toHaveBeenCalled());
      await type("typed meanwhile");
      await act(async () => {
        finish();
        await rename;
      });

      expect(state().currentFilePath).toBe(movedPath);
      expect(state().fileContent).toBe("typed meanwhile");
      expect(await fs.readFile(movedPath)).toBe("typed meanwhile");
      expect(await fs.exists("/p/src/a.krs")).toBe(false);
    },
  );

  // Edits made before the rename are saved and copied by then. Writing the
  // buffer again could put it over a newer write the editor did not see.
  it("writes nothing over the moved file when nothing was typed meanwhile", async () => {
    const { fs, result, type, state } = await setup(["a.krs"], "a.krs");
    await type("typed before");
    await fs.writeFile("/p/a.krs", "written from elsewhere");

    await act(async () => void (await result.current.ops.renameItem("/p/a.krs", "b.krs", "file")));

    expect(state().currentFilePath).toBe("/p/b.krs");
    expect(await fs.readFile("/p/b.krs")).toBe("written from elsewhere");
  });

  it("reads the moved file when it was opened after its old path was gone", async () => {
    const { fs, result, select, state } = await setup(["src/a.krs", "index.krs"], "index.krs");
    const remove = fs.delete.bind(fs);
    let finish = (): void => {};
    vi.spyOn(fs, "delete").mockImplementationOnce(async (path) => {
      await remove(path);
      await new Promise<void>((resolve) => (finish = resolve));
    });

    const rename = result.current.ops.renameItem("/p/src", "lib", "directory");
    await vi.waitFor(async () => expect(await fs.exists("/p/src")).toBe(false));
    await select("src/a.krs");
    expect(state().fileContent).toBe("");
    await act(async () => {
      finish();
      await rename;
    });

    expect(state().currentFilePath).toBe("/p/lib/a.krs");
    expect(state().fileContent).toBe("content of src/a.krs");
    expect(await fs.readFile("/p/lib/a.krs")).toBe("content of src/a.krs");
  });

  it("opens a file still being read when its folder was renamed, under the new name", async () => {
    const { fs, result, state } = await setup(["src/a.krs", "index.krs"], "index.krs");
    const read = holdNext(fs, "readFile");
    const selection = result.current.selectFile("/p/src/a.krs");

    await act(async () => void (await result.current.ops.renameItem("/p/src", "lib", "directory")));
    await act(async () => {
      read();
      expect(await selection).toBe("superseded");
    });

    expect(state().currentFilePath).toBe("/p/lib/a.krs");
    expect(state().fileContent).toBe("content of src/a.krs");
  });

  it("does not open a file still being read when its folder was deleted", async () => {
    const { fs, result, state } = await setup(["src/a.krs", "index.krs"], "index.krs");
    const read = holdNext(fs, "readFile");
    const selection = result.current.selectFile("/p/src/a.krs");

    await act(async () => void (await result.current.ops.deleteItem("/p/src")));
    await act(async () => {
      read();
      expect(await selection).toBe("superseded");
    });

    expect(state().currentFilePath).toBe("/p/index.krs");
    expect(state().fileContent).toBe("content of index.krs");
  });

  it("lets a file picked while the open one was being renamed open all the same", async () => {
    const { fs, result, select, state } = await setup(["src/a.krs", "src/b.krs", "c.krs"], "c.krs");
    const finish = holdNext(fs, "delete");
    const rename = result.current.ops.renameItem("/p/src", "lib", "directory");
    await select("src/a.krs");
    const read = holdNext(fs, "readFile");
    const selection = result.current.selectFile("/p/c.krs");
    await act(async () => {
      finish();
      await rename;
    });
    await act(async () => {
      read();
      expect(await selection).toBe("opened");
    });

    expect(state().currentFilePath).toBe("/p/c.krs");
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
