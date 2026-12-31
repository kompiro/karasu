import { useCallback } from "react";
import type { CategoryId } from "@karasu-tools/core";
import type { GroupByMode } from "../state/preview-context.js";
import { useCollapsibleSet } from "./useCollapsibleSet.js";

/** The groups and categories folded in the system view, as one value (#4479). */
export interface Folds {
  /** False while a change of the folds, or of what the view groups by, is not drawn yet. */
  readonly areDrawn: boolean;
  /** Unfolds every one of them, drawn or not. */
  readonly clear: () => void;
}

/**
 * What is folded in the system view: external/infra categories (#1821) and, in Group-by
 * mode, groups (#1858 slice B), which fold to a `<Team> (N)` stub. View state that the
 * system view recompiles with (`collapsedCategories`, `collapsedGroups`), because a fold is
 * a layout transform; the `.krs` is untouched. `key` changes with any of it.
 */
export function useFolds(groupBy: GroupByMode) {
  const categories = useCollapsibleSet<CategoryId>();
  const groups = useCollapsibleSet<string>();
  const key = `${groupBy}|${groups.key}|${categories.key}`;
  const { replace: replaceGroups } = groups;
  const { replace: replaceCategories } = categories;
  const clear = useCallback(() => {
    replaceGroups();
    replaceCategories();
  }, [replaceGroups, replaceCategories]);
  return { categories, groups, key, clear };
}
