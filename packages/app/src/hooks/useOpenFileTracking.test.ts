// @vitest-environment jsdom
import { useCallback, useReducer } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import { appReducer, initialState } from "../state/app-reducer.js";
import { useEditorDocument } from "./useEditorDocument.js";
import { useFileSelection } from "./useFileSelection.js";
import { useFileTreeOps } from "./useFileTreeOps.js";
import { useOpenFileTracking } from "./useOpenFileTracking.js";

afterEach(cleanup);

const recompile = () => {};

/** The editor and the tree's operations over one store, wired as in `ProjectModeApp`. */
async function setup(files: string[], open: string) {
  const store = new InMemoryFileSystemProvider();
  for (const file of files) await store.writeFile(`/p/${file}`, `content of ${file}`);
  const fs = new ObservableFileSystemProvider(store);
  const { result } = renderHook(() => {
    const [state, dispatch] = useReducer(appReducer, initialState);
    const { currentFilePath, fileContent } = state;
    const { selectFile, followFileChange, readAfterCopy } = useFileSelection(fs, dispatch);
    const editor = useEditorDocument({ fs, currentFilePath, fileContent, dispatch, recompile });
    const tracking = useOpenFileTracking({
      currentFilePath,
      fileContent,
      dispatch,
      followFileChange,
      readAfterCopy,
      saveBuffer: useCallback(async () => {
        const { editor: latest, state: committed } = result.current;
        await latest.handleEditorChange(committed.fileContent);
      }, []),
    });
    const ops = useFileTreeOps({
      fs,
      reload: async () => {},
      onFileDeleted: tracking.handleFileDeleted,
      onFileRenamed: tracking.handleFileRenamed,
      onFileRenameStart: tracking.handleFileRenameStart,
      settleSaves: editor.settleSaves,
      confirm: () => true,
    });
    return { state, dispatch, selectFile, editor, ops };
  });
  const select = (file: string) =>
    act(async () => void (await result.current.selectFile(`/p/${file}`)));
  /** Types, without waiting for the save. */
  const type = (content: string) => {
    let saved: Promise<void> = Promise.resolve();
    act(() => void (saved = result.current.editor.handleEditorChange(content)));
    return saved;
  };
  await select(open);
  return { store, fs, result, select, type, state: () => result.current.state };
}

type Store = InMemoryFileSystemProvider;

/**
 * Holds the next call of `method` on `path` before it reaches the store.
 * `asked` resolves when the call is there, and `release` lets it run; `reject` fails it.
 */
function hold(store: Store, method: "readFile" | "writeFile" | "delete", path: string) {
  // From the class: the store's own may be a hold from before.
  const original = InMemoryFileSystemProvider.prototype[method].bind(store) as (
    ...args: unknown[]
  ) => Promise<never>;
  let release = (): void => {};
  let reject = (_err: Error): void => {};
  let arrived = (): void => {};
  const held = new Promise<void>((resolve, fail) => {
    release = resolve;
    reject = fail;
  });
  const asked = new Promise<void>((resolve) => (arrived = resolve));
  let used = false;
  vi.spyOn(store, method).mockImplementation(async (...args: unknown[]) => {
    if (args[0] === path && !used) {
      used = true;
      arrived();
      await held;
    }
    return original(...args);
  });
  return { asked, release, reject };
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));

