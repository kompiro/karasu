// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { editor } from "monaco-editor";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppAction } from "../state/app-reducer.js";
import { useJumpToEditor } from "./useJumpToEditor.js";

afterEach(cleanup);

const team = (org: string) => `organization ${org} { team T {} }`;

/** The hook over an open `/index.krs`, with the reads of `/a.krs` and `/b.krs` held back. */
function setup() {
  const reads = new Map<string, (content: string) => void>();
  const fs = {
    readFile: (path: string) => new Promise<string>((resolve) => reads.set(path, resolve)),
  } as unknown as FileSystemProvider;
  const dispatch = vi.fn<(action: AppAction) => void>();
  const instance = {
    setPosition: vi.fn<(at: object) => void>(),
    revealLineInCenter: vi.fn<(line: number) => void>(),
    focus: vi.fn<() => void>(),
  };
  const { result } = renderHook(() =>
    useJumpToEditor({
      fileOfNode: (_id, path) =>
        path?.segments[0] === "C" ? undefined : `/${path?.segments[0].toLowerCase()}.krs`,
      currentFilePath: "/index.krs",
      fileContent: `\n${team("C")}`,
      fs,
      dispatch,
    }),
  );
  result.current.handleEditorReady(instance as unknown as editor.IStandaloneCodeEditor);
  const jump = (org: string) =>
    result.current.handleJumpToEditor("T", { tree: "org", segments: [org, "T"] });
  return { reads, dispatch, instance, jump };
}

describe("useJumpToEditor", () => {
  it("opens the file of the last jump when an earlier read ends after it", async () => {
    const { reads, dispatch, jump } = setup();
    await act(async () => {
      const first = jump("A");
      const second = jump("B");
      reads.get("/b.krs")!(team("B"));
      await second;
      reads.get("/a.krs")!(team("A"));
      await first;
    });
    expect(dispatch.mock.calls).toEqual([
      [{ type: "SELECT_FILE", path: "/b.krs", content: team("B") }],
    ]);
  });

  it("stays on a jump within the open file when an earlier read ends after it", async () => {
    const { reads, dispatch, instance, jump } = setup();
    await act(async () => {
      const first = jump("A");
      await jump("C");
      reads.get("/a.krs")!(team("A"));
      await first;
    });
    expect(instance.setPosition).toHaveBeenCalledWith({ lineNumber: 2, column: 1 });
    expect(dispatch).not.toHaveBeenCalled();
  });
});
