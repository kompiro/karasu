import { useCallback, useEffect, useRef, type Dispatch, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { AppAction } from "../state/app-reducer.js";
import { isAtOrBelow } from "../utils/path-scope.js";
import type { EditorSaves } from "./useEditorSaves.js";
import type { FileRenamedHandler } from "./useFileTreeOps.js";
import { useLatestRef } from "./useLatestRef.js";

interface UseOpenFileTrackingArgs {
  currentFilePath: string | null;
  fileContent: string;
  dispatch: Dispatch<AppAction>;
  followFileChange: (from: string, to: string | null) => void;
  readAfterCopy: (to: string, copied: Promise<void>) => void;
  editorSavesRef: RefObject<EditorSaves | null>;
}

interface OpenFileTracking {
  handleFileRenameStart: (newPath: string, copied: Promise<void>) => void;
  /** Resolves to the open file at its new path when its buffer was saved there. */
  handleFileRenamed: FileRenamedHandler;
  handleFileDeleted: (path: string) => void;
}

/**
 * Keeps the editor on a path that exists when the file tree renames or deletes
 * something. The changed path may be a folder's: a file below it has moved or
 * gone as well, and left open on its old path, the next keystroke would save
 * there and bring the old folder back (#4082).
 *
 * Copying a folder takes time, and the visitor can type meanwhile, or open
 * another file. So the editor moves before the old path is removed, with the
 * buffer it has then, and what may not have reached the copy is saved.
 */
export function useOpenFileTracking({
  currentFilePath,
  fileContent,
  dispatch,
  followFileChange,
  readAfterCopy,
  editorSavesRef,
}: UseOpenFileTrackingArgs): OpenFileTracking {
  const openRef = useLatestRef({ path: currentFilePath, content: fileContent });
  /**
   * The open file as the rename under way found it. `touched` says that the copy
   * may be older than the buffer. It stays set when an edit is undone, as the
   * copy may have the edit, and is set for a file opened since the start, which
   * may have been edited before it was left and opened again.
   */
  const sinceStartRef = useRef({ path: currentFilePath, content: fileContent, touched: true });

  useEffect(() => {
    const since = sinceStartRef.current;
    if (since.path !== currentFilePath || since.content !== fileContent) since.touched = true;
  }, [currentFilePath, fileContent]);

  const handleFileRenameStart = useCallback(
    (newPath: string, copied: Promise<void>) => {
      sinceStartRef.current = { ...openRef.current, touched: false };
      readAfterCopy(newPath, copied);
    },
    [openRef, readAfterCopy],
  );

  const handleFileRenamed = useCallback(
    async (oldPath: string, newPath: string, copied?: ReadonlyMap<string, string>) => {
      await editorSavesRef.current?.settleBeforeMove(oldPath);
      // A key pressed just before may not be committed yet.
      flushSync(() => {});
      const { touched } = sinceStartRef.current;
      const oldOpenPath = openRef.current.path ?? "";
      const inStep = editorSavesRef.current?.contentInStep(oldOpenPath);
      // Committed at once: a key pressed from here on saves to the new path.
      flushSync(() => dispatch({ type: "FILE_OR_FOLDER_MOVED", from: oldPath, to: newPath }));
      editorSavesRef.current?.moved(oldPath, newPath);
      followFileChange(oldPath, newPath);
      const { path } = openRef.current;
      if (!touched || !path || !isAtOrBelow(path, newPath)) return null;
      await editorSavesRef.current?.saveBuffer(copied?.get(path));
      // A save that was still on its way to the old path has moved it on.
      return { path, inStep: editorSavesRef.current?.contentInStep(oldOpenPath) ?? inStep };
    },
    [openRef, dispatch, followFileChange, editorSavesRef],
  );

  const handleFileDeleted = useCallback(
    (path: string) => {
      editorSavesRef.current?.drop(path);
      // Committed at once: no key pressed from here on saves below `path`.
      flushSync(() => dispatch({ type: "FILE_OR_FOLDER_DELETED", path }));
      followFileChange(path, null);
    },
    [dispatch, followFileChange, editorSavesRef],
  );

  return { handleFileRenameStart, handleFileRenamed, handleFileDeleted };
}
