import { useLayoutEffect, useRef, type RefObject } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import { normalizePath } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";

interface UseEditorExternalRefreshArgs {
  fs: FileSystemProvider;
  currentFilePath: string | null;
  fileContent: string;
  dispatch: (action: AppAction) => void;
  /**
   * Called after a refresh dispatch lands so the surrounding shell can
   * re-run the compile pipeline. Mirrors the recompile() invocation in
   * `handleEditorChange`. Optional — modes that drive recompile through
   * other channels can omit it.
   */
  onRefresh?: () => void;
  /**
   * A count per file that goes up with every edit in the editor, before its
   * save is queued on `fs`, and again if that save fails. Per file, because a
   * save can still be under way when the next file is open. Optional — modes
   * without editor auto-save can omit it.
   */
  editCountsRef?: RefObject<ReadonlyMap<string, number>>;
}

/**
 * Subscribe to the wrapping `ObservableFileSystemProvider`'s watch events
 * for the file currently open in the editor. When an external write to
 * that path lands, refresh `state.fileContent` so Monaco's buffer matches
 * disk.
 *
 * The editor's own saves fire the same events. They are told apart by order,
 * not by content, which an outside write can repeat (#4059):
 *
 * - The read takes its turn on the provider's queue, so it returns what every
 *   write asked for before it leaves. If the last of them is the editor's, that
 *   is the buffer, also when the event was for an older keystroke (#1535), and
 *   the comparison with the buffer drops it.
 * - An edit made after the read was asked for (`editCountsRef`) is newer than
 *   what the read returns, so the read is dropped. That edit's save fires its
 *   own event. A failed save counts too: the read behind it would return the
 *   save before it.
 *
 * Conflict semantics for genuine external writes (GUI direction append,
 * AI translate output, snapshot writes): the cascade-tail-wins rule from
 * ADR-1076 makes "later write wins" the authoritative outcome, so
 * surfacing the disk content into the buffer is the correct behaviour
 * even when the user has been typing — the disk already reflects the
 * merged state.
 */
export function useEditorExternalRefresh({
  fs,
  currentFilePath,
  fileContent,
  dispatch,
  onRefresh,
  editCountsRef,
}: UseEditorExternalRefreshArgs): void {
  // Read through a ref, so that a render does not drop a read in flight: after
  // the last outside write no event comes to read again.
  //
  // Both effects are layout effects, to change with the commit. A read can land
  // between a commit and its passive effects: it would see the next file's
  // content with the subscription to the last one still on, or have the ref it
  // wrote put back to the content of the commit before.
  //
  // The path is in it because the next file can have the same content, and the
  // edit count because an edit not rendered yet is not in `fileContent`.
  const latestRef = useRef({
    path: currentFilePath,
    fileContent,
    editCount: undefined as number | undefined,
    dispatch,
    onRefresh,
  });
  useLayoutEffect(() => {
    const editCount = editCountsRef?.current.get(currentFilePath ?? "");
    latestRef.current = { path: currentFilePath, fileContent, editCount, dispatch, onRefresh };
  }, [currentFilePath, fileContent, editCountsRef, dispatch, onRefresh]);

  useLayoutEffect(() => {
    if (!currentFilePath || !fs.watch) return;
    const watchedPath = normalizePath(currentFilePath);
    let cancelled = false;
    const disposable = fs.watch(watchedPath, (event) => {
      if (cancelled) return;
      // We only care about changes to the file we're currently editing.
      // The watcher already filters to descendants of the watched path,
      // but on a `change` event for a sibling file the descendant filter
      // can still let it through, so guard explicitly on the path.
      if (event.type === "delete") return;
      if (normalizePath(event.path) !== watchedPath) return;
      void (async () => {
        const editCount = editCountsRef?.current.get(currentFilePath);
        let fresh: string;
        try {
          fresh = await fs.readFile(watchedPath);
        } catch {
          return;
        }
        if (cancelled || editCountsRef?.current.get(currentFilePath) !== editCount) return;
        const latest = latestRef.current;
        if (fresh === latest.fileContent && latest.editCount === editCount) return;
        latestRef.current = { ...latest, fileContent: fresh, editCount };
        latest.dispatch({ type: "UPDATE_FILE_CONTENT", path: latest.path, content: fresh });
        latest.onRefresh?.();
      })();
    });
    return () => {
      cancelled = true;
      disposable?.dispose();
    };
  }, [fs, currentFilePath, editCountsRef]);
}
