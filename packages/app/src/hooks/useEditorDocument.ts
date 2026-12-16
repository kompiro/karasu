import { useCallback, useRef } from "react";
import { format, FormatError, tidyStyleSheet } from "@karasu-tools/core";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";
import { useEditorExternalRefresh } from "./useEditorExternalRefresh.js";

interface UseEditorDocumentArgs {
  fs: FileSystemProvider;
  currentFilePath: string | null;
  fileContent: string;
  dispatch: (action: AppAction) => void;
  /** Re-run the active view's compile after a document mutation. */
  recompile: () => void;
}

interface EditorDocument {
  /** Persist an editor edit: update state, write, recompile. */
  handleEditorChange: (value: string) => Promise<void>;
  /** Resolves once the saves under way have ended, of this file or of one left before. */
  settleSaves: () => Promise<void>;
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
}: UseEditorDocumentArgs): EditorDocument {
  const editCountsRef = useRef(new Map<string, number>());

  const savesRef = useRef(new Set<Promise<void>>());
  const settleSaves = useCallback(async () => {
    await Promise.allSettled(savesRef.current);
  }, []);

  const handleEditorChange = useCallback(
    async (value: string) => {
      dispatch({ type: "UPDATE_FILE_CONTENT", path: currentFilePath, content: value });
      if (!currentFilePath) return;
      const countEdit = () => {
        const counts = editCountsRef.current;
        counts.set(currentFilePath, (counts.get(currentFilePath) ?? 0) + 1);
      };
      countEdit();
      const save = fs.writeFile(currentFilePath, value);
      savesRef.current.add(save);
      try {
        await save;
      } catch (e) {
        // The disk keeps an older save. Counting the failure drops a read that
        // is about to return it, so what was typed stays in the editor.
        countEdit();
        throw e;
      } finally {
        savesRef.current.delete(save);
      }
      recompile();
    },
    [currentFilePath, fs, dispatch, recompile],
  );

  // External writes (GUI direction append, AI translate, snapshot writes, …)
  // reach the editor via the ObservableFileSystemProvider. Refresh Monaco's
  // buffer when disk diverges from state — but not for our own auto-save
  // (#1535).
  useEditorExternalRefresh({
    fs,
    currentFilePath,
    fileContent,
    dispatch,
    onRefresh: recompile,
    editCountsRef,
  });

  const handleFormat = useCallback(() => {
    if (!fileContent) return;
    let formatted: string;
    try {
      formatted = format(fileContent);
    } catch (e) {
      if (e instanceof FormatError) return;
      throw e;
    }
    if (formatted !== fileContent) {
      handleEditorChange(formatted);
    }
  }, [fileContent, handleEditorChange]);

  const handleTidyStyle = useCallback(() => {
    if (!fileContent) return;
    const result = tidyStyleSheet(fileContent);
    if (result.changed) {
      handleEditorChange(result.output);
    }
  }, [fileContent, handleEditorChange]);

  const isStyleFile = currentFilePath?.endsWith(".krs.style") ?? false;

  return { handleEditorChange, settleSaves, handleFormat, handleTidyStyle, isStyleFile };
}
