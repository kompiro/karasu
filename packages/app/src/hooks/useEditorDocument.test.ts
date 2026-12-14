// @vitest-environment jsdom
import { useReducer } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, cleanup, waitFor } from "@testing-library/react";
import { format, tidyStyleSheet, InMemoryFileSystemProvider } from "@karasu-tools/core";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import { upsertEdgeDirectionRule } from "../lib/append-style-rule.js";
import { appReducer, initialState, type AppAction } from "../state/app-reducer.js";
import { useEditorDocument } from "./useEditorDocument.js";

afterEach(cleanup);

function makeFs(): ObservableFileSystemProvider {
  return new ObservableFileSystemProvider(new InMemoryFileSystemProvider());
}

function setup({ currentFilePath = "/index.krs" as string | null, fileContent = "" } = {}) {
  const fs = makeFs();
  const dispatch = vi.fn<(a: AppAction) => void>();
  const recompile = vi.fn<() => void>();
  const { result } = renderHook(() =>
    useEditorDocument({ fs, currentFilePath, fileContent, dispatch, recompile }),
  );
  return { fs, dispatch, recompile, result };
}

describe("useEditorDocument — handleEditorChange", () => {
  it("dispatches UPDATE_FILE_CONTENT, persists the write, and recompiles", async () => {
    const { fs, dispatch, recompile, result } = setup({ currentFilePath: "/index.krs" });
    await act(async () => {
      await result.current.handleEditorChange('system S { service App { label "App" } }\n');
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "UPDATE_FILE_CONTENT",
      path: "/index.krs",
      content: 'system S { service App { label "App" } }\n',
    });
    expect(recompile).toHaveBeenCalled();
    expect(await fs.readFile("/index.krs")).toBe('system S { service App { label "App" } }\n');
  });

  it("updates state but skips the write+recompile when no file is open", async () => {
    const { dispatch, recompile, result } = setup({ currentFilePath: null });
    await act(async () => {
      await result.current.handleEditorChange("x");
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: "UPDATE_FILE_CONTENT",
      path: null,
      content: "x",
    });
    expect(recompile).not.toHaveBeenCalled();
  });
});

