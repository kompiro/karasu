// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { CompareSource } from "../fs/compare-source";
import type { SnapshotManager } from "../fs/snapshot-manager";
import { useResolvedCompareSource } from "./useResolvedCompareSource.js";

afterEach(cleanup);

const fs = {} as FileSystemProvider;
const snapshots = {
  read: vi.fn<() => Promise<string>>(async () => "system S {}"),
} as unknown as SnapshotManager;
const NONE = { compareEntryPath: null, compareFs: null };

type Props = { source: CompareSource | null };

function renderResolved(initial: CompareSource | null) {
  return renderHook(
    ({ source }: Props) => useResolvedCompareSource(source, fs, snapshots, "/project"),
    { initialProps: { source: initial } },
  );
}

describe("useResolvedCompareSource", () => {
  it("resolves a file source on the first render", () => {
    const { result } = renderResolved({ kind: "file", path: "/project/before.krs" });
    expect(result.current).toEqual({ compareEntryPath: "/project/before.krs", compareFs: fs });
  });

  it("resolves a snapshot source through the snapshot overlay", async () => {
    const { result } = renderResolved({
      kind: "snapshot",
      filePath: "index.krs",
      snapshotId: "s1",
    });
    expect(result.current).toEqual(NONE);
    await waitFor(() =>
      expect(result.current.compareEntryPath).toBe("/.snapshot-view/s1/index.krs"),
    );
    expect(result.current.compareFs).not.toBe(fs);
  });

  it("follows a switch between sources, and clears when the source is removed", async () => {
    const { result, rerender } = renderResolved({ kind: "file", path: "/project/a.krs" });
    expect(result.current.compareEntryPath).toBe("/project/a.krs");

    rerender({ source: { kind: "file", path: "/project/b.krs" } });
    expect(result.current.compareEntryPath).toBe("/project/b.krs");

    rerender({ source: { kind: "snapshot", filePath: "index.krs", snapshotId: "s2" } });
    await waitFor(() =>
      expect(result.current.compareEntryPath).toBe("/.snapshot-view/s2/index.krs"),
    );

    rerender({ source: null });
    expect(result.current).toEqual(NONE);
  });

  it("keeps the result when the source object is rebuilt with the same content", () => {
    const { result, rerender } = renderResolved({ kind: "file", path: "/project/a.krs" });
    const first = result.current;
    rerender({ source: { kind: "file", path: "/project/a.krs" } });
    expect(result.current).toBe(first);
  });
});
