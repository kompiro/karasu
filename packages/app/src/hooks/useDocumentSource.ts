import { useEffect, useState } from "react";
import { normalizePath } from "@karasu-tools/core";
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
 */
export function useDocumentSource(
  path: string | undefined,
  entryPath: string | null,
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
      let source: string | null = null;
      try {
        const status = await fs.documentStatus?.(target, entryPath ?? target);
        if (status === "found") source = await fs.readFile(target);
      } catch {
        // Gone between the two.
      }
      if (!closed && turn === latest) setLoaded({ path, source });
    };
    void read();
    // A folder above it can go too.
    const watcher = fs.watch?.("/", (event) => {
      if (isAtOrBelow(target, normalizePath(event.path))) void read();
    });
    return () => {
      closed = true;
      watcher?.dispose();
    };
  }, [fs, path, entryPath]);
  return loaded?.path === path ? loaded : null;
}
