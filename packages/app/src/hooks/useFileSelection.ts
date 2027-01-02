import { useCallback, useRef, type Dispatch } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";
import { endDeepLinkRestore } from "../state/deep-link-restore.js";
import { keepDocumentFor, openDocument } from "../state/open-document.js";
import { isAtOrBelow, pathAfterMove } from "../utils/path-scope.js";

/**
 * How a file selection ended: the file is open (a missing file opens as an
 * empty buffer), its read failed, or a later selection of another file took
 * over before it landed (#3598).
 */
export type FileSelectionStatus = "opened" | "failed" | "superseded";

interface InFlightSelection {
  path: string;
  fallback: string | undefined;
  /** A document was opened after this was asked for, and stays when it lands (#4479). */
  keepsDocument?: boolean;
  landed: Promise<FileSelectionStatus>;
}

interface UseFileSelectionResult {
  /**
   * Resolves to how the selection ended. A request for the file already
   * being read joins that read. When the read fails and nothing newer was
   * asked for, `fallback` is selected instead (#3598).
   */
  selectFile: (path: string, fallback?: string) => Promise<FileSelectionStatus>;
  /**
   * Treats the open file as selected again without reading it: the view resets
   * as it does on a selection, and a read still in flight no longer lands. The
   * buffer stays, so a keystroke during a read cannot be replaced by what that
   * read returns (TPL-1535).
   */
  keepOpenFile: () => void;
  /**
   * The visitor's click on `path` while `openFilePath` is open. Clicking the
   * open file keeps its buffer (`keepOpenFile`); any other file is read. A
   * write from another tab, which the watcher does not see, is loaded by
   * `useFollowOtherTabs` or on coming back to the tab, not by this click (#4075).
   * A document opens beside the diagram, and the editor keeps its file (#4479).
   */
  clickFile: (path: string, openFilePath: string | null) => void;
  selectFileWithContent: (path: string, content: string) => void;
  /**
   * The file or folder `from` was moved to `to`, or deleted (`null`). A read in
   * flight for a file there would end as "missing" and open an empty buffer on
   * the old path, so it starts over on the new one, or is dropped (#4082).
   */
  followFileChange: (from: string, to: string | null) => void;
  /**
   * A rename is copying to `to`. Until `copied` settles, what is there may lack
   * the last edits made at the old path, so a file there is read after that (#4057).
   */
  readAfterCopy: (to: string, copied: Promise<void>) => void;
}

/**
 * Shared file-selection logic for mode apps.
 *
 * - `selectFile(path)` reads from the filesystem and dispatches SELECT_FILE.
 *   A missing file falls back to empty content so the app still navigates
 *   (e.g. a freshly referenced path). A read failure on a file that *exists*
 *   does NOT fall back to an empty buffer — that buffer would be auto-saved
 *   over the real file on the next keystroke (#1536); the selection is aborted
 *   instead, leaving the current file intact, and so is one where the store
 *   cannot say whether the file exists (#4091). It reads the open file too, such
 *   as one that was gone from disk and is created anew (#3626).
 * - `clickFile(path, openFilePath)` is the file tree's click, which must not
 *   read the open file back over what the visitor is typing (#3626).
 * - `selectFileWithContent(path, content)` dispatches SELECT_FILE directly for
 *   callers that already have the content (e.g. HTTP fetch in ServeMode,
 *   bootstrap sample in MemoryMode).
 */
