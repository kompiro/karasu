import type { FileSystemProvider } from "@karasu-tools/core";
import { useCallback, type RefObject } from "react";
import type { EditorStore } from "../fs/editor-store.js";
import { isAtOrBelow } from "../utils/path-scope.js";
import { useLatestRef } from "./useLatestRef.js";

interface UseSettleBeforeMoveArgs {
  store: (FileSystemProvider & EditorStore) | null;
  currentFilePath: string | null;
  composingRef: RefObject<boolean>;
  settleSaves: () => Promise<unknown>;
  hasSaves: () => boolean;
  /** Loads or asks about what another tab wrote to the open file. */
  checkOutside: () => Promise<void>;
}

const COMPOSITION_POLL_MS = 50;

/** Whether the disk has a change of the file that the editor lacks. */
async function changedOutside(store: UseSettleBeforeMoveArgs["store"], path: string) {
  const disk = await store?.readFile(path).catch(() => undefined);
  return disk !== undefined && disk !== store?.contentInStep(path);
}

/** `EditorSaves.settleBeforeMove`: the editor's part of a rename, before the old path goes. */
export function useSettleBeforeMove({
  store,
  currentFilePath,
  composingRef,
  settleSaves,
  hasSaves,
  checkOutside,
}: UseSettleBeforeMoveArgs): (from: string) => Promise<void> {
  const openPathRef = useLatestRef(currentFilePath);
  return useCallback(
    async (from: string) => {
      for (;;) {
        await settleSaves();
        const open = openPathRef.current;
        if (!open || !isAtOrBelow(open, from)) return;
        if (composingRef.current && (await changedOutside(store, open))) {
          // The check would skip the file until the composition has ended. Without
          // such a change the composition goes on through the rename (#4101).
          await new Promise((resolve) => setTimeout(resolve, COMPOSITION_POLL_MS));
          continue;
        }
        await checkOutside();
        if (!hasSaves()) return;
      }
    },
    [store, settleSaves, checkOutside, hasSaves, openPathRef, composingRef],
  );
}