describe("useEditorDocument — handleFormat", () => {
  it("rewrites the source through format() when it changes", async () => {
    const messy = 'system S {\n\n\n  service App { label "App" }\n}\n';
    const formatted = format(messy);
    // Guard: this fixture must actually be reformatted, or the test is vacuous.
    expect(formatted).not.toBe(messy);

    const { dispatch, result } = setup({ currentFilePath: "/index.krs", fileContent: messy });
    act(() => result.current.handleFormat());
    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({
        type: "UPDATE_FILE_CONTENT",
        path: "/index.krs",
        content: formatted,
      }),
    );
  });

  it("no-ops on empty content", () => {
    const { dispatch, result } = setup({ fileContent: "" });
    act(() => result.current.handleFormat());
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("swallows a FormatError (unparseable source) without dispatching", () => {
    const { dispatch, result } = setup({ fileContent: "system {{{ broken" });
    expect(() => act(() => result.current.handleFormat())).not.toThrow();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("useEditorDocument — handleTidyStyle", () => {
  it("rewrites a .krs.style sheet through tidyStyleSheet() when it changes", async () => {
    const messy = "edge {\n\n\n  color: red;\n}\n";
    const tidied = tidyStyleSheet(messy);
    expect(tidied.changed).toBe(true);

    const { dispatch, result } = setup({
      currentFilePath: "/index.krs.style",
      fileContent: messy,
    });
    act(() => result.current.handleTidyStyle());
    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({
        type: "UPDATE_FILE_CONTENT",
        path: "/index.krs.style",
        content: tidied.output,
      }),
    );
  });

  it("no-ops on empty content", () => {
    const { dispatch, result } = setup({ fileContent: "" });
    act(() => result.current.handleTidyStyle());
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("useEditorDocument — isStyleFile", () => {
  it("is true for a .krs.style file and false otherwise", () => {
    const style = setup({ currentFilePath: "/theme.krs.style" });
    expect(style.result.current.isStyleFile).toBe(true);
    const krs = setup({ currentFilePath: "/index.krs" });
    expect(krs.result.current.isStyleFile).toBe(false);
    const none = setup({ currentFilePath: null });
    expect(none.result.current.isStyleFile).toBe(false);
  });
});

describe("useEditorDocument — the buffer follows the disk (#4059, TPL-1535)", () => {
  const path = "/index.krs.style";

  // Inside act(), React renders only when the callback ends, so a wrong content
  // that a later event corrects would never show. Here it renders as in the app.
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let actEnvironment: boolean | undefined;
  beforeEach(() => {
    actEnvironment = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
  });
  afterEach(() => {
    env.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
  });

  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const settle = () => wait(100);

  /** Reads and writes take a while, as they do on OPFS. */
  class SlowDisk extends InMemoryFileSystemProvider {
    override async readFile(target: string): Promise<string> {
      const content = await super.readFile(target);
      await wait(5);
      return content;
    }
    override async writeFile(target: string, content: string): Promise<void> {
      await wait(5);
      await super.writeFile(target, content);
    }
  }

  async function open(content: string, disk = new SlowDisk()) {
    await disk.writeFile(path, content);
    const fs = new ObservableFileSystemProvider(disk);
    /** Every content the editor has shown, in order. */
    const shown: string[] = [];
    const recompile = () => {};
    const { result } = renderHook(() => {
      const [state, dispatch] = useReducer(appReducer, {
        ...initialState,
        currentFilePath: path,
        fileContent: content,
      });
      if (shown.at(-1) !== state.fileContent) shown.push(state.fileContent);
      const editor = useEditorDocument({
        fs,
        currentFilePath: state.currentFilePath,
        fileContent: state.fileContent,
        dispatch,
        recompile,
      });
      return { buffer: state.fileContent, dispatch, type: editor.handleEditorChange };
    });
    return { disk, fs, result, shown };
  }

  const direction = (d: string) => `edge#a-b { direction: ${d}; }\n`;

  it("shows an outside write of content the editor wrote a moment ago", async () => {
    const { disk, fs, result } = await open("");
    await result.current.type(direction("down"));
    for (const next of ["up", "down"] as const) {
      await upsertEdgeDirectionRule(fs, path, "a-b", next);
      await settle();
      expect(await disk.readFile(path)).toBe(direction(next));
      expect(result.current.buffer).toBe(direction(next));
    }
  });

  it("never goes back to an older keystroke while its saves commit", async () => {
    const { disk, result, shown } = await open("");
    const typed = ["a", "ab", "abc", "abcd", "abc", "abcde"];
    for (const text of typed) {
      void result.current.type(text);
      await wait(3);
    }
    await settle();
    expect(shown).toEqual(["", ...typed]);
    expect(await disk.readFile(path)).toBe("abcde");
  });

  it("keeps a keystroke that comes while an outside write is being read", async () => {
    const { disk, fs, result, shown } = await open("a");
    await fs.writeFile(path, "outside");
    void result.current.type("ab");
    await settle();
    expect(shown).toEqual(["a", "ab"]);
    expect(await disk.readFile(path)).toBe("ab");
  });

  it("shows an outside write that takes back a keystroke not rendered yet", async () => {
    // No latency, so the read of the outside write lands before React renders.
    const { disk, fs, result } = await open("a", new InMemoryFileSystemProvider());
    void result.current.type("ab");
    await fs.writeFile(path, "a");
    await settle();
    expect(await disk.readFile(path)).toBe("a");
    expect(result.current.buffer).toBe("a");
  });

  it("keeps what was typed when its save fails", async () => {
    const { disk, result, shown } = await open("a");
    const writeFile = disk.writeFile.bind(disk);
    vi.spyOn(disk, "writeFile").mockImplementation(async (target, content) => {
      if (content === "abc") throw new Error("quota");
      await writeFile(target, content);
    });

    void result.current.type("ab");
    await expect(result.current.type("abc")).rejects.toThrow("quota");
    await settle();
    expect(shown).toEqual(["a", "abc"]);

    await result.current.type("abcd");
    expect(await disk.readFile(path)).toBe("abcd");
  });

  // Another file is selected, and React has not rendered it yet.
  describe("while the next file opens", () => {
    const selectNext = { type: "SELECT_FILE", path: "/next.krs", content: "next" } as const;

    it("does not show an outside write to the file that was open", async () => {
      const { disk, fs, result, shown } = await open("a");
      const readFile = disk.readFile.bind(disk);
      let land = (): void => {};
      const asked = new Promise<void>((resolve) => {
        vi.spyOn(disk, "readFile").mockImplementationOnce(async (target) => {
          resolve();
          await new Promise<void>((release) => (land = release));
          return InMemoryFileSystemProvider.prototype.readFile.call(disk, target);
        });
      });
      void fs.writeFile(path, "outside");
      await asked;

      result.current.dispatch(selectNext);
      land();
      await settle();
      expect(shown).toEqual(["a", "next"]);
      expect(await readFile(path)).toBe("outside");
    });

    it("shows an outside write to the next file while the last one's save fails", async () => {
      const { disk, fs, result } = await open("a");
      await disk.writeFile("/next.krs", "next");
      const { writeFile, readFile } = InMemoryFileSystemProvider.prototype;
      vi.spyOn(disk, "writeFile").mockImplementation(async (target, content) => {
        await wait(target === path ? 20 : 5);
        if (target === path) throw new Error("quota");
        await writeFile.call(disk, target, content);
      });
      vi.spyOn(disk, "readFile").mockImplementation(async (target) => {
        await wait(30);
        return readFile.call(disk, target);
      });

      const save = result.current.type("ab").catch((e: Error) => e.message);
      result.current.dispatch(selectNext);
      await wait(5);
      await fs.writeFile("/next.krs", "outside");
      expect(await save).toBe("quota");
      await settle();
      expect(result.current.buffer).toBe("outside");
    });

    it("shows an outside write that repeats one to the last file", async () => {
      const { fs, result } = await open("");
      void fs.writeFile(path, "x");
      // The read of "x" lands before React shows the next file, also empty.
      const { readFile } = fs;
      vi.spyOn(fs, "readFile").mockImplementationOnce(async (target) => {
        const content = await readFile.call(fs, target);
        result.current.dispatch({ type: "SELECT_FILE", path: "/next.krs", content: "" });
        return content;
      });
      await settle();
      expect(result.current.buffer).toBe("");

      await fs.writeFile("/next.krs", "x");
      await settle();
      expect(result.current.buffer).toBe("x");
    });

    it("saves a last keystroke to the file it was typed in, and shows the next one", async () => {
      const { disk, result, shown } = await open("a");

      result.current.dispatch(selectNext);
      void result.current.type("ab");
      await settle();
      expect(shown).toEqual(["a", "next"]);
      expect(await disk.readFile(path)).toBe("ab");
    });
  });
});
