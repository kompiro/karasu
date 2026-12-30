import { useCallback, type RefObject } from "react";
import { isAtOrBelow } from "../utils/path-scope.js";
import { useLatestRef } from "./useLatestRef.js";

interface UseSettleBeforeMoveArgs {
  currentFilePath: string | null;
  composingRef: RefObject<boolean>;
  settleSaves: () => Promise<unknown>;
  hasSaves: () => boolean;
  /** Loads or asks about what another tab wrote to the open file. */
  checkOutside: () => Promise<void>;
}

const COMPOSITION_POLL_MS = 50;

/** `EditorSaves.settleBeforeMove`: the editor's part of a rename, before the old path goes. */
export function useSettleBeforeMove({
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
        if (composingRef.current) {
          // The check would skip the file, and what is being composed is not here yet.
          await new Promise((resolve) => setTimeout(resolve, COMPOSITION_POLL_MS));
          continue;
        }
        await checkOutside();
        if (!hasSaves()) return;
      }
    },
    [settleSaves, checkOutside, hasSaves, openPathRef, composingRef],
  );
}
