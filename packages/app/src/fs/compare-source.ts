import type { DirEntry, DocumentStatus, FileSystemProvider } from "@karasu-tools/core";
import type { SnapshotManager } from "./snapshot-manager";

export type CompareSource =
  | { kind: "file"; path: string }
  | { kind: "pasted"; path: string }
  | { kind: "snapshot"; filePath: string; snapshotId: string };

interface ResolvedCompareSource {
  /** The `beforeEntryPath` to hand to `compile{System,Deploy,Org}Diff`. */
  entryPath: string;
  /** The FS to use — may be an overlay when the source is a snapshot. */
  fs: FileSystemProvider;
}

/**
 * Stable key for memoization / useEffect deps. Equal values imply equivalent sources.
 */
export function compareSourceKey(source: CompareSource | null): string {
  if (!source) return "";
  switch (source.kind) {
    case "file":
      return `file:${source.path}`;
    case "pasted":
      return `paste:${source.path}`;
    case "snapshot":
      return `snap:${source.filePath}:${source.snapshotId}`;
  }
}

/**
 * Resolve a CompareSource into `{ entryPath, fs }` suitable for the existing
 * diff compile pipeline.
 *
 * - `file` sources pass through unchanged.
 * - `snapshot` sources mount an overlay FS that returns snapshot content at the
 *   original project-root-relative path. Imports are not snapshotted, so any
 *   `@import` from the snapshotted file resolves against the live workspace —
 *   matching user intent ("what did *this file* look like yesterday").
 */
export async function resolveCompareSource(
  source: CompareSource,
  fs: FileSystemProvider,
  snapshots: SnapshotManager,
  projectRoot: string,
): Promise<ResolvedCompareSource> {
  if (source.kind === "file" || source.kind === "pasted") {
    return { entryPath: source.path, fs };
  }

  const content = await snapshots.read(source.filePath, source.snapshotId);
  const viewRoot = `${SNAPSHOT_VIEW_ROOT}/${source.snapshotId}`;
  const entryPath = `${viewRoot}/${source.filePath}`;
  return { entryPath, fs: new SnapshotOverlayFs(fs, viewRoot, projectRoot, entryPath, content) };
}

/** Where snapshot content is mounted: `/.snapshot-view/<snapshotId>/<project-relative path>`. */
const SNAPSHOT_VIEW_ROOT = "/.snapshot-view";

/**
 * The project-relative path a snapshot-view path stands for, or `null` when
 * `path` is not under the snapshot mount. Everything below `<snapshotId>/` is
 * the project-relative path the overlay maps onto the live workspace, so this
 * is the name a reader knows the file by (#2715).
 */
export function snapshotViewRelativePath(path: string): string | null {
  const prefix = `${SNAPSHOT_VIEW_ROOT}/`;
  if (!path.startsWith(prefix)) return null;
  const afterRoot = path.slice(prefix.length);
  const slash = afterRoot.indexOf("/");
  return slash === -1 ? null : afterRoot.slice(slash + 1);
}

/**
 * Overlay that mounts snapshot content at a virtual `/.snapshot-view/<id>/` root.
 *
 * - `readFile(entryPath)` returns the snapshot content.
 * - Other reads under the virtual root (i.e. relative imports from the snapshotted
 *   file) are rewritten to the live workspace equivalent under `projectRoot`.
 *   Snapshots only capture the file itself, so imports must resolve against
 *   the current workspace.
 * - Everything else delegates unchanged.
 */
class SnapshotOverlayFs implements FileSystemProvider {
  constructor(
    private base: FileSystemProvider,
    private viewRoot: string,
    private projectRoot: string,
    private entryPath: string,
    private entryContent: string,
  ) {}

  private remap(path: string): string | null {
    if (path === this.entryPath) return null;
    const prefix = `${this.viewRoot}/`;
    if (path.startsWith(prefix)) {
      return `${this.projectRoot}/${path.slice(prefix.length)}`;
    }
    return path;
  }

  async readFile(path: string): Promise<string> {
    const mapped = this.remap(path);
    if (mapped === null) return this.entryContent;
    return this.base.readFile(mapped);
  }
  async writeFile(path: string, content: string): Promise<void> {
    const mapped = this.remap(path);
    if (mapped === null) throw new Error("snapshot overlay is read-only");
    return this.base.writeFile(mapped, content);
  }
  async readDir(path: string): Promise<DirEntry[]> {
    const mapped = this.remap(path);
    if (mapped === null) throw new Error("snapshot overlay entry is a file, not a directory");
    return this.base.readDir(mapped);
  }
  async exists(path: string): Promise<boolean> {
    const mapped = this.remap(path);
    if (mapped === null) return true;
    return this.base.exists(mapped);
  }
  async delete(path: string): Promise<void> {
    const mapped = this.remap(path);
    if (mapped === null) throw new Error("snapshot overlay is read-only");
    return this.base.delete(mapped);
  }
  /** The snapshot holds only the file itself, so its documents are not known. */
  async documentStatus(path: string, entryPath: string): Promise<DocumentStatus | undefined> {
    if (entryPath === this.entryPath) return undefined;
    return this.base.documentStatus?.(path, entryPath);
  }
  async mkdir(path: string): Promise<void> {
    const mapped = this.remap(path);
    if (mapped === null) throw new Error("snapshot overlay is read-only");
    return this.base.mkdir(mapped);
  }
}
