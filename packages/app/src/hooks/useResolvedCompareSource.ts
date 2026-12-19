import { useEffect, useState } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import { resolveCompareSource, compareSourceKey, type CompareSource } from "../fs/compare-source";
import type { SnapshotManager } from "../fs/snapshot-manager";

interface ResolvedCompare {
  /** Path to pass as `beforeEntryPath` to compile*Diff. `null` disables diff mode. */
  compareEntryPath: string | null;
  /** Effective FS — an overlay when the source is a snapshot, the base otherwise. */
  compareFs: FileSystemProvider | null;
}

const NONE: ResolvedCompare = { compareEntryPath: null, compareFs: null };

/**
 * The resolution that needs no I/O, or `undefined` when the source is a snapshot
 * (or pasted text) that `resolveCompareSource` has to read first.
 */
function resolveSync(
  source: CompareSource | null,
  fs: FileSystemProvider | null,
  snapshots: SnapshotManager | null,
  projectRoot: string | null,
): ResolvedCompare | undefined {
  if (!source || !fs) return NONE;
  if (source.kind === "file") return { compareEntryPath: source.path, compareFs: fs };
  if (!snapshots || !projectRoot) return NONE;
  return undefined;
}

/**
 * Resolves a `CompareSource` into the shape the three diff view hooks consume.
 * Returns `{ compareEntryPath: null, compareFs: null }` when there is no source,
 * when the source cannot be resolved, and while the first one is being read. When
 * the source changes to a snapshot or pasted text, the previous resolution stays
 * until the new one has been read, so diff mode does not turn off in between.
 */
export function useResolvedCompareSource(
  source: CompareSource | null,
  fs: FileSystemProvider | null,
  snapshots: SnapshotManager | null,
  projectRoot: string | null,
): ResolvedCompare {
  const key = compareSourceKey(source);
  const [resolved, setResolved] = useState<ResolvedCompare>(
    () => resolveSync(source, fs, snapshots, projectRoot) ?? NONE,
  );

  // The cases that need no I/O are adjusted during render when the inputs
  // change, rather than from the effect, which would render once more with the
  // old value first. `key` captures all meaningful identity changes of `source`.
  const [inputs, setInputs] = useState({ key, fs, snapshots, projectRoot });
  if (
    inputs.key !== key ||
    inputs.fs !== fs ||
    inputs.snapshots !== snapshots ||
    inputs.projectRoot !== projectRoot
  ) {
    setInputs({ key, fs, snapshots, projectRoot });
    const sync = resolveSync(source, fs, snapshots, projectRoot);
    if (sync) setResolved(sync);
  }

  // `key` captures all meaningful identity changes of `source`, so the effect
  // reruns on `key` rather than on the identity of the `source` object.
  /* eslint-disable react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies */
  useEffect(() => {
    if (!source || !fs || resolveSync(source, fs, snapshots, projectRoot)) return;
    if (!snapshots || !projectRoot) return;

    let cancelled = false;
    resolveCompareSource(source, fs, snapshots, projectRoot)
      .then((r) => {
        if (cancelled) return;
        setResolved({ compareEntryPath: r.entryPath, compareFs: r.fs });
      })
      .catch(() => {
        if (cancelled) return;
        setResolved(NONE);
      });
    return () => {
      cancelled = true;
    };
  }, [key, fs, snapshots, projectRoot]);
  /* eslint-enable react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies */

  return resolved;
}
