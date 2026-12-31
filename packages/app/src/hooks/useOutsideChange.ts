import { useCallback, useEffect, useRef, useState } from "react";
import type { EditorStore, SaveResult } from "../fs/editor-store.js";
import { isAtOrBelow } from "../utils/path-scope.js";

/** How an edit ended: it is on the disk, or its file went on without it. */
export type SaveOutcome = "saved" | "replaced";

/** A file that changed outside this tab while an edit of it here was not saved. */
export interface OutsideChange {
  path: string;
  /** The last content typed here. */
  mine: string;
  /** What the disk had when it was compared last. The answer is about this content only. */
  outside: string;
  /** Why the question is still there after an answer. */
  notice: "changed" | "failed" | null;
}

export interface OutsideChangeQuestion {
  change: OutsideChange | null;
  answer: (keep: "mine" | "outside") => Promise<void>;
}

interface Ask {
  change: OutsideChange;
  answered: Promise<SaveOutcome>;
  resolve: (outcome: SaveOutcome) => void;
}

interface UseOutsideChangeResult {
  question: OutsideChangeQuestion;
  /** Asks which content to keep. An edit made before the answer joins the question. */
  ask: (path: string, mine: string, outside: string) => Promise<SaveOutcome>;
  /**
   * An edit made while the question about `path` may be open: the answer is about
   * it from now on, also one that is being carried out.
   */
  join: (path: string, mine: string) => void;
  /** Whether a question is open, about `path` when it is given. */
  isAsking: (path?: string) => boolean;
  /** The disk and the last edit of `path` agree: nothing is left to ask. */
  settle: (path: string) => void;
  /** `path` is being deleted: nobody needs the answer for what is at or below it. */
  drop: (path: string) => void;
}

/** A press this soon after a difference came up was aimed at what was there before. */
const NEW_DIFFERENCE_GUARD_MS = 500;

/**
 * The question of #4075: another tab wrote the file, and there is an edit here
 * that the disk does not have. One question at a time is shown, about the file in
 * conflict, which need not be the open one any more.
 *
 * The outside content is replaced only by a press, so a click that is under way
 * cannot answer for content that has just come in.
 */
export function useOutsideChange(
  store: EditorStore | null,
  /** Puts `content` in the editor when `path` is the open file. */
  showContent: (path: string, content: string) => void,
): UseOutsideChangeResult {
  const asksRef = useRef(new Map<string, Ask>());
  const [change, setChange] = useState<OutsideChange | null>(null);
  const busyRef = useRef(false);
  const guardedUntilRef = useRef(0);

  const showFirst = useCallback(() => {
    const [first] = asksRef.current.values();
    setChange(first?.change ?? null);
  }, []);

  const close = useCallback(
    (path: string, outcome: SaveOutcome) => {
      const ask = asksRef.current.get(path);
      if (!ask) return;
      asksRef.current.delete(path);
      guardedUntilRef.current = Date.now() + NEW_DIFFERENCE_GUARD_MS;
      showFirst();
      ask.resolve(outcome);
    },
    [showFirst],
  );

  const join = useCallback(
    (path: string, mine: string) => {
      const asked = asksRef.current.get(path);
      if (!asked) return;
      asked.change = { ...asked.change, mine };
      showFirst();
    },
    [showFirst],
  );

  const ask = useCallback(
    (path: string, mine: string, outside: string) => {
      const asked = asksRef.current.get(path);
      if (asked) {
        join(path, mine);
        return asked.answered;
      }
      let resolve: Ask["resolve"] = () => {};
      const answered = new Promise<SaveOutcome>((done) => (resolve = done));
      asksRef.current.set(path, {
        change: { path, mine, outside, notice: null },
        answered,
        resolve,
      });
      if (asksRef.current.size === 1)
        guardedUntilRef.current = Date.now() + NEW_DIFFERENCE_GUARD_MS;
      showFirst();
      return answered;
    },
    [showFirst, join],
  );

  const answer = useCallback(
    async (keep: "mine" | "outside") => {
      const [asked] = asksRef.current.values();
      if (!store || !asked || busyRef.current || Date.now() < guardedUntilRef.current) return;
      const { path, mine, outside } = asked.change;
      const stay = (next: Partial<OutsideChange>) => {
        asked.change = { ...asked.change, ...next };
        guardedUntilRef.current = Date.now() + NEW_DIFFERENCE_GUARD_MS;
        showFirst();
      };
      busyRef.current = true;
      try {
        let result: SaveResult | "unchanged" =
          keep === "mine"
            ? await store.save(path, mine, outside)
            : await store.takeOutside(path, outside, mine);
        // An edit that joined meanwhile, such as the end of a composition.
        for (let saved = mine; result === "saved" && saved !== asked.change.mine;) {
          saved = asked.change.mine;
          result = await store.save(path, saved);
        }
        if (asksRef.current.get(path) !== asked) return;
        if (result === "unchanged" && asked.change.mine !== mine) {
          stay({});
        } else if (result === "unchanged") {
          store.setInStep(path, outside);
          showContent(path, outside);
          close(path, "replaced");
        } else if (result === "saved") {
          // The file may have been opened again since, with the outside content.
          showContent(path, asked.change.mine);
          close(path, "saved");
        } else {
          stay({ outside: result.conflict, notice: "changed" });
        }
      } catch {
        if (asksRef.current.get(path) === asked) stay({ notice: "failed" });
      } finally {
        busyRef.current = false;
      }
    },
    [store, showContent, close, showFirst],
  );

  const isAsking = useCallback(
    (path?: string) => (path === undefined ? asksRef.current.size > 0 : asksRef.current.has(path)),
    [],
  );
  const settle = useCallback((path: string) => close(path, "saved"), [close]);
  const drop = useCallback(
    (path: string) => {
      for (const asked of [...asksRef.current.keys()]) {
        if (isAtOrBelow(asked, path)) close(asked, "replaced");
      }
    },
    [close],
  );

  const asking = change !== null;
  useEffect(() => {
    if (!asking) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [asking]);

  return { question: { change, answer }, ask, join, isAsking, settle, drop };
}
