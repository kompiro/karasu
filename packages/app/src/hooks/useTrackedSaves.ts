import { useCallback, useMemo, useRef } from "react";
import { isAtOrBelow } from "../utils/path-scope.js";
import type { SaveOutcome } from "./useOutsideChange.js";

interface TrackedSave {
  path: string;
  /** Its file is being deleted: nobody is asked about it. */
  dropped: boolean;
}

export interface TrackedSaves {
  /** Runs a save, which lasts until the question it led to is answered. */
  track: (path: string, run: (save: TrackedSave) => Promise<SaveOutcome>) => Promise<SaveOutcome>;
  /** Resolves once the saves under way have ended: `replaced` when one of them was. */
  settleSaves: () => Promise<SaveOutcome>;
  hasSaves: () => boolean;
  /** Marks the saves at or below `path` as dropped. */
  dropSaves: (path: string) => void;
}

/** The editor's saves under way, of the open file and of those left before. */
export function useTrackedSaves(): TrackedSaves {
  const savesRef = useRef(new Map<TrackedSave, Promise<SaveOutcome>>());

  const track = useCallback<TrackedSaves["track"]>(async (path, run) => {
    const save = { path, dropped: false };
    const ended = run(save);
    savesRef.current.set(save, ended);
    try {
      return await ended;
    } finally {
      savesRef.current.delete(save);
    }
  }, []);

  const settleSaves = useCallback(async (): Promise<SaveOutcome> => {
    const ended = await Promise.allSettled(savesRef.current.values());
    const replaced = ended.some((save) => save.status === "fulfilled" && save.value === "replaced");
    return replaced ? "replaced" : "saved";
  }, []);

  const hasSaves = useCallback(() => savesRef.current.size > 0, []);
  const dropSaves = useCallback((path: string) => {
    for (const save of savesRef.current.keys()) save.dropped ||= isAtOrBelow(save.path, path);
  }, []);

  return useMemo(
    () => ({ track, settleSaves, hasSaves, dropSaves }),
    [track, settleSaves, hasSaves, dropSaves],
  );
}
