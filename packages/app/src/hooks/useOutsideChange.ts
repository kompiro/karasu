import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { EditorStore, SaveResult } from "../fs/editor-store.js";
import { isAtOrBelow, pathAfterMove } from "../utils/path-scope.js";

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
  /** How often its file was moved. A read begun before the last time is out of date. */
  moves: number;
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
  /**
   * Another tab renamed `from` to `to`: the questions below it are about the file
   * at its new path from now on, with the difference to what that has (#4478).
   */
  follow: (from: string, to: string) => void;
}

function amend(ask: Ask, next: Partial<OutsideChange>): void {
  ask.change = { ...ask.change, ...next };
}

/** Moves the questions below `from`, in order: the first is the one the visitor looks at. */
function moveAsks(asksRef: RefObject<Map<string, Ask>>, from: string, to: string): Ask[] {
  const asks = [...asksRef.current.values()];
  const moved = asks.filter(({ change }) => isAtOrBelow(change.path, from));
  for (const ask of moved) {
    ask.moves++;
    amend(ask, { path: pathAfterMove(ask.change.path, from, to) });
    // Another file had that name, and nobody told of its end. Nothing can be kept there.
    const displaced = asksRef.current.get(ask.change.path);
    if (displaced && !moved.includes(displaced)) displaced.resolve("replaced");
  }
  const displacing = new Set(moved.map((ask) => ask.change.path));
  asksRef.current = new Map(
    asks
      .filter((ask) => moved.includes(ask) || !displacing.has(ask.change.path))
      .map((ask) => [ask.change.path, ask]),
  );
  return moved;
}

interface UseFollowMoveArgs {
  store: (FileSystemProvider & EditorStore) | null;
  asksRef: RefObject<Map<string, Ask>>;
  busyRef: RefObject<boolean>;
  showFirst: () => void;
  close: (path: string, outcome: SaveOutcome) => void;
  stay: (asked: Ask, next: Partial<OutsideChange>) => void;
}

/** `follow` of the questions. */
function useFollowMove({
  store,
  asksRef,
  busyRef,
  showFirst,
  close,
  stay,
}: UseFollowMoveArgs): UseOutsideChangeResult["follow"] {
  /** Shows the difference to what the file of a question has by now. */
  const compareAgain = useCallback(
    async (files: FileSystemProvider & EditorStore, asked: Ask) => {
      const { path } = asked.change;
      const { moves } = asked;
      // When it cannot be read, the answer reads it again, and says so.
      const disk = await files.readFile(path).catch(() => undefined);
      if (disk === undefined || busyRef.current || asked.moves !== moves) return;
      if (asksRef.current.get(path) !== asked) return;
      if (disk === asked.change.mine) {
        files.setInStep(path, disk);
        close(path, "saved");
      } else if (disk !== asked.change.outside) {
        stay(asked, { outside: disk, notice: "changed" });
      }
    },
    [asksRef, busyRef, close, stay],
  );

  return useCallback(
    (from: string, to: string) => {
      if (!store) return;
      const moved = moveAsks(asksRef, from, to);
      if (moved.length === 0) return;
      showFirst();
      for (const asked of moved) void compareAgain(store, asked);
    },
    [store, asksRef, showFirst, compareAgain],
  );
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
  store: (FileSystemProvider & EditorStore) | null,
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
      amend(asked, { mine });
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
        moves: 0,
      });
      if (asksRef.current.size === 1)
        guardedUntilRef.current = Date.now() + NEW_DIFFERENCE_GUARD_MS;
      showFirst();
      return answered;
    },
    [showFirst, join],
  );

  /** The question stays open, with `next` in it. */
  const stay = useCallback(
    (asked: Ask, next: Partial<OutsideChange>) => {
      amend(asked, next);
      guardedUntilRef.current = Date.now() + NEW_DIFFERENCE_GUARD_MS;
      showFirst();
    },
    [showFirst],
  );

  const answer = useCallback(
    async (keep: "mine" | "outside") => {
      const [asked] = asksRef.current.values();
      if (!store || !asked || busyRef.current || Date.now() < guardedUntilRef.current) return;
      const { mine, outside } = asked.change;
      // Another tab may rename the file while the answer is carried out.
      const pathNow = () => asked.change.path;
      busyRef.current = true;
      try {
        let result: SaveResult | "unchanged" =
          keep === "mine"
            ? await store.save(pathNow(), mine, outside)
            : await store.takeOutside(pathNow(), outside, mine);
        // An edit that joined meanwhile, such as the end of a composition.
        for (let saved = mine; result === "saved" && saved !== asked.change.mine;) {
          saved = asked.change.mine;
          result = await store.save(pathNow(), saved);
        }
        const path = pathNow();
        if (asksRef.current.get(path) !== asked) return;
        if (result === "unchanged" && asked.change.mine !== mine) {
          stay(asked, {});
        } else if (result === "unchanged") {
          store.setInStep(path, outside);
          showContent(path, outside);
          close(path, "replaced");
        } else if (result === "saved") {
          // The file may have been opened again since, with the outside content.
          showContent(path, asked.change.mine);
          close(path, "saved");
        } else {
          stay(asked, { outside: result.conflict, notice: "changed" });
        }
      } catch {
        if (asksRef.current.get(pathNow()) === asked) stay(asked, { notice: "failed" });
      } finally {
        busyRef.current = false;
      }
    },
    [store, showContent, close, stay],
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

  const follow = useFollowMove({ store, asksRef, busyRef, showFirst, close, stay });

  const asking = change !== null;
  useEffect(() => {
    if (!asking) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [asking]);

  return { question: { change, answer }, ask, join, isAsking, settle, drop, follow };
}
