import { useEffect } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import { isTabStore } from "../fs/tab-store.js";
import { onTabShown } from "../utils/on-tab-shown.js";

/**
 * Reads the file tree again after a write that did not come from the tree itself:
 * one of this tab (GUI style bootstrap, AI translate, …), or of another one (#4478).
 * A tab on an older version of the app tells nobody, so coming back reads anew too.
 */
export function useTreeRefresh(
  fs: FileSystemProvider,
  rootPath: string,
  reload: () => Promise<void>,
): void {
  useEffect(() => {
    const refresh = () => void reload();
    const watching = fs.watch?.(rootPath, refresh);
    const outside = isTabStore(fs) ? fs.watchOutside(rootPath, refresh) : undefined;
    const endShown = outside && onTabShown(refresh);
    return () => {
      watching?.dispose();
      outside?.dispose();
      endShown?.();
    };
  }, [fs, rootPath, reload]);
}
