import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { beforeEach, describe, expect, it } from "vitest";
import { resolveCompareSource } from "./compare-source.js";
import { ObservableFileSystemProvider } from "./observable-provider.js";
import { PASTE_COMPARE_FILE } from "./paste-compare-file.js";
import { SnapshotManager } from "./snapshot-manager.js";

const ROOT = "/projects/p";

describe("documentStatus (#4479)", () => {
  let fs: ObservableFileSystemProvider;
  beforeEach(async () => {
    fs = new ObservableFileSystemProvider(new InMemoryFileSystemProvider());
    await fs.writeFile(`${ROOT}/notes/A.md`, "a");
    await fs.writeFile("/projects/pq/B.md", "b");
  });

  it.each([
    [`${ROOT}/notes/A.md`, "found"],
    [`${ROOT}/notes/B.md`, "missing"],
    [`${ROOT}/notes`, "missing"],
    ["/projects/pq/B.md", "outside"],
    [`${ROOT}/../pq/B.md`, "outside"],
    ["/A.md", "outside"],
  ])("answers for %s: %s", async (path, status) => {
    expect(await fs.documentStatus(path, `${ROOT}/sub/index.krs`)).toBe(status);
  });

  it.each(["/index.krs", "/shared/index.krs", `${ROOT}/${PASTE_COMPARE_FILE}`])(
    "does not answer for the entry %s, whose documents are not known",
    async (entry) => {
      expect(await fs.documentStatus(`${ROOT}/notes/A.md`, entry)).toBeUndefined();
    },
  );

  it("does not answer over a host's files, wherever they are on its disk", async () => {
    const host = new ObservableFileSystemProvider(fs, undefined, false);
    expect(await host.documentStatus(`${ROOT}/notes/B.md`, `${ROOT}/index.krs`)).toBeUndefined();
  });

  it("does not answer for a snapshot, but does for the file compared with it", async () => {
    const snapshots = new SnapshotManager(fs, ROOT);
    const record = await snapshots.capture("index.krs", "system A {}", { trigger: "manual" });
    const source = { kind: "snapshot", filePath: "index.krs", snapshotId: record!.id } as const;
    const { fs: overlay, entryPath } = await resolveCompareSource(source, fs, snapshots, ROOT);
    const document = `${ROOT}/notes/A.md`;
    expect(await overlay.documentStatus!(document, entryPath)).toBeUndefined();
    expect(await overlay.documentStatus!(document, `${ROOT}/index.krs`)).toBe("found");
  });
});
