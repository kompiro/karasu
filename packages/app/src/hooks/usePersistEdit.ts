import { useCallback, useRef, type RefObject } from "react";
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
  composingRef: RefObject<boolean>;
  outside: ReturnType<typeof useOutsideChange>;
  /** Puts `content` in the editor when `path` is the open file. */
  showContent: (path: string, content: string) => void;
  track: TrackedSaves["track"];
  onSaveFailed?: (path: string, error: unknown) => void;
}

/**
 * Saves an edit of the open file. With `compare`, a change from another tab is not
 * written over: it is asked about, or loaded when the edit took back what was typed.
 */
export function usePersistEdit({
  fs,
  store,
  currentFilePath,
  dispatch,
  recompile,
  editCountsRef,
  composingRef,
  outside: { ask, join, isAsking, settle },
  showContent,
  track,
  onSaveFailed,
}: UsePersistEditArgs): (value: string, compare: boolean) => Promise<SaveOutcome> {
  const lastEditsRef = useRef(new Map<string, string>());
  return useCallback(
    async (value: string, compare: boolean): Promise<SaveOutcome> => {
      dispatch({ type: "UPDATE_FILE_CONTENT", path: currentFilePath, content: value });
      if (!currentFilePath) return "saved";
      const path = currentFilePath;
      const countEdit = () => {
        const counts = editCountsRef.current;
        counts.set(path, (counts.get(path) ?? 0) + 1);
      };
      countEdit();
      const edit = editCountsRef.current.get(path);
      lastEditsRef.current.set(path, value);
      join(path, value);
      let outcome: SaveOutcome;
      try {
        outcome = await track(path, async (save) => {
          if (!store) await fs.writeFile(path, value);
          else if (!compare) await store.saveUnchecked(path, value);
          else {
            const result = await store.save(path, value);
            if (result !== "saved") {
              if (save.dropped) return "replaced";
              const undone = value === store.contentInStep(path) && !composingRef.current;
              if (!undone || isAsking(path) || editCountsRef.current.get(path) !== edit) {
                // Not `value`: the save of what was typed since may fail, and not get here.
                return ask(path, lastEditsRef.current.get(path) ?? value, result.conflict);
              }
              // Typed, and taken back: nothing here is unsaved.
              store.setInStep(path, result.conflict);
              showContent(path, result.conflict);
              return "replaced";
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
      onSaveFailed,
    ],
  );
}
