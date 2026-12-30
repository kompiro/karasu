import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { editor } from "monaco-editor";
import { isEditorStore } from "../fs/editor-store.js";
import type { AppAction, AppState } from "../state/app-reducer.js";
import { useEditorExternalRefresh } from "./useEditorExternalRefresh.js";
import { useEditorInstance } from "./useEditorInstance.js";
import {
  useOutsideChange,
  type OutsideChangeQuestion,
  type SaveOutcome,
} from "./useOutsideChange.js";
import { useSettleBeforeMove } from "./useSettleBeforeMove.js";
import { useSourceFormatting } from "./useSourceFormatting.js";
import { useTrackedSaves } from "./useTrackedSaves.js";

/** The editor's saves, for an operation of the file tree that moves or removes files (#4082). */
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
  /** Saves the buffer over the copy that this tab has just made at its new path. */
  saveBuffer: () => Promise<void>;
  /** What is at or below `path` is being deleted: what was typed there is not asked about. */
  drop: (path: string) => void;
}

interface UseEditorDocumentArgs {
  fs: FileSystemProvider;
  currentFilePath: string | null;
  fileContent: string;
  dispatch: (action: AppAction) => void;
  /** Re-run the active view's compile after a document mutation. */
  recompile: () => void;
  /** What the last selection of a file brought (`AppState.loadedFile`). */
  loadedFile?: AppState["loadedFile"];
  /** Set where no editor is shown: then nobody can be asked about outside changes. */
  hideEditor?: boolean;
  /** Told of an edit that could not be saved. */
  onSaveFailed?: (path: string, error: unknown) => void;
  onEditorReady?: (instance: editor.IStandaloneCodeEditor) => void;
  savesRef?: RefObject<EditorSaves | null>;
}

interface EditorDocument {
  /**
   * Persist an editor edit: update state, write, recompile. Another tab may have
   * written the file: then the edit waits for the answer, and is `replaced` when
   * the other content was taken (#4075).
   */
  handleEditorChange: (value: string) => Promise<SaveOutcome>;
  /**
   * Resolves once the saves under way have ended, of this file or of one left
   * before: `replaced` when one of them was given up for another tab's content.
   */
  settleSaves: () => Promise<SaveOutcome>;
  handleEditorReady: (instance: editor.IStandaloneCodeEditor) => void;
  focusEditor: () => void;
  /** The question to show about a file that changed outside this tab. */
  outsideChange: OutsideChangeQuestion;
  /** Format the current `.krs` source; no-op on parse error or no change. */
  handleFormat: () => void;
  /** Tidy the current `.krs.style` source; no-op when nothing changes. */
  handleTidyStyle: () => void;
  /** True when the open file is a `.krs.style` stylesheet. */
  isStyleFile: boolean;
}

/**
 * Owns the editor document lifecycle that AppShell previously inlined:
 * auto-save, the external-refresh watcher that reconciles Monaco with disk, and
 * the Format / Tidy actions. Extracted from AppShell to shrink its
 * god-component surface (#1541).
 *
 * `fs` must run the writes to one file in the order they are asked for, as
 * `ObservableFileSystemProvider` does: OPFS commits on `close()`, so an older
 * keystroke's write could otherwise land after a newer one (#1535). There is no
 * queue here, because a save waiting in one would be unknown to the provider,
 * and a read would not wait for it (#4057).
 */
