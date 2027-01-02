// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import {
  InMemoryFileSystemProvider,
  loadProjectBundles,
  type ProjectBundles,
} from "@karasu-tools/core";
import { PreviewToolbarSlotContext } from "../components/preview-toolbar-slot.js";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import { useProjectBundles } from "./useProjectBundles.js";

vi.mock("@karasu-tools/core", async (importOriginal) => {
  const core = await importOriginal<typeof import("@karasu-tools/core")>();
  return {
    ...core,
    loadProjectBundles: vi.fn<typeof core.loadProjectBundles>(core.loadProjectBundles),
  };
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const ENTRY = "/project/index.krs";
const krs = (label: string) =>
  `@import "theme.krs.style"\nsystem Shop { service Payment { label "${label}" } }\n`;
const sheet = (color: string) => `#Payment { background-color: ${color}; }`;

async function project(files: Record<string, string> = {}) {
  const fs = new ObservableFileSystemProvider(new InMemoryFileSystemProvider());
  for (const [path, text] of Object.entries({
    [ENTRY]: krs("First"),
    "/project/theme.krs.style": sheet("#ff0000"),
    ...files,
  }))
    await fs.writeFile(path, text);
  return fs;
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const reads = () => vi.mocked(loadProjectBundles).mock.calls.length;

describe("useProjectBundles (#4564)", () => {
  it("draws the entry with its imports and sheets", async () => {
    const fs = await project({
      "/project/index.krs": `import "./more.krs"\n${krs("First")}`,
      "/project/more.krs": `system Shop { service Orders { label "Orders card" } }`,
    });
    const { result } = renderHook(() => useProjectBundles(ENTRY, fs));
    expect(result.current).toBeUndefined();
    await wait(0);
    const { drillDown, allLayers, allViews } = result.current!;
    for (const build of [drillDown, allLayers, allViews]) {
      expect(build()).toContain("First");
      expect(build()).toContain("Orders card");
      expect(build()).toContain("#ff0000");
    }
  });

  it("reads once for a burst of edits, after the last has been still for the window (TC-C)", async () => {
    const fs = await project();
    const { result } = renderHook(() => useProjectBundles(ENTRY, fs));
    await wait(0);
    const first = result.current;
    expect(reads()).toBe(1);

    await act(() => fs.writeFile(ENTRY, krs("Second")));
    await wait(100);
    await act(() => fs.writeFile(ENTRY, krs("Third")));
    await wait(299);
    expect(result.current).toBe(first);
    await wait(1);
    expect(result.current!.drillDown()).toContain("Third");
    expect(reads()).toBe(2);
  });

  it("follows a sheet and an SVG file, as they come, change and go", async () => {
    const fs = await project({
      "/project/theme.krs.style": '#Payment { shape: url("./pay.svg"); }',
    });
    const svg = (id: string) => `<svg xmlns="http://www.w3.org/2000/svg" id="${id}"/>`;
    const { result } = renderHook(() => useProjectBundles(ENTRY, fs));
    await wait(0);
    for (const id of ["one", "two"]) {
      await act(() => fs.writeFile("/project/pay.svg", svg(id)));
      await wait(300);
      expect(result.current!.drillDown()).toContain(encodeURIComponent(svg(id)));
    }
    await act(() => fs.delete("/project/pay.svg"));
    await wait(300);
    expect(result.current!.drillDown()).not.toContain("data:image");
    await act(() => fs.writeFile("/project/theme.krs.style", sheet("#00ff00")));
    await wait(300);
    expect(result.current!.drillDown()).toContain("#00ff00");
  });

  it("follows an import of any name, in any folder", async () => {
    const fs = await project({
      [ENTRY]: `import "./.shared/more.krs"\n@import "brand.style"\n`,
      "/project/.shared/more.krs": krs("First"),
      "/project/brand.style": sheet("#ff0000"),
    });
    const { result } = renderHook(() => useProjectBundles(ENTRY, fs));
    await wait(0);
    await act(() => fs.writeFile("/project/.shared/more.krs", krs("Second")));
    await wait(300);
    expect(result.current!.drillDown()).toContain("Second");
    await act(() => fs.writeFile("/project/brand.style", sheet("#00ff00")));
    await wait(300);
    expect(result.current!.drillDown()).toContain("#00ff00");
  });

  it("does not let a slow read replace a later one (TPL-1534)", async () => {
    const fs = await project();
    const { result } = renderHook(() => useProjectBundles(ENTRY, fs));
    await wait(0);
    let endSlow!: (bundles: ProjectBundles) => void;
    vi.mocked(loadProjectBundles).mockReturnValueOnce(new Promise((end) => (endSlow = end)));
    await act(() => fs.writeFile(ENTRY, krs("Second")));
    await wait(300);
    const old = result.current!;
    await act(() => fs.writeFile(ENTRY, krs("Third")));
    await wait(300);
    expect(result.current!.drillDown()).toContain("Third");
    await act(async () => endSlow(old));
    expect(result.current!.drillDown()).toContain("Third");
  });

  it("keeps the last builders when a read fails, and drops them when the entry is gone", async () => {
    const fs = await project();
    const { result } = renderHook(() => useProjectBundles(ENTRY, fs));
    await wait(0);
    const first = result.current;
    expect(first).toBeDefined();
    const read = vi.spyOn(fs, "readFile").mockRejectedValue(new Error("busy"));
    await act(() => fs.writeFile(ENTRY, krs("Second")));
    await wait(300);
    expect(result.current).toBe(first);
    read.mockRestore();
    await act(() => fs.delete(ENTRY));
    await wait(300);
    expect(result.current).toBeUndefined();
  });

  it("reads nothing for a host that hides every control that needs it", async () => {
    const fs = await project();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        PreviewToolbarSlotContext.Provider,
        { value: { hide: ["share", "export", "allLayers"] } },
        children,
      );
    const { result } = renderHook(() => useProjectBundles(ENTRY, fs), { wrapper });
    await wait(0);
    expect(result.current).toBeUndefined();
    expect(reads()).toBe(0);
  });

  it("does not read again for a snapshot or a document", async () => {
    const fs = await project();
    renderHook(() => useProjectBundles(ENTRY, fs));
    await wait(0);
    await act(() => fs.writeFile("/project/.snapshots/index.krs/1.krs", krs("Old")));
    await act(() => fs.delete("/project/.snapshots/index.krs/1.krs"));
    await act(() => fs.writeFile("/project/notes.md", "text"));
    await wait(300);
    expect(reads()).toBe(1);
  });

  it("reads again when a host without `watch` bumps the revision (#3311)", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(ENTRY, krs("First"));
    const { result, rerender } = renderHook(
      ({ revision }) => useProjectBundles(ENTRY, fs, revision),
      { initialProps: { revision: 0 } },
    );
    await wait(0);
    await fs.writeFile(ENTRY, krs("Second"));
    rerender({ revision: 1 });
    await wait(300);
    expect(result.current!.drillDown()).toContain("Second");
  });

  it("has nothing for no entry, a missing one and a blank one, and never another entry's", async () => {
    const fs = await project({ "/project/blank.krs": "\n" });
    const { result, rerender } = renderHook(({ entry }) => useProjectBundles(entry, fs), {
      initialProps: { entry: ENTRY as string | null },
    });
    await wait(0);
    expect(result.current).toBeDefined();
    for (const entry of [null, "/project/none.krs", "/project/blank.krs"]) {
      rerender({ entry });
      expect(result.current).toBeUndefined();
      await wait(0);
      expect(result.current).toBeUndefined();
    }
  });
});
