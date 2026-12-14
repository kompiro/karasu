import { useCallback, useEffect, useRef, type Dispatch } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";
import { isAtOrBelow, pathAfterMove } from "../utils/path-scope.js";
import { useLatestRef } from "./useLatestRef.js";

interface UseOpenFileTrackingArgs {
  fs: FileSystemProvider;
  currentFilePath: string | null;
  fileContent: string;
  dispatch: Dispatch<AppAction>;
  selectFile: (path: string) => Promise<unknown>;
  followFileChange: (from: string, to: string | null) => boolean;
}

interface OpenFileTracking {
  handleFileRenameStart: () => void;
  handleFileRenamed: (oldPath: string, newPath: string) => void;
  handleFileDeleted: (path: string) => void;
}

/** The open file as the rename under way found it, or as it was opened since. */
interface OpenFileAtRename {
  path: string | null;
  content: string;
  openedSinceStart: boolean;
}

/**
 * Keeps the editor on a path that exists when the file tree renames or deletes
 * something. The changed path may be a folder's: a file below it has moved or
 * gone as well, and left open on its old path, the next keystroke would save
 * there and bring the old folder back (#4082).
 *
 * The open file is read when the operation ends, not when it started: copying
 * a folder takes time, and the visitor can open another file meanwhile, or type.
 * What they typed was saved to the old path, after the copy or before it, so
 * the buffer is what the new path has to hold. It stays in the editor and is
 * saved there; reading the copy back would drop it.
 */
export function useOpenFileTracking({
  fs,
  currentFilePath,
  fileContent,
  dispatch,
  selectFile,
  followFileChange,
}: UseOpenFileTrackingArgs): OpenFileTracking {
  const openRef = useLatestRef({ path: currentFilePath, content: fileContent });
  const atRenameRef = useRef<OpenFileAtRename>({ path: null, content: "", openedSinceStart: true });

  useEffect(() => {
    if (atRenameRef.current.path === currentFilePath) return;
    atRenameRef.current = { path: currentFilePath, content: fileContent, openedSinceStart: true };
  }, [currentFilePath, fileContent]);

  const handleFileRenameStart = useCallback(() => {
    atRenameRef.current = { ...openRef.current, openedSinceStart: false };
  }, [openRef]);

  const handleFileRenamed = useCallback(
    (oldPath: string, newPath: string) => {
      dispatch({ type: "FILE_OR_FOLDER_MOVED", from: oldPath, to: newPath });
      const selecting = followFileChange(oldPath, newPath);
      const { path, content } = openRef.current;
      if (!path || !isAtOrBelow(path, oldPath)) return;
      const movedPath = pathAfterMove(path, oldPath, newPath);
      if (content !== atRenameRef.current.content) void fs.writeFile(movedPath, content);
      // It may have been read when the old path was already gone, and be empty.
      else if (atRenameRef.current.openedSinceStart && !selecting) void selectFile(movedPath);
    },
    [openRef, fs, dispatch, selectFile, followFileChange],
  );

  const handleFileDeleted = useCallback(
    (path: string) => {
      dispatch({ type: "FILE_OR_FOLDER_DELETED", path });
      followFileChange(path, null);
    },
    [dispatch, followFileChange],
  );

  return { handleFileRenameStart, handleFileRenamed, handleFileDeleted };
}
