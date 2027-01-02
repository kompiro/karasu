// @vitest-environment jsdom
import { useReducer } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup, waitFor } from "@testing-library/react";
import { InMemoryFileSystemProvider, type FileSystemProvider } from "@karasu-tools/core";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import { appReducer, initialState } from "../state/app-reducer.js";
import { useEditorDocument } from "./useEditorDocument.js";
import { useFileSelection, type FileSelectionStatus } from "./useFileSelection.js";
import { closeDocument, closeDocumentFor, useDocumentTrail } from "../state/open-document.js";
import { useFileTreeOps } from "./useFileTreeOps.js";
import { registerDeepLinkRestore } from "../state/deep-link-restore.js";

afterEach(cleanup);

function makeFs(overrides: Partial<FileSystemProvider> = {}): FileSystemProvider {
  return {
    readFile: vi.fn<(path: string) => Promise<string>>(async () => ""),
    writeFile: vi.fn<(path: string, content: string) => Promise<void>>(async () => {}),
    readDir: vi.fn<(path: string) => Promise<never[]>>(async () => []),
    exists: vi.fn<(path: string) => Promise<boolean>>(async () => true),
    delete: vi.fn<(path: string) => Promise<void>>(async () => {}),
    mkdir: vi.fn<(path: string) => Promise<void>>(async () => {}),
    ...overrides,
  } as FileSystemProvider;
}

