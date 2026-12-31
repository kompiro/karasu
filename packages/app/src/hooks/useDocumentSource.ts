import { useEffect, useState } from "react";
import { normalizePath, type FsEvent } from "@karasu-tools/core";
import { isTabStore } from "../fs/tab-store.js";
import { useAppContext } from "../state/app-context.js";
import { isAtOrBelow } from "../utils/path-scope.js";

interface LoadedDocument {
  path: string;
  /** `null` when the host does not open the file, or it is gone. */
  source: string | null;
}

/**
 * The text of the document at `path`, read again when the file changes. Asks the host
 * first, as the compile does for a `link`: a document's own links lead anywhere too.
 * It is asked about the project, not the file in the editor, which may be deleted.
 */
export function useDocumentSource(
  path: string | undefined,
  projectRoot: string | null,
): LoadedDocument | null {
  const { fs } = useAppContext();
  const [loaded, setLoaded] = useState<LoadedDocument | null>(null);
  useEffect(() => {
    if (path === undefined) return;
    const target = normalizePath(path);
    let latest = 0;
    let closed = false;
    const read = async () => {
      const turn = ++latest;
      const isStale = () => closed || turn !== latest;
      let source: string | null = null;
      try {
        const status =
          projectRoot && (await fs.documentStatus?.(target, `${projectRoot}/index.krs`));
        if (isStale()) return;
        if (status === "found") source = await fs.readFile(target);
      } catch {
        // Gone between the two.
      }
      if (isStale()) return;
      setLoaded((prev) =>
        prev?.path === path && prev.source === source ? prev : { path, source },
      );
    };
    void read();
    // A folder above it can go too.
    const onEvent = (event: FsEvent) => {
      if (isAtOrBelow(target, normalizePath(event.path))) void read();
    };
    const watcher = fs.watch?.("/", onEvent);
    const outside = isTabStore(fs) ? fs.watchOutside("/", onEvent) : undefined;
    // For a write from outside that nobody told of.
    const onFocus = () => void read();
    window.addEventListener("focus", onFocus);
    return () => {
      closed = true;
      window.removeEventListener("focus", onFocus);
      watcher?.dispose();
      outside?.dispose();
    };
  }, [fs, path, projectRoot]);
  return loaded?.path === path ? loaded : null;
}
