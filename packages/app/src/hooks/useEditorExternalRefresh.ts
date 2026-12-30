import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { FileSystemProvider } from "@karasu-tools/core";
import { normalizePath } from "@karasu-tools/core";
import { isEditorStore } from "../fs/editor-store.js";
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
  /**
   * What the editor needs on top to follow writes from other tabs (#4075).
   * Without it they are not looked for.
   */
  outside?: {
    composingRef: RefObject<boolean>;
    /** A question about `path`, or about any file, is open. The buffer stays until the answer. */
    isAsking: (path?: string) => boolean;
    /** Another tab wrote `disk`, and `mine` in the editor is not saved. */
    onConflict: (path: string, mine: string, disk: string) => void;
  };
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
 *
 * No event comes for a write from another tab. For those the returned function
 * compares the disk with the buffer, and it runs by itself when the window gets
 * the focus or the tab is shown (#4075). It resolves once the comparison is done,
 * and does not wait for the answer to a question it leads to.
 */
export function useEditorExternalRefresh({
  fs,
  currentFilePath,
  fileContent,
  dispatch,
  onRefresh,
  editCountsRef,
  outside,
}: UseEditorExternalRefreshArgs): () => Promise<void> {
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

  const store = outside && isEditorStore(fs) ? fs : null;
  const outsideRef = useRef(outside);
  useLayoutEffect(() => {
    outsideRef.current = outside;
  });

  /** Puts what the disk has in the editor. */
  const show = useCallback(
    (path: string, fresh: string, editCount: number | undefined) => {
      const latest = latestRef.current;
      latestRef.current = { ...latest, fileContent: fresh, editCount };
      store?.setInStep(path, fresh);
      // Committed at once: a rename that waited for this saves the buffer next.
      flushSync(() =>
        latest.dispatch({ type: "UPDATE_FILE_CONTENT", path: latest.path, content: fresh }),
      );
      latest.onRefresh?.();
    },
    [store],
  );

  // The opening of the file under way: a read asked for in an earlier one is dropped.
  const openingRef = useRef<{ path: string } | null>(null);
  useLayoutEffect(() => {
    openingRef.current = currentFilePath ? { path: currentFilePath } : null;
  }, [currentFilePath]);

  const checkOutside = useCallback(async () => {
    const opening = openingRef.current;
    if (!store || !opening) return;
    const { path } = opening;
    const held = () => outsideRef.current?.composingRef.current || outsideRef.current?.isAsking();
    if (held()) return;
    const editCount = editCountsRef?.current.get(path);
    let fresh: string;
    try {
      fresh = await fs.readFile(path);
    } catch {
      return;
    }
    if (openingRef.current !== opening || held()) return;
    // The save of an edit made meanwhile does its own comparison.
    if (editCountsRef?.current.get(path) !== editCount) return;
    const latest = latestRef.current;
    const buffer = latest.fileContent;
    const known = store.contentInStep(path) ?? buffer;
    if (fresh === known) return;
    if (fresh === buffer) store.setInStep(path, fresh);
    else if (buffer === known) show(path, fresh, editCount);
    else outsideRef.current?.onConflict(path, buffer, fresh);
  }, [fs, store, editCountsRef, show]);

  useEffect(() => {
    const check = () => {
      if (document.visibilityState === "visible") void checkOutside();
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [checkOutside]);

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
        if (outsideRef.current?.isAsking(currentFilePath)) return;
        const latest = latestRef.current;
        if (fresh === latest.fileContent && latest.editCount === editCount) {
          store?.setInStep(currentFilePath, fresh);
          return;
        }
        show(currentFilePath, fresh, editCount);
      })();
    });
    return () => {
      cancelled = true;
      disposable?.dispose();
    };
  }, [fs, store, currentFilePath, editCountsRef, show]);

  return checkOutside;
}
