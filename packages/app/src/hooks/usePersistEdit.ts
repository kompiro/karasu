import { useCallback, type RefObject } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { EditorStore } from "../fs/editor-store.js";
import type { AppAction } from "../state/app-reducer.js";
import type { SaveOutcome, useOutsideChange } from "./useOutsideChange.js";
import type { TrackedSaves } from "./useTrackedSaves.js";

interface UsePersistEditArgs {
  fs: FileSystemProvider;
  /** `fs`, where outside changes are looked for. */
  store: EditorStore | null;
  currentFilePath: string | null;
  dispatch: (action: AppAction) => void;
  recompile: () => void;
  /** See `useEditorExternalRefresh`. */
  editCountsRef: RefObject<Map<string, number>>;
  /** The last edit of each file. */
  lastEditsRef: RefObject<Map<string, string>>;
  composingRef: RefObject<boolean>;
  outside: ReturnType<typeof useOutsideChange>;
  /** Puts `content` in the editor when `path` is the open file. */
  showContent: (path: string, content: string) => void;
  track: TrackedSaves["track"];
  onSaveFailed?: (path: string, error: unknown) => void;
}

/**
 * Saves an edit of the open file. A change from another tab is not written over: it
 * is asked about, or loaded when the edit took back what was typed. `copied` is what
 * a rename of this tab has put at the path, which the editor has not seen.
 */
export function usePersistEdit({
  fs,
  store,
  currentFilePath,
  dispatch,
  recompile,
  editCountsRef,
  lastEditsRef,
  composingRef,
  outside: { ask, join, isAsking, settle },
  showContent,
  track,
  onSaveFailed,
}: UsePersistEditArgs): (value: string, copied?: string) => Promise<SaveOutcome> {
  return useCallback(
    async (value: string, copied?: string): Promise<SaveOutcome> => {
      dispatch({ type: "UPDATE_FILE_CONTENT", path: currentFilePath, content: value });
      if (!currentFilePath) return "saved";
      const path = currentFilePath;
      const countEdit = (at = path) => {
        const counts = editCountsRef.current;
        counts.set(at, (counts.get(at) ?? 0) + 1);
      };
      countEdit();
      const edit = editCountsRef.current.get(path);
      lastEditsRef.current.set(path, value);
      join(path, value);
      let outcome: SaveOutcome;
      // Another tab may rename the file before the save ends (#4478).
      let pathNow = () => path;
      try {
        outcome = await track(path, async (save) => {
          pathNow = () => save.path;
          if (!store) await fs.writeFile(path, value);
          else {
            const result = await store.save(path, value, copied);
            const at = save.path;
            if (result !== "saved") {
              if (save.dropped) return "replaced";
              const undone =
                copied === undefined && value === store.contentInStep(at) && !composingRef.current;
              if (!undone || isAsking(at) || editCountsRef.current.get(at) !== edit) {
                // Not `value`: the save of what was typed since may fail, and not get here.
                return ask(at, lastEditsRef.current.get(at) ?? value, result.conflict);
              }
              // Typed, and taken back: nothing here is unsaved.
              store.setInStep(at, result.conflict);
              showContent(at, result.conflict);
              return "replaced";
            }
            settle(at);
          }
          return "saved";
        });
      } catch (e) {
        // The disk keeps an older save. Counting the failure drops a read that
        // is about to return it, so what was typed stays in the editor.
        countEdit(pathNow());
        onSaveFailed?.(pathNow(), e);
        throw e;
      }
      recompile();
      return outcome;
    },
    [
      currentFilePath,
      fs,
      store,
      dispatch,
      recompile,
      track,
      ask,
      join,
      isAsking,
      settle,
      showContent,
      composingRef,
      editCountsRef,
      lastEditsRef,
      onSaveFailed,
    ],
  );
}
