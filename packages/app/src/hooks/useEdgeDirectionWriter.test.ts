// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { useEdgeDirectionWriter } from "./useEdgeDirectionWriter.js";
import type { SaveOutcome } from "./useOutsideChange.js";

afterEach(cleanup);

const OLD = "/p/old";
const NEW = "/p/new";

/** The folder of `a.krs` is renamed by another tab right before the read or write numbered `at`. */
async function pickWhileRenamed(source: string, at: number, openPath: string) {
  const store = new InMemoryFileSystemProvider();
  await store.writeFile(`${OLD}/a.krs`, source);
  const save = { path: `${OLD}/a.krs`, dropped: false };
  let calls = 0;
  const step = async () => {
    if (++calls !== at) return;
    await store.writeFile(`${NEW}/a.krs`, await store.readFile(`${OLD}/a.krs`));
    await store.delete(OLD);
    save.path = `${NEW}/a.krs`;
  };
  const fs = {
    readFile: async (path: string) => {
      await step();
      return store.readFile(path);
    },
    exists: (path: string) => store.exists(path),
    writeFile: (path: string, content: string) => store.writeFile(path, content),
  } as unknown as InMemoryFileSystemProvider;
  const failed: string[] = [];
  const { result } = renderHook(() =>
    useEdgeDirectionWriter({
      fs,
      currentFilePath: openPath,
      fileContent: source,
      // The edit of the open file: its save goes along with the rename.
      handleEditorChange: async (value): Promise<SaveOutcome> => {
        await step();
        await store.writeFile(save.path, value);
        return "saved";
      },
      trackAfterSaves: (_path, run) => run(save),
      onSaveFailed: (path) => void failed.push(path),
      recompile: () => {},
    }),
  );
  await result.current.onPickEdgeDirection("a->b", "right");
  return { store, failed };
}

// #4478
describe("a direction picked while another tab renames the folder", () => {
  it.each([
    ["the source is read", 1, "/p/other.krs"],
    ["the import is written", 1, `${OLD}/a.krs`],
  ])("ends up beside the source when it is renamed as %s", async (_what, at, open) => {
    const { store, failed } = await pickWhileRenamed("system A {}\n", at, open);
    expect(failed).toEqual([]);
    expect(await store.exists(OLD)).toBe(false);
    expect(await store.readFile(`${NEW}/a.krs`)).toContain('@import "a.krs.style"');
    expect(await store.readFile(`${NEW}/a.krs.style`)).toContain("a->b");
  });
});