export function useEditorDocument({
  fs,
  currentFilePath,
  fileContent,
  dispatch,
  recompile,
  loadedFile = null,
  hideEditor = false,
  onSaveFailed,
  onEditorReady,
  savesRef: exposedSavesRef,
}: UseEditorDocumentArgs): EditorDocument {
  const store = useMemo(() => (!hideEditor && isEditorStore(fs) ? fs : null), [fs, hideEditor]);
  const editCountsRef = useRef(new Map<string, number>());
  const { handleEditorReady, composingRef, focusEditor } = useEditorInstance(onEditorReady);

  // Before the first key can be pressed in the file, and only here: a read that
  // did not reach the editor must not count as seen (#4075).
  useLayoutEffect(() => {
    if (loadedFile) store?.setInStep(loadedFile.path, loadedFile.content);
  }, [store, loadedFile]);

  const showContent = useCallback(
    (path: string, content: string) => dispatch({ type: "UPDATE_FILE_CONTENT", path, content }),
    [dispatch],
  );
  const { question, ask, join, isAsking, settle, drop } = useOutsideChange(store, showContent);

  const { track, settleSaves, hasSaves, dropSaves } = useTrackedSaves();

  const persist = useCallback(
    async (value: string, compare: boolean): Promise<SaveOutcome> => {
      dispatch({ type: "UPDATE_FILE_CONTENT", path: currentFilePath, content: value });
      if (!currentFilePath) return "saved";
      const path = currentFilePath;
      const countEdit = () => {
        const counts = editCountsRef.current;
        counts.set(path, (counts.get(path) ?? 0) + 1);
      };
      countEdit();
      join(path, value);
      let outcome: SaveOutcome;
      try {
        outcome = await track(path, async (save) => {
          if (!store) await fs.writeFile(path, value);
          else if (!compare) await store.saveUnchecked(path, value);
          else {
            const result = await store.save(path, value);
            if (result !== "saved") {
              return save.dropped ? "replaced" : ask(path, value, result.conflict);
            }
            settle(path);
          }
          return "saved";
        });
      } catch (e) {
        // The disk keeps an older save. Counting the failure drops a read that
        // is about to return it, so what was typed stays in the editor.
        countEdit();
        onSaveFailed?.(path, e);
        throw e;
      }
      recompile();
      return outcome;
    },
    [currentFilePath, fs, store, dispatch, recompile, track, ask, join, settle, onSaveFailed],
  );
  const handleEditorChange = useCallback((value: string) => persist(value, true), [persist]);

  // External writes (GUI direction append, AI translate, snapshot writes, …)
  // reach the editor via the ObservableFileSystemProvider. Refresh Monaco's
  // buffer when disk diverges from state — but not for our own auto-save
  // (#1535).
  const checkOutside = useEditorExternalRefresh({
    fs,
    currentFilePath,
    fileContent,
    dispatch,
    onRefresh: recompile,
    editCountsRef,
    outside: store
      ? {
          composingRef,
          isAsking,
          onConflict: (path, mine, disk) =>
            void track(path, () => ask(path, mine, disk)).then(recompile),
        }
      : undefined,
  });

  // The checks of the time the question was open were skipped.
  const asking = question.change !== null;
  const wasAskingRef = useRef(false);
  useEffect(() => {
    if (wasAskingRef.current && !asking) void checkOutside();
    wasAskingRef.current = asking;
  }, [asking, checkOutside]);

  const settleBeforeMove = useSettleBeforeMove({
    store,
    currentFilePath,
    composingRef,
    settleSaves,
    hasSaves,
    checkOutside,
  });

  useEffect(() => {
    if (!exposedSavesRef) return;
    exposedSavesRef.current = {
      settle: async () => void (await settleSaves()),
      settleBeforeMove,
      moved: (from, to) => store?.moveInStep(from, to),
      saveBuffer: async () => void (await persist(fileContent, false)),
      drop: (path) => {
        dropSaves(path);
        drop(path);
      },
    };
    return () => {
      exposedSavesRef.current = null;
    };
  }, [
    exposedSavesRef,
    settleSaves,
    settleBeforeMove,
    store,
    persist,
    fileContent,
    dropSaves,
    drop,
  ]);

  const { handleFormat, handleTidyStyle } = useSourceFormatting(fileContent, handleEditorChange);

  const isStyleFile = currentFilePath?.endsWith(".krs.style") ?? false;

  return {
    handleEditorChange,
    settleSaves,
    handleEditorReady,
    focusEditor,
    outsideChange: question,
    handleFormat,
    handleTidyStyle,
    isStyleFile,
  };
}
