import { useCallback, useMemo, useRef, useState } from "react";
import type {
  DatabaseFoldOptions,
  DatabaseOpening,
  DatabaseReader,
  DatabaseView,
} from "@karasu-tools/core";
import type { GroupByMode } from "../state/group-by-mode.js";

interface DatabaseFoldsArgs {
  /** Which opening of a file, and the level in it. The reader's choices are kept for each. */
  canvas: readonly unknown[];
  /** What it is compared with, by identity: with another one, all is decided again. */
  comparedWith: readonly unknown[];
}

/** What the reader folded and opened among the groups of one axis. */
type AxisFolds = Pick<DatabaseReader, "foldsAll" | "groups">;

interface Reader extends DatabaseReader {
  /** The folds of the axes the reader left, for when one is taken again. */
  left?: ReadonlyMap<GroupByMode, AxisFolds>;
}

const UNTOUCHED: Reader = {};

/**
 * How each `database` canvas is grouped and folded (#4540). Unlike the other levels, which
 * share one choice (`useFolds`), each one keeps its own, for as long as the file is open.
 *
 * Core decides how one opens; that is remembered from the first picture without errors,
 * so that an edit does not fold what the reader looks at. What the reader does is kept
 * apart from it, because a compare decides the first picture again.
 */
export function useDatabaseFolds({ canvas, comparedWith }: DatabaseFoldsArgs) {
  const canvasKey = JSON.stringify(canvas);
  const [readers, setReaders] = useState<ReadonlyMap<string, Reader>>(new Map());
  const reader = readers.get(canvasKey) ?? UNTOUCHED;
  // Not state: a picture that decides it is already drawn with it.
  const openings = useRef({ comparedWith, byCanvas: new Map<string, DatabaseOpening>() });

  const change = useCallback(
    (update: (prev: Reader) => Reader) => {
      setReaders((prev) => {
        const next = new Map(prev);
        next.set(canvasKey, update(prev.get(canvasKey) ?? UNTOUCHED));
        return next;
      });
    },
    [canvasKey, setReaders],
  );
  const setGroupBy = useCallback(
    (groupBy: GroupByMode, drawn: GroupByMode) =>
      change(({ foldsAll, groups, left }) => {
        const folds = new Map(left).set(drawn, { foldsAll, groups });
        return { ...folds.get(groupBy), groupBy, left: folds };
      }),
    [change],
  );
  const foldAll = useCallback(
    (foldsAll: boolean) => change(({ groupBy, left }) => ({ groupBy, left, foldsAll })),
    [change],
  );
  const setFolded = useCallback(
    (groups: readonly string[], isFolded: boolean) =>
      change((prev) => ({
        ...prev,
        groups: new Map([...(prev.groups ?? []), ...groups.map((id) => [id, isFolded] as const)]),
      })),
    [change],
  );

  return {
    /** The axis the reader took here; `undefined` leaves it to how the canvas opened. */
    groupBy: reader.groupBy,
    /** Changes with what the reader did on this canvas. */
    key: useMemo(
      () => JSON.stringify([reader.groupBy, reader.foldsAll, [...(reader.groups ?? [])]]),
      [reader],
    ),
    /** What to compile with. Read when compiling, not when rendering. */
    options: (): DatabaseFoldOptions => {
      // Not a key beside the canvas: the same path can name other content later, as it
      // does for each pasted model.
      if (comparedWith.some((part, i) => part !== openings.current.comparedWith[i])) {
        openings.current = { comparedWith, byCanvas: new Map() };
      }
      return { opening: openings.current.byCanvas.get(canvasKey), reader };
    },
    /** Takes note of how the canvas opened, from a picture without errors. */
    remember: (view: DatabaseView | undefined): void => {
      if (view) openings.current.byCanvas.set(canvasKey, view.opening);
    },
    /** Whether `group` is folded in `view` once what the reader did is drawn. */
    isFolded: useCallback(
      (view: Pick<DatabaseView, "foldedGroups">, group: string): boolean =>
        reader.groups?.get(group) ?? reader.foldsAll ?? view.foldedGroups.includes(group),
      [reader],
    ),
    /** Whether the reader folded `group`, and not how the canvas opened. */
    isFoldedByReader: useCallback(
      (group: string): boolean => reader.groups?.get(group) ?? reader.foldsAll ?? false,
      [reader],
    ),
    setGroupBy,
    foldAll,
    setFolded,
  };
}