export function useFileSelection(
  fs: FileSystemProvider,
  dispatch: Dispatch<AppAction>,
): UseFileSelectionResult {
  // Monotonic token so a slow read for an earlier click can't overwrite the
  // selection made by a later click (#1536).
  const latestSelectionRef = useRef(0);
  // The latest selection while its read is in flight. Asking for the same
  // file again joins it instead of superseding it (#3598): the boot opens the
  // file a deep link names from the project switch and from the hash, and
  // neither should read the other's request as failed.
  const inFlightRef = useRef<InFlightSelection | null>(null);
  // Where a rename is copying to, and whether the copy succeeded once it ends.
  const copyRef = useRef<{ to: string; succeeded: Promise<boolean> } | null>(null);

  const selectFile = useCallback(
    (path: string, fallback?: string) => {
      const select = (target: string, orElse?: string): Promise<FileSelectionStatus> => {
        const joined = inFlightRef.current;
        if (joined?.path === target) {
          joined.fallback ??= orElse;
          return joined.landed;
        }
        const seq = ++latestSelectionRef.current;
        // A later request for the same file may add the fallback while this reads.
        const request: Omit<InFlightSelection, "landed"> = { path: target, fallback: orElse };
        const landed = (async (): Promise<FileSelectionStatus> => {
          const copy = copyRef.current;
          const copyFailed = !!copy && isAtOrBelow(target, copy.to) && !(await copy.succeeded);
          let content: string;
          try {
            content = await fs.readFile(target);
          } catch {
            // Distinguish "missing" (navigate to an empty buffer) from "exists but
            // the read transiently failed" — landing on an editable empty buffer in
            // the latter case lets the next keystroke clobber the real file (#1536).
            // A store that cannot say either way counts as the latter (#4091), and
            // so does a copy that failed: a buffer there would take the name (#4057).
            const mayExist = copyFailed || (await fs.exists(target).catch(() => true));
            if (seq !== latestSelectionRef.current) return "superseded";
            if (mayExist) {
              // eslint-disable-next-line no-console
              console.error(`Failed to read file; keeping current selection: ${target}`);
              // Nothing newer was asked for, so the fallback opens instead.
              if (request.fallback) {
                void select(request.fallback);
                if (inFlightRef.current) inFlightRef.current.keepsDocument = request.keepsDocument;
              }
              return "failed";
            }
            content = "";
          }
          if (seq !== latestSelectionRef.current) return "superseded";
          if (request.keepsDocument) keepDocumentFor(target);
          dispatch({ type: "SELECT_FILE", path: target, content });
          return "opened";
        })().finally(() => {
          if (seq === latestSelectionRef.current) inFlightRef.current = null;
        });
        inFlightRef.current = Object.assign(request, { landed });
        return landed;
      };
      return select(path, fallback);
    },
    [fs, dispatch],
  );

  /** A later click wins over a file that is still being read. */
  const dropPending = useCallback(() => {
    latestSelectionRef.current++;
    inFlightRef.current = null;
  }, []);

  const keepOpenFile = useCallback(() => {
    dropPending();
    // The click asks for the root: a drill still pending must not land over it.
    endDeepLinkRestore();
    dispatch({ type: "RESET_FILE_VIEW" });
  }, [dispatch, dropPending]);

  const clickFile = useCallback(
    (path: string, openFilePath: string | null) => {
      if (path.endsWith(".md")) {
        // The editor keeps its file. Without one, it still gets the one being read.
        if (openFilePath) dropPending();
        else if (inFlightRef.current) inFlightRef.current.keepsDocument = true;
        openDocument(path);
      } else if (path === openFilePath) keepOpenFile();
      else {
        void selectFile(path);
        // It can be the file still being read, now asked for after the document.
        if (inFlightRef.current) inFlightRef.current.keepsDocument = false;
      }
    },
    [selectFile, keepOpenFile, dropPending],
  );

  const followFileChange = useCallback(
    (from: string, to: string | null) => {
      const pending = inFlightRef.current;
      if (!pending) return;
      if (pending.fallback && isAtOrBelow(pending.fallback, from)) {
        pending.fallback = to === null ? undefined : pathAfterMove(pending.fallback, from, to);
      }
      if (!isAtOrBelow(pending.path, from)) return;
      if (to !== null) {
        void selectFile(pathAfterMove(pending.path, from, to), pending.fallback);
        if (inFlightRef.current) inFlightRef.current.keepsDocument = pending.keepsDocument;
      } else {
        latestSelectionRef.current++;
        inFlightRef.current = null;
      }
    },
    [selectFile],
  );

  const readAfterCopy = useCallback((to: string, copied: Promise<void>) => {
    const done = (ok: boolean) => {
      if (copyRef.current === copy) copyRef.current = null;
      return ok;
    };
    const copy = {
      to,
      succeeded: copied.then(
        () => done(true),
        () => done(false),
      ),
    };
    copyRef.current = copy;
  }, []);

  const selectFileWithContent = useCallback(
    (path: string, content: string) => {
      dispatch({ type: "SELECT_FILE", path, content });
    },
    [dispatch],
  );

  return {
    selectFile,
    keepOpenFile,
    clickFile,
    selectFileWithContent,
    followFileChange,
    readAfterCopy,
  };
}
