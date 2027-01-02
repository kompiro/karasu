import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { editor } from "monaco-editor";
import { isEditorStore } from "../fs/editor-store.js";
import type { AppAction, AppState } from "../state/app-reducer.js";
import { useEditorExternalRefresh } from "./useEditorExternalRefresh.js";
import { useEditorInstance } from "./useEditorInstance.js";
import { useEditorSaves, type EditorSaves } from "./useEditorSaves.js";
import {
  useOutsideChange,
  type OutsideChangeQuestion,
  type SaveOutcome,
} from "./useOutsideChange.js";
import { usePersistEdit } from "./usePersistEdit.js";
import { useSettleBeforeMove } from "./useSettleBeforeMove.js";
import { useSourceFormatting } from "./useSourceFormatting.js";
import { useTrackedSaves, type TrackedSaves } from "./useTrackedSaves.js";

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
  /** For a write that goes with the edits: a rename or deletion waits for it as for a save. */
  trackAfterSaves: TrackedSaves["trackAfterSaves"];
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
  /** The open file is a picture (#4501): nothing that writes `.krs` may write into it. */
  isSvgFile: boolean;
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
  savesRef,
}: UseEditorDocumentArgs): EditorDocument {
  const store = useMemo(() => (!hideEditor && isEditorStore(fs) ? fs : null), [fs, hideEditor]);
  const editCountsRef = useRef(new Map<string, number>());
  const lastEditsRef = useRef(new Map<string, string>());
  const { handleEditorReady, composingRef, focusEditor } = useEditorInstance(onEditorReady);

  // Before the first key can be pressed in the file, and only here: a read that
  // did not reach the editor must not count as seen (#4075).
  useLayoutEffect(() => {
    if (loadedFile) store?.setInStep(loadedFile.path, loadedFile.content);
  }, [store, loadedFile]);

  const showContent = useCallback(
    // Committed at once: a key pressed before would save the old text over it.
    (path: string, content: string) =>
      flushSync(() => dispatch({ type: "UPDATE_FILE_CONTENT", path, content })),
    [dispatch],
  );
  const outside = useOutsideChange(store, showContent);
  const { question, ask, isAsking } = outside;

  const saves = useTrackedSaves();
  const { track, settleSaves, trackAfterSaves, hasSaves } = saves;

  const persist = usePersistEdit({
    fs,
    store,
    currentFilePath,
    dispatch,
    recompile,
    editCountsRef,
    lastEditsRef,
    composingRef,
    outside,
    showContent,
    track,
    onSaveFailed,
  });
  const handleEditorChange = useCallback((value: string) => persist(value), [persist]);
  const saveBuffer = useCallback(
    async (copied: string | undefined) => void (await persist(fileContent, copied)),
    [persist, fileContent],
  );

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

  useEditorSaves({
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
  });

  const { handleFormat, handleTidyStyle } = useSourceFormatting(fileContent, handleEditorChange);

  const isStyleFile = currentFilePath?.endsWith(".krs.style") ?? false;
  const isSvgFile = /\.svg$/i.test(currentFilePath ?? "");

  return {
    handleEditorChange,
    trackAfterSaves,
    handleEditorReady,
    focusEditor,
    outsideChange: question,
    handleFormat,
    handleTidyStyle,
    isStyleFile,
    isSvgFile,
  };
}