describe("useFileSelection", () => {
  it("drops a file still being read when a document is clicked after it (#4479)", async () => {
    let finishRead = (_content: string): void => {};
    const read = new Promise<string>((resolve) => {
      finishRead = resolve;
    });
    const dispatch = vi.fn<() => void>();
    const fs = makeFs({ readFile: () => read });
    const { result } = renderHook(() => useFileSelection(fs, dispatch));
    act(() => result.current.clickFile("/projects/p/b.krs", "/projects/p/a.krs"));
    act(() => result.current.clickFile("/projects/p/notes/A.md", "/projects/p/a.krs"));
    await act(async () => finishRead("system B {}"));
    expect(dispatch).not.toHaveBeenCalled();
    act(closeDocument);
  });

  describe("a document clicked while the first file is still being read (#4479)", () => {
    const INDEX = "/projects/p/index.krs";
    const NOTE = "/projects/p/notes/A.md";

    /** Runs `act` during the read, and tells whether the document is open after it. */
    async function staysOpen(
      during: (files: ReturnType<typeof useFileSelection>) => void,
      readFile?: FileSystemProvider["readFile"],
    ) {
      const opened: string[] = [];
      const dispatch = (action: { path: string }) => {
        opened.push(action.path);
        closeDocumentFor(action.path);
      };
      const fs = makeFs(readFile && { readFile });
      const { result } = renderHook(() => ({
        files: useFileSelection(fs, dispatch as never),
        trail: useDocumentTrail(),
      }));
      await act(async () => during(result.current.files));
      const isOpen = result.current.trail.length > 0;
      act(closeDocument);
      return { isOpen, opened };
    }

    it("stays when the file lands, and closes for one asked for after it", async () => {
      expect(
        await staysOpen((files) => {
          void files.selectFile(INDEX);
          files.clickFile(NOTE, null);
        }),
      ).toEqual({ isOpen: true, opened: [INDEX] });
      expect(
        await staysOpen((files) => {
          void files.selectFile(INDEX);
          files.clickFile(NOTE, null);
          files.clickFile(INDEX, null);
        }),
      ).toEqual({ isOpen: false, opened: [INDEX] });
    });

    it("stays when the file is renamed meanwhile, or another one opens instead", async () => {
      expect(
        await staysOpen((files) => {
          void files.selectFile(INDEX);
          files.clickFile(NOTE, null);
          files.followFileChange(INDEX, "/projects/p/main.krs");
        }),
      ).toEqual({ isOpen: true, opened: ["/projects/p/main.krs"] });
      vi.spyOn(console, "error").mockImplementationOnce(() => {});
      const readFile = async (path: string) => {
        if (path === INDEX) return "";
        throw new Error("cannot be read");
      };
      expect(
        await staysOpen((files) => {
          void files.selectFile("/projects/p/linked.krs", INDEX);
          files.clickFile(NOTE, null);
        }, readFile),
      ).toEqual({ isOpen: true, opened: [INDEX] });
    });
  });

  describe("keepOpenFile (TPL-1535)", () => {
    it("resets the view without reading the file", () => {
      const fs = makeFs();
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      act(() => result.current.keepOpenFile());

      expect(fs.readFile).not.toHaveBeenCalled();
      expect(dispatch).toHaveBeenCalledWith({ type: "RESET_FILE_VIEW" });
    });

    it("ends a deep link restoration still pending (#4145)", () => {
      const end = vi.fn<() => void>();
      const unregister = registerDeepLinkRestore(end);
      const { result } = renderHook(() => useFileSelection(makeFs(), vi.fn<() => void>()));

      act(() => result.current.keepOpenFile());

      expect(end).toHaveBeenCalledTimes(1);
      unregister();
    });

    it("keeps a read still in flight from landing, and a later selection of that file reads again", async () => {
      let release: (content: string) => void = () => {};
      const readFile = vi.fn<(path: string) => Promise<string>>(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(makeFs({ readFile }), dispatch));

      let status: Promise<FileSelectionStatus> = Promise.resolve("opened");
      act(() => {
        status = result.current.selectFile("/b.krs");
        result.current.keepOpenFile();
      });
      await act(async () => release("late"));
      expect(await status).toBe("superseded");
      expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "SELECT_FILE" }));

      act(() => void result.current.selectFile("/b.krs"));
      expect(readFile).toHaveBeenCalledTimes(2);
      await act(async () => release("again"));
    });
  });

  describe("selectFile", () => {
    it("reads content from fs and dispatches SELECT_FILE", async () => {
      const fs = makeFs({
        readFile: vi.fn<(path: string) => Promise<string>>(async () => "hello"),
      });
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      await act(async () => {
        await result.current.selectFile("/a.krs");
      });

      expect(fs.readFile).toHaveBeenCalledWith("/a.krs");
      expect(dispatch).toHaveBeenCalledWith({
        type: "SELECT_FILE",
        path: "/a.krs",
        content: "hello",
      });
    });

    it("reports how the selection ended: a superseded read resolves to superseded", async () => {
      let releaseSlow: (content: string) => void = () => {};
      const fs = makeFs({
        readFile: vi.fn<(path: string) => Promise<string>>((path) =>
          path === "/slow.krs"
            ? new Promise<string>((resolve) => {
                releaseSlow = resolve;
              })
            : Promise.resolve("fast"),
        ),
      });
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      let slow: Promise<FileSelectionStatus> = Promise.resolve("opened");
      let fast: FileSelectionStatus = "failed";
      await act(async () => {
        slow = result.current.selectFile("/slow.krs");
        fast = await result.current.selectFile("/fast.krs");
        releaseSlow("slow");
      });

      expect(fast).toBe("opened");
      expect(await slow).toBe("superseded");
    });

    // #3598: the boot opens a deep link's file from the project switch and
    // from the hash; neither request may read the other as superseding it.
    it("joins a request for the file already being read, and reads it once", async () => {
      let release: (content: string) => void = () => {};
      const fs = makeFs({
        readFile: vi.fn<(path: string) => Promise<string>>(
          () =>
            new Promise<string>((resolve) => {
              release = resolve;
            }),
        ),
      });
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      let landed: FileSelectionStatus[] = [];
      await act(async () => {
        const first = result.current.selectFile("/a.krs");
        const second = result.current.selectFile("/a.krs");
        release("A");
        landed = await Promise.all([first, second]);
      });

      expect(landed).toEqual(["opened", "opened"]);
      expect(fs.readFile).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledTimes(1);

      // Once it has landed, asking again reads the file again.
      await act(async () => {
        const again = result.current.selectFile("/a.krs");
        release("A2");
        await again;
      });
      expect(fs.readFile).toHaveBeenCalledTimes(2);
    });

    // #3598: the boot opens a deep link's file with index.krs as the
    // fallback, so a file that exists but cannot be read does not leave the
    // editor empty, unless the visitor asked for something else meanwhile.
    it("selects the fallback when the read of an existing file fails, unless a newer selection came", async () => {
      let failA: () => void = () => {};
      const fs = makeFs({
        readFile: vi.fn<(path: string) => Promise<string>>((path) =>
          path === "/a.krs"
            ? new Promise<string>((_, reject) => {
                failA = () => reject(new Error("I/O error"));
              })
            : Promise.resolve(`content of ${path}`),
        ),
        exists: vi.fn<(path: string) => Promise<boolean>>(async () => true),
      });
      vi.spyOn(console, "error").mockImplementation(() => {});
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      let landed: FileSelectionStatus = "opened";
      await act(async () => {
        const a = result.current.selectFile("/a.krs");
        // A request for the same file joins the read and brings the fallback.
        void result.current.selectFile("/a.krs", "/index.krs");
        failA();
        landed = await a;
      });
      expect(landed).toBe("failed");
      expect(dispatch).toHaveBeenCalledWith({
        type: "SELECT_FILE",
        path: "/index.krs",
        content: "content of /index.krs",
      });

      dispatch.mockClear();
      await act(async () => {
        const a = result.current.selectFile("/a.krs", "/index.krs");
        await result.current.selectFile("/b.krs");
        failA();
        await a;
      });
      expect(dispatch.mock.calls).toEqual([
        [{ type: "SELECT_FILE", path: "/b.krs", content: "content of /b.krs" }],
      ]);
      vi.restoreAllMocks();
    });

    it("falls back to empty content when the file does not exist", async () => {
      const fs = makeFs({
        readFile: vi.fn<(path: string) => Promise<string>>(async () => {
          throw new Error("not found");
        }),
        exists: vi.fn<(path: string) => Promise<boolean>>(async () => false),
      });
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      let landed: FileSelectionStatus = "failed";
      await act(async () => {
        landed = await result.current.selectFile("/missing.krs");
      });

      expect(landed).toBe("opened");
      expect(dispatch).toHaveBeenCalledWith({
        type: "SELECT_FILE",
        path: "/missing.krs",
        content: "",
      });
    });

    // #1536: a transient read failure on a file that EXISTS must not land the
    // editor on an empty buffer — the next keystroke would auto-save "" over
    // the real file. Abort the selection instead of clobbering.
    it("does not clobber an existing file when the read transiently fails", async () => {
      const fs = makeFs({
        readFile: vi.fn<(path: string) => Promise<string>>(async () => {
          throw new Error("I/O error");
        }),
        exists: vi.fn<(path: string) => Promise<boolean>>(async () => true),
      });
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      let landed: FileSelectionStatus = "opened";
      await act(async () => {
        landed = await result.current.selectFile("/exists.krs");
      });

      expect(landed).toBe("failed");
      expect(dispatch).not.toHaveBeenCalled();
    });

    // #4091: when the store cannot say whether the file is there, it may be.
    it("does not open an empty buffer when the existence check fails too", async () => {
      const fs = makeFs({
        readFile: vi.fn<(path: string) => Promise<string>>(async () => {
          throw new Error("I/O error");
        }),
        exists: vi.fn<(path: string) => Promise<boolean>>(async () => {
          throw new Error("I/O error");
        }),
      });
      vi.spyOn(console, "error").mockImplementation(() => {});
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      let landed: FileSelectionStatus = "opened";
      await act(async () => {
        landed = await result.current.selectFile("/maybe.krs");
      });

      expect(landed).toBe("failed");
      expect(dispatch).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    // #1536: rapid clicks A then B — if A's read resolves after B's, only B's
    // selection must win (no stale overwrite by the slower earlier read).
    it("lets the latest selection win when reads resolve out of order", async () => {
      const resolvers: Record<string, (content: string) => void> = {};
      const fs = makeFs({
        readFile: vi.fn<(path: string) => Promise<string>>(
          (path) => new Promise<string>((resolve) => (resolvers[path] = resolve)),
        ),
      });
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      await act(async () => {
        const a = result.current.selectFile("/a.krs");
        const b = result.current.selectFile("/b.krs");
        // B resolves first, then the slower A — A must be discarded as stale.
        resolvers["/b.krs"]("B content");
        resolvers["/a.krs"]("A content");
        await Promise.all([a, b]);
      });

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith({
        type: "SELECT_FILE",
        path: "/b.krs",
        content: "B content",
      });
    });
  });

  describe("selectFileWithContent", () => {
    it("dispatches SELECT_FILE without reading from fs", () => {
      const fs = makeFs();
      const dispatch = vi.fn<() => void>();
      const { result } = renderHook(() => useFileSelection(fs, dispatch));

      act(() => {
        result.current.selectFileWithContent("/b.krs", "content");
      });

      expect(fs.readFile).not.toHaveBeenCalled();
      expect(dispatch).toHaveBeenCalledWith({
        type: "SELECT_FILE",
        path: "/b.krs",
        content: "content",
      });
    });
  });

  describe("referential stability", () => {
    it("returns stable callbacks when fs and dispatch do not change", () => {
      const fs = makeFs();
      const dispatch = vi.fn<() => void>();
      const { result, rerender } = renderHook(() => useFileSelection(fs, dispatch));

      const first = result.current;
      rerender();
      expect(result.current.selectFile).toBe(first.selectFile);
      expect(result.current.selectFileWithContent).toBe(first.selectFileWithContent);
    });
  });
});

