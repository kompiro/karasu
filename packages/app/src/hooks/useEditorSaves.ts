import { useCallback, useEffect, type RefObject } from "react";
import type { EditorStore } from "../fs/editor-store.js";
import { isAtOrBelow, moveKeys } from "../utils/path-scope.js";
import { useLatestRef } from "./useLatestRef.js";
import type { useOutsideChange } from "./useOutsideChange.js";
import type { TrackedSaves } from "./useTrackedSaves.js";

/**
 * The editor's saves, for what moves or removes files: an operation of the file
 * tree (#4082), or another tab (#4478).
 */
export interface EditorSaves {
  /** Resolves once the saves under way have ended, and the questions they led to are answered. */
  settle: () => Promise<void>;
  /**
   * Before the file or folder `from` moves: resolves once the open file there has
   * no save under way and no change from another tab that the editor lacks (#4075).
   */
  settleBeforeMove: (from: string) => Promise<void>;
  /** `from` is `to` now, for the editor too. */
  moved: (from: string, to: string) => void;
  /**
   * Saves the buffer over `copied`, which this tab has just put at the new path. A
   * file that has something else by now was written by another tab: that is asked about.
   */
  saveBuffer: (copied: string | undefined) => Promise<void>;
  /** The content that the editor and the disk last agreed on for `path`. */
  contentInStep: (path: string) => string | undefined;
  /** What is at or below `path` is being deleted: what was typed there is not asked about. */
  drop: (path: string) => void;
  /**
   * Another tab renamed `from` to `to`. Whatever is under way below `from` goes on
   * at `to`: saves that wait, questions, and the content last agreed on.
   */
  follow: (from: string, to: string) => void;
  /**
   * Resolves once nothing typed at or below `path` is still on its way to the disk,
   * a composition in the open file and an unanswered question included.
   */
  settleAt: (path: string) => Promise<void>;
  /** Goes up with every edit of `path`. */
  editsOf: (path: string) => number;
  /** Compares the open file with the disk, as on coming back to the tab. */
  checkOutside: () => Promise<void>;
}

interface UseEditorSavesArgs {
  savesRef: RefObject<EditorSaves | null> | undefined;
  store: EditorStore | null;
  currentFilePath: string | null;
  saves: TrackedSaves;
  outside: ReturnType<typeof useOutsideChange>;
  editCountsRef: RefObject<Map<string, number>>;
  lastEditsRef: RefObject<Map<string, string>>;
  composingRef: RefObject<boolean>;
  settleBeforeMove: EditorSaves["settleBeforeMove"];
  saveBuffer: EditorSaves["saveBuffer"];
  checkOutside: EditorSaves["checkOutside"];
}

const COMPOSITION_POLL_MS = 50;

/** Hands the editor's saves to the owner of the file tree. */
export function useEditorSaves({
  savesRef,
  store,
  currentFilePath,
  saves,
  outside,
  editCountsRef,
  lastEditsRef,
  composingRef,
  settleBeforeMove,
  saveBuffer,
  checkOutside,
}: UseEditorSavesArgs): void {
  const openPathRef = useLatestRef(currentFilePath);
  const { settleSaves, settleSavesAt, dropSaves, moveSaves } = saves;
  const { drop, follow } = outside;

  const settleAt = useCallback(
    async (path: string) => {
      for (;;) {
        await settleSavesAt(path);
        const open = openPathRef.current;
        if (!composingRef.current || !open || !isAtOrBelow(open, path)) return;
        await new Promise((resolve) => setTimeout(resolve, COMPOSITION_POLL_MS));
      }
    },
    [settleSavesAt, openPathRef, composingRef],
  );

  useEffect(() => {
    if (!savesRef) return;
    savesRef.current = {
      settle: settleSaves,
      settleBeforeMove,
      moved: (from, to) => store?.moveInStep(from, to),
      saveBuffer,
      contentInStep: (path) => store?.contentInStep(path),
      drop: (path) => {
        dropSaves(path);
        drop(path);
      },
      follow: (from, to) => {
        moveSaves(from, to);
        // The old file here may be gone, and `from` in its place, before we hear of
        // either. What is kept of the open file is not what is there now.
        const open = openPathRef.current ?? "";
        const isReplaced = isAtOrBelow(open, to) && !isAtOrBelow(open, from);
        const moveKept = <T>(kept: Map<string, T>) => {
          const own = kept.get(open);
          moveKeys(kept, from, to);
          if (isReplaced && own !== undefined) kept.set(open, own);
        };
        moveKept(editCountsRef.current);
        moveKept(lastEditsRef.current);
        const inStep = isReplaced ? store?.contentInStep(open) : undefined;
        store?.followMove(from, to);
        if (inStep !== undefined) store?.setInStep(open, inStep);
        follow(from, to);
      },
      settleAt,
      editsOf: (path) => editCountsRef.current.get(path) ?? 0,
      checkOutside,
    };
    return () => {
      savesRef.current = null;
    };
  }, [
    savesRef,
    store,
    settleSaves,
    settleBeforeMove,
    saveBuffer,
    dropSaves,
    drop,
    moveSaves,
    follow,
    settleAt,
    openPathRef,
    editCountsRef,
    lastEditsRef,
    checkOutside,
  ]);
}
