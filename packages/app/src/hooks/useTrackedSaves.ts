import { useCallback, useMemo, useRef } from "react";
import { isAtOrBelow, pathAfterMove } from "../utils/path-scope.js";
import type { SaveOutcome } from "./useOutsideChange.js";

interface TrackedSave {
  /** Where its file is by now: another tab may rename it before the save ends (#4478). */
  path: string;
  /** Its file is being deleted: nobody is asked about it. */
  dropped: boolean;
}

export interface TrackedSaves {
  /** Runs a save, which lasts until the question it led to is answered. */
  track: (path: string, run: (save: TrackedSave) => Promise<SaveOutcome>) => Promise<SaveOutcome>;
  /** Resolves once the saves under way have ended. */
  settleSaves: () => Promise<void>;
  /** Resolves once no save of a file at or below `path` is left, also of those begun meanwhile. */
  settleSavesAt: (path: string) => Promise<void>;
  /**
   * Tracks `run` as a save too, which begins once those under way have ended. It
   * does not when one of them for `path` was replaced: it was asked for on that edit.
   */
  trackAfterSaves: (
    path: string,
    run: (save: TrackedSave) => Promise<SaveOutcome>,
  ) => Promise<SaveOutcome>;
  hasSaves: () => boolean;
  /** Marks the saves at or below `path` as dropped. */
  dropSaves: (path: string) => void;
  /** The files at or below `from` are below `to` now. */
  moveSaves: (from: string, to: string) => void;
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

  const settleSaves = useCallback(async () => {
    await Promise.allSettled(savesRef.current.values());
  }, []);

  const settleSavesAt = useCallback(async (path: string) => {
    for (;;) {
      const there = [...savesRef.current].filter(([save]) => isAtOrBelow(save.path, path));
      if (there.length === 0) return;
      await Promise.allSettled(there.map(([, ended]) => ended));
    }
  }, []);

  const trackAfterSaves = useCallback<TrackedSaves["trackAfterSaves"]>(
    (path, run) => {
      // Both before `track`, or it would wait for itself.
      const settled = settleSaves();
      const before = [...savesRef.current].filter(([save]) => save.path === path);
      return track(path, async (save) => {
        await settled;
        for (const [, ended] of before) {
          if ((await ended.catch(() => "saved")) === "replaced") return "replaced";
        }
        return run(save);
      });
    },
    [track, settleSaves],
  );

  const hasSaves = useCallback(() => savesRef.current.size > 0, []);
  const dropSaves = useCallback((path: string) => {
    for (const save of savesRef.current.keys()) save.dropped ||= isAtOrBelow(save.path, path);
  }, []);
  const moveSaves = useCallback((from: string, to: string) => {
    for (const save of savesRef.current.keys()) save.path = pathAfterMove(save.path, from, to);
  }, []);

  return useMemo(
    () => ({
      track,
      settleSaves,
      settleSavesAt,
      trackAfterSaves,
      hasSaves,
      dropSaves,
      moveSaves,
    }),
    [track, settleSaves, settleSavesAt, trackAfterSaves, hasSaves, dropSaves, moveSaves],
  );
}
