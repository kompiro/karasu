import { useCallback, type Dispatch } from "react";
import type { AppAction } from "../state/app-reducer.js";
import { isAtOrBelow, pathAfterMove } from "../utils/path-scope.js";
import { useLatestRef } from "./useLatestRef.js";

interface UseOpenFileTrackingArgs {
  currentFilePath: string | null;
  dispatch: Dispatch<AppAction>;
  selectFile: (path: string) => Promise<unknown>;
}

interface OpenFileTracking {
  handleFileRenamed: (oldPath: string, newPath: string) => void;
  handleFileDeleted: (path: string) => void;
}

/**
 * Keeps the editor on a path that exists when the file tree renames or deletes
 * something. The changed path may be a folder's: a file below it has moved or
 * gone as well, and left open on its old path, the next keystroke would save
 * there and bring the old folder back (#4082).
 *
 * The open file is read when the operation ends, not when it started: copying
 * a folder takes time, and the visitor can open another file meanwhile.
 */
export function useOpenFileTracking({
  currentFilePath,
  dispatch,
  selectFile,
}: UseOpenFileTrackingArgs): OpenFileTracking {
  const currentFilePathRef = useLatestRef(currentFilePath);

  const handleFileRenamed = useCallback(
    (oldPath: string, newPath: string) => {
      dispatch({ type: "FILE_OR_FOLDER_MOVED", from: oldPath, to: newPath });
      const open = currentFilePathRef.current;
      if (open && isAtOrBelow(open, oldPath))
        void selectFile(pathAfterMove(open, oldPath, newPath));
    },
    [currentFilePathRef, dispatch, selectFile],
  );

  const handleFileDeleted = useCallback(
    (path: string) => {
      dispatch({ type: "FILE_OR_FOLDER_DELETED", path });
      const open = currentFilePathRef.current;
      if (open && isAtOrBelow(open, path)) dispatch({ type: "SELECT_FILE", path: "", content: "" });
    },
    [currentFilePathRef, dispatch],
  );

  return { handleFileRenamed, handleFileDeleted };
}