describe("useOpenFileTracking (#4082)", () => {
  it("moves the open file along with its folder, at any depth", async () => {
    const { store, result, state } = await setup(["src/sub/a.krs"], "src/sub/a.krs");

    await act(async () => void (await result.current.ops.renameItem("/p/src", "lib", "directory")));

    expect(state().currentFilePath).toBe("/p/lib/sub/a.krs");
    expect(state().fileContent).toBe("content of src/sub/a.krs");
    expect(state().lastKrsFilePath).toBe("/p/lib/sub/a.krs");
    expect(await store.exists("/p/src")).toBe(false);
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
      act(() =>
        result.current.dispatch({
          type: "UPDATE_FILE_CONTENT",
          path: `/p/${open}`,
          content: "unsaved",
        }),
      );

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
    const { store, result, select, state } = await setup(["src/a.krs", "src/b.krs"], "src/a.krs");
    const copy = hold(store, "writeFile", "/p/lib/a.krs");

    const rename = result.current.ops.renameItem("/p/src", "lib", "directory");
    await copy.asked;
    await select("src/b.krs");
    await act(async () => {
      copy.release();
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

describe("useOpenFileTracking with a file being read (#4082)", () => {
  // The read begins once the copy is past the file: one that began before would
  // have the copy wait for it, as both take their turn on the file (#4057).
  it("opens it under the new name when its folder was renamed", async () => {
    const files = ["src/a.krs", "src/z.krs", "index.krs"];
    const { store, result, state } = await setup(files, "index.krs");
    const copy = hold(store, "writeFile", "/p/lib/z.krs");
    const rename = result.current.ops.renameItem("/p/src", "lib", "directory");
    await copy.asked;
    const read = hold(store, "readFile", "/p/src/a.krs");
    const selection = result.current.selectFile("/p/src/a.krs");
    await read.asked;

    await act(async () => {
      copy.release();
      await rename;
    });
    await act(async () => {
      read.release();
      expect(await selection).toBe("superseded");
    });

    expect(state().currentFilePath).toBe("/p/lib/a.krs");
    expect(state().fileContent).toBe("content of src/a.krs");
  });

  it.each([
    ["the moved file", ["renameItem", "/p/index.krs", "main.krs", "file"], "/p/main.krs"],
    ["nothing", ["deleteItem", "/p/index.krs"], "/p/c.krs"],
  ] as const)("falls back to %s when the fallback changed", async (_what, change, expected) => {
    const { store, result, state } = await setup(["a.krs", "index.krs", "c.krs"], "c.krs");
    const read = hold(store, "readFile", "/p/a.krs");
    const selection = result.current.selectFile("/p/a.krs", "/p/index.krs");
    await read.asked;

    await act(async () => {
      if (change[0] === "renameItem")
        await result.current.ops.renameItem(change[1], change[2], change[3]);
      else await result.current.ops.deleteItem(change[1]);
    });
    read.reject(new Error("store failed"));
    await act(async () => void (await selection));
    await settle();

    expect(state().currentFilePath).toBe(expected);
  });

  it("waits for the read before it copies the file", async () => {
    const { store, result, state } = await setup(["src/a.krs", "index.krs"], "index.krs");
    const read = hold(store, "readFile", "/p/src/a.krs");
    const selection = result.current.selectFile("/p/src/a.krs");
    await read.asked;
    const rename = result.current.ops.renameItem("/p/src", "lib", "directory");
    await settle();
    expect(await store.exists("/p/lib/a.krs")).toBe(false);

    await act(async () => {
      read.release();
      expect(await selection).toBe("opened");
      await rename;
    });

    expect(state().currentFilePath).toBe("/p/lib/a.krs");
    expect(state().fileContent).toBe("content of src/a.krs");
    expect(await store.exists("/p/src")).toBe(false);
  });

  it("does not open it when its folder was deleted", async () => {
    const { store, result, state } = await setup(["src/a.krs", "index.krs"], "index.krs");
    const read = hold(store, "readFile", "/p/src/a.krs");
    const selection = result.current.selectFile("/p/src/a.krs");
    await read.asked;

    await act(async () => void (await result.current.ops.deleteItem("/p/src")));
    await act(async () => {
      read.release();
      expect(await selection).toBe("superseded");
    });

    expect(state().currentFilePath).toBe("/p/index.krs");
    expect(state().fileContent).toBe("content of index.krs");
  });
});

describe("useOpenFileTracking while the visitor types (#4082)", () => {
  // The copy of `a.krs` is on disk, and `z.krs` holds the rename up.
  async function duringTheCopy() {
    const files = ["src/a.krs", "src/z.krs", "c.krs"];
    const app = await setup(files, "src/a.krs");
    const copy = hold(app.store, "writeFile", "/p/lib/z.krs");
    const rename = app.result.current.ops.renameItem("/p/src", "lib", "directory");
    await copy.asked;
    const finish = async () => {
      await act(async () => {
        copy.release();
        expect(await rename).toBeNull();
      });
      await settle();
    };
    return { ...app, finish };
  }

  it("keeps what was typed during the copy, in the editor and on disk", async () => {
    const { store, type, state, finish } = await duringTheCopy();
    await type("typed meanwhile");
    await finish();

    expect(state().currentFilePath).toBe("/p/lib/a.krs");
    expect(state().fileContent).toBe("typed meanwhile");
    expect(await store.readFile("/p/lib/a.krs")).toBe("typed meanwhile");
    expect(await store.exists("/p/src")).toBe(false);
  });

  it("keeps what was typed during the copy in a file left for another one", async () => {
    const { store, type, select, state, finish } = await duringTheCopy();
    await type("typed meanwhile");
    await select("c.krs");
    await finish();

    expect(state().currentFilePath).toBe("/p/c.krs");
    expect(await store.readFile("/p/lib/a.krs")).toBe("typed meanwhile");
  });

  it("keeps what was typed during the copy in a file left and opened again", async () => {
    const { store, type, select, state, finish } = await duringTheCopy();
    await type("typed meanwhile");
    await select("c.krs");
    await select("src/a.krs");
    await finish();

    expect(state().currentFilePath).toBe("/p/lib/a.krs");
    expect(state().fileContent).toBe("typed meanwhile");
    expect(await store.readFile("/p/lib/a.krs")).toBe("typed meanwhile");
  });

  // The second copy of the file comes after the editor has moved. A selection
  // must not open the first one, which lacks the edit (#4057).
  it.each([
    ["is being opened again when the editor moves", "/p/src/a.krs", "before"],
    ["is opened again after the editor moved", "/p/lib/a.krs", "after"],
  ] as const)("keeps what was typed in a file that %s", async (_what, path, when) => {
    const { store, result, type, select, state, finish } = await duringTheCopy();
    const save = hold(store, "writeFile", "/p/src/a.krs");
    const typed = type("typed meanwhile");
    await save.asked;
    await select("c.krs");
    let selection: Promise<unknown> = Promise.resolve();
    if (when === "before") selection = result.current.selectFile(path);
    setTimeout(() => {
      if (when === "after") selection = result.current.selectFile(path);
    }, 10);
    setTimeout(save.release, 20);
    await finish();
    await act(async () => void (await selection));
    await typed;

    expect(state().currentFilePath).toBe("/p/lib/a.krs");
    expect(state().fileContent).toBe("typed meanwhile");
    expect(await store.readFile("/p/lib/a.krs")).toBe("typed meanwhile");
  });

  // The tree shows the new folder while it is being made.
  it("opens a file in the half-made copy once the copy has ended, with the edit", async () => {
    const { store, result, type, select, state, finish } = await duringTheCopy();
    await type("typed meanwhile");
    await select("c.krs");
    const selection = result.current.selectFile("/p/lib/a.krs");
    await settle();
    expect(state().currentFilePath).toBe("/p/c.krs");
    await finish();
    await act(async () => void (await selection));

    expect(state().currentFilePath).toBe("/p/lib/a.krs");
    expect(state().fileContent).toBe("typed meanwhile");
    expect(await store.readFile("/p/lib/a.krs")).toBe("typed meanwhile");
  });

  it("keeps the open file when the copy of the one being opened fails", async () => {
    const { store, result, state } = await setup(["src/a.krs", "src/z.krs", "c.krs"], "c.krs");
    const copy = hold(store, "writeFile", "/p/lib/z.krs");
    const rename = result.current.ops.renameItem("/p/src", "lib", "directory");
    await copy.asked;
    const selection = result.current.selectFile("/p/lib/a.krs");
    await act(async () => {
      copy.reject(new Error("store failed"));
      await expect(rename).rejects.toThrow("store failed");
      expect(await selection).toBe("failed");
    });
    expect(state().currentFilePath).toBe("/p/c.krs");

    // The failure is over with that rename: the name can be used again.
    await act(async () => {
      expect(await result.current.ops.renameItem("/p/src", "lib", "directory")).toBeNull();
      expect(await result.current.selectFile("/p/lib/a.krs")).toBe("opened");
    });
    expect(state().fileContent).toBe("content of src/a.krs");
  });

  // The save of each key is still on its way when the next one comes.
  it.each([
    ["the file", "/p/src/a.krs", "b.krs", "file", "/p/src/b.krs"],
    ["its folder", "/p/src", "lib", "directory", "/p/lib/a.krs"],
  ] as const)(
    "drops no key typed around the end of a rename of %s",
    async (_what, from, to, kind, movedPath) => {
      const { store, result, type, state } = await setup(["src/a.krs"], "src/a.krs");
      const write = store.writeFile.bind(store);
      vi.spyOn(store, "writeFile").mockImplementation(async (path, content) => {
        await new Promise<void>((resolve) => setTimeout(resolve, 7));
        return write(path, content);
      });

      let ended = false;
      const rename = result.current.ops.renameItem(from, to, kind).then(() => (ended = true));
      const pause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
      let typed = "";
      for (let after = 0; after < 8; after += ended ? 1 : 0) {
        typed += String.fromCharCode(97 + (typed.length % 26));
        void type(typed);
        await pause();
        // What the editor shows is what the next key is added to.
        expect(state().fileContent).toBe(typed);
      }
      await act(async () => void (await rename));
      await act(() => new Promise<void>((resolve) => setTimeout(resolve, typed.length * 10)));

      expect(state().currentFilePath).toBe(movedPath);
      expect(state().fileContent).toBe(typed);
      expect(await store.readFile(movedPath)).toBe(typed);
      expect(await store.exists("/p/src/a.krs")).toBe(false);
    },
  );

  // The save of the undone text is on its way to the old path when the copy ends.
  it("saves the text as it was before an edit that was undone", async () => {
    const { store, type, state, finish } = await duringTheCopy();
    await type("content of src/a.krs, edited");
    const undo = hold(store, "writeFile", "/p/src/a.krs");
    const undone = type("content of src/a.krs");
    await undo.asked;
    setTimeout(undo.release, 20);
    await finish();
    await undone;

    expect(state().fileContent).toBe("content of src/a.krs");
    expect(await store.readFile("/p/lib/a.krs")).toBe("content of src/a.krs");
    expect(await store.exists("/p/src")).toBe(false);
  });

  it("keeps the old folder when the last keys cannot be saved to the new one", async () => {
    const { store, fs, result, type, state } = await setup(["src/a.krs"], "src/a.krs");
    const copy = hold(store, "writeFile", "/p/lib/a.krs");
    const rename = result.current.ops.renameItem("/p/src", "lib", "directory");
    await copy.asked;
    const write = fs.writeFile.bind(fs);
    vi.spyOn(fs, "writeFile").mockImplementation(async (path, content) => {
      // The editor's own save, not the copy: it has moved by then.
      if (state().currentFilePath === "/p/lib/a.krs") throw new Error("store failed");
      return write(path, content);
    });
    await type("last keys");
    await act(async () => {
      copy.release();
      await expect(rename).rejects.toThrow("store failed");
    });

    expect(state().currentFilePath).toBe("/p/lib/a.krs");
    expect(state().fileContent).toBe("last keys");
    expect(await store.exists("/p/lib/a.krs")).toBe(true);
    expect(await store.exists("/p/src/a.krs")).toBe(true);
  });

  // A large file, or a slow disk: the save outlasts the copy of the folder.
  it("waits for the save of a file left for another one", async () => {
    const { store, type, select, finish } = await duringTheCopy();
    const save = hold(store, "writeFile", "/p/src/a.krs");
    const typed = type("typed meanwhile");
    await save.asked;
    await select("c.krs");
    setTimeout(save.release, 20);
    await finish();
    await typed;

    expect(await store.readFile("/p/lib/a.krs")).toBe("typed meanwhile");
    expect(await store.exists("/p/src")).toBe(false);
  });

  it("does not bring a deleted folder back with a save that was under way", async () => {
    const { store, result, type } = await setup(["src/a.krs"], "src/a.krs");
    const save = hold(store, "writeFile", "/p/src/a.krs");
    const typed = type("typed");
    await save.asked;
    setTimeout(save.release, 20);
    await act(async () => void (await result.current.ops.deleteItem("/p/src")));
    await act(() => typed);

    expect(await store.exists("/p/src")).toBe(false);
  });

  it("does not save an edited file that did not move once more", async () => {
    const { store, type, select, finish } = await duringTheCopy();
    await select("c.krs");
    await type("typed elsewhere");
    const write = vi.mocked(store.writeFile);
    write.mockClear();
    await finish();

    expect(write.mock.calls.filter(([path]) => path === "/p/c.krs")).toEqual([]);
  });

  // The editor may not have seen a write from elsewhere, so its buffer is saved
  // only when it was edited during the rename.
  it("writes nothing over the moved file when nothing was typed meanwhile", async () => {
    const { store, result, type, state } = await setup(["a.krs"], "a.krs");
    await act(() => type("typed before"));
    await store.writeFile("/p/a.krs", "written from elsewhere");

    await act(async () => void (await result.current.ops.renameItem("/p/a.krs", "b.krs", "file")));

    expect(state().currentFilePath).toBe("/p/b.krs");
    expect(await store.readFile("/p/b.krs")).toBe("written from elsewhere");
  });
});
