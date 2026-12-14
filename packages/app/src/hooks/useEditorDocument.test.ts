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
    expect(dispatch).toHaveBeenCalledWith({ type: "UPDATE_FILE_CONTENT", content: "x" });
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
      expect(dispatch).toHaveBeenCalledWith({ type: "UPDATE_FILE_CONTENT", content: formatted }),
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

  async function open(content: string) {
    const disk = new SlowDisk();
    await disk.writeFile(path, content);
    const fs = new ObservableFileSystemProvider(disk);
    /** Every content the editor has shown, in order. */
    const shown: string[] = [];
    const { result } = renderHook(() => {
      const [state, dispatch] = useReducer(appReducer, {
        ...initialState,
        currentFilePath: path,
        fileContent: content,
      });
      if (shown.at(-1) !== state.fileContent) shown.push(state.fileContent);
      const editor = useEditorDocument({
        fs,
        currentFilePath: path,
        fileContent: state.fileContent,
        dispatch,
        recompile: () => {},
      });
      return { buffer: state.fileContent, type: editor.handleEditorChange };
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
});