describe("selecting the open file again, with the editor's saves going through (#3626, TPL-1535)", () => {
  /** A write takes a while to commit, as OPFS does on close(). */
  class SlowWrites extends InMemoryFileSystemProvider {
    private held: Promise<void> = Promise.resolve();
    /** Keeps the writes asked for from now on from committing until released. */
    hold(): () => void {
      let release = (): void => {};
      this.held = new Promise((resolve) => (release = resolve));
      return release;
    }
    override async writeFile(path: string, content: string): Promise<void> {
      const { held } = this;
      await new Promise((resolve) => setTimeout(resolve, 30));
      await held;
      await super.writeFile(path, content);
    }
  }
  const path = "/p/index.krs";
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));

  async function openWith(content: string) {
    const disk = new SlowWrites();
    await disk.writeFile(path, content);
    const fs = new ObservableFileSystemProvider(disk);
    const hook = renderHook(() => {
      const [state, dispatch] = useReducer(appReducer, initialState);
      const selection = useFileSelection(fs, dispatch);
      const editor = useEditorDocument({
        fs,
        currentFilePath: state.currentFilePath,
        fileContent: state.fileContent,
        dispatch,
        recompile: () => {},
      });
      const ops = useFileTreeOps({
        fs,
        reload: async () => {},
        onFileCreated: (created) => void selection.selectFile(created),
      });
      return {
        state,
        dispatch,
        ops,
        type: (text: string) => void editor.handleEditorChange(text),
        clickInTree: (clicked: string) => selection.clickFile(clicked, state.currentFilePath),
      };
    });
    act(() => hook.result.current.clickInTree(path));
    await settle();
    expect(hook.result.current.state.fileContent).toBe(content);
    return { disk, fs, hook };
  }

  it("keeps an edit whose save has not committed, in the buffer and on disk", async () => {
    const { disk, hook } = await openWith("base");

    await act(async () => {
      hook.result.current.type("base+X");
      hook.result.current.clickInTree(path);
    });
    await settle();
    expect(hook.result.current.state.fileContent).toBe("base+X");

    await act(async () => hook.result.current.type(`${hook.result.current.state.fileContent}+Y`));
    await settle();
    expect(await disk.readFile(path)).toBe("base+X+Y");
  });

  it("still resets the view, and a click on another file reads it", async () => {
    const { disk, hook } = await openWith("base");
    await disk.writeFile("/p/other.krs", "other");

    act(() => hook.result.current.dispatch({ type: "SET_ACTIVE_VIEW", activeView: "org" }));
    act(() => hook.result.current.clickInTree(path));
    expect(hook.result.current.state.activeView).toBe("system");

    act(() => hook.result.current.clickInTree("/p/other.krs"));
    await settle();
    expect(hook.result.current.state.currentFilePath).toBe("/p/other.krs");
    expect(hook.result.current.state.fileContent).toBe("other");
  });

  it("opens a file left a moment ago with the edit its save has not committed (#4057)", async () => {
    const { disk, hook } = await openWith("base");
    await disk.writeFile("/p/other.krs", "other");

    const release = disk.hold();
    await act(async () => hook.result.current.type("base+X"));
    await act(async () => hook.result.current.clickInTree("/p/other.krs"));
    expect(hook.result.current.state.fileContent).toBe("other");

    await act(async () => hook.result.current.clickInTree(path));
    await settle();
    expect(hook.result.current.state.fileContent).toBe("other");
    expect(await disk.readFile(path)).toBe("base");
    await act(async () => release());
    await waitFor(() => expect(hook.result.current.state.currentFilePath).toBe(path));
    expect(hook.result.current.state.fileContent).toBe("base+X");

    await act(async () => hook.result.current.type(`${hook.result.current.state.fileContent}+Y`));
    await settle();
    expect(await disk.readFile(path)).toBe("base+X+Y");
    expect(hook.result.current.state.fileContent).toBe("base+X+Y");
  });

  it("shows an outside write asked for while the file is being read", async () => {
    const { disk, hook, fs } = await openWith("base");
    await disk.writeFile("/p/other.krs", "other");
    const { readFile } = disk;
    vi.spyOn(disk, "readFile").mockImplementationOnce(async (target) => {
      const content = await readFile.call(disk, target);
      await new Promise((resolve) => setTimeout(resolve, 50));
      return content;
    });

    await act(async () => {
      hook.result.current.clickInTree("/p/other.krs");
      void fs.writeFile("/p/other.krs", "outside");
    });
    await waitFor(() => expect(hook.result.current.state.currentFilePath).toBe("/p/other.krs"));
    await settle();
    expect(hook.result.current.state.fileContent).toBe("outside");
  });

  it("renames the open file with the edit its save has not committed", async () => {
    const { disk, hook } = await openWith("base");
    const release = disk.hold();
    await act(async () => hook.result.current.type("base+X"));
    await act(async () => {
      const renamed = hook.result.current.ops.renameItem(path, "renamed.krs", "file");
      expect(await disk.readFile(path)).toBe("base");
      release();
      await renamed;
    });
    expect(await disk.readFile("/p/renamed.krs")).toBe("base+X");
    expect(await disk.exists(path)).toBe(false);
  });

  // "+File" with the open file's name is refused while the file is there (#4058).
  it("keeps the open file when a new file is asked for under its name", async () => {
    const { disk, hook } = await openWith("base");
    await act(async () => hook.result.current.type("retyped"));
    await settle();

    const refused = await act(() => hook.result.current.ops.createFile("/p", "index.krs"));
    await settle();
    expect(refused).toEqual({ takenName: "index.krs" });
    expect(await disk.readFile(path)).toBe("retyped");
    expect(hook.result.current.state.fileContent).toBe("retyped");
  });

  // The open file can be gone from disk, deleted with its folder or from another
  // tab, and "+File" then creates it again, empty. The visitor had emptied the
  // buffer before, so the empty file repeats content the editor wrote (#4059).
  it("shows the open file empty when it was gone and is created anew", async () => {
    const { disk, hook } = await openWith("base");
    await act(async () => hook.result.current.type(""));
    await act(async () => hook.result.current.type("retyped"));
    await settle();
    await disk.delete(path);

    await act(() => hook.result.current.ops.createFile("/p", "index.krs"));
    await settle();
    expect(await disk.readFile(path)).toBe("");
    expect(hook.result.current.state.fileContent).toBe("");
  });
});
