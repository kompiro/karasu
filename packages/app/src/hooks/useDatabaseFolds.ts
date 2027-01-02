import { useCallback } from "react";
import type { DatabaseOpening, DatabaseReader } from "@karasu-tools/core";
import type { GroupByMode } from "../state/group-by-mode.js";
import { useCanvasFolds, type FoldedCanvas, type ReaderFolds } from "./useCanvasFolds.js";

interface Reader extends DatabaseReader {
  /** The folds of the axes the reader left, for when one is taken again. */
  left?: ReadonlyMap<GroupByMode, ReaderFolds>;
}

const UNTOUCHED: Reader = {};

/**
 * How each `database` canvas is grouped and folded (#4540). Unlike the other levels, which
 * share one choice (`useFolds`), each one keeps its own.
 */
export function useDatabaseFolds(canvas: FoldedCanvas) {
  const { reader, change, key, ...folds } = useCanvasFolds<DatabaseOpening, Reader>(
    canvas,
    UNTOUCHED,
  );
  return {
    ...folds,
    /** The axis the reader took here; `undefined` leaves it to how the canvas opened. */
    groupBy: reader.groupBy,
    key: `${reader.groupBy}:${key}`,
    setGroupBy: useCallback(
      (groupBy: GroupByMode, drawn: GroupByMode) =>
        change(({ foldsAll, groups, left }) => {
          const byAxis = new Map(left).set(drawn, { foldsAll, groups });
          return { ...byAxis.get(groupBy), groupBy, left: byAxis };
        }),
      [change],
    ),
  };
}
