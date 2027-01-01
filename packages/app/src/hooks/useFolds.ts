import { useCallback } from "react";
import type { CategoryId } from "@karasu-tools/core";
import { useCollapsibleSet } from "./useCollapsibleSet.js";

/** The groups and categories folded in the system view, as one value (#4479). */
export interface Folds {
  /** False while a change of the folds, or of what the view groups by, is not drawn yet. */
  readonly areDrawn: boolean;
  /**
   * Opens what can hold a node that is not drawn: the groups of a table on a `database`
   * canvas (#4540), else every fold, drawn or not.
   */
  readonly unfold: (nodeId: string) => void;
  /**
   * Whether a table is drawn on the `database` canvas on screen or is in a folded group;
   * `undefined` for a node that no group of that canvas holds, and on any other canvas.
   */
  readonly tableState: (nodeId: string, nodePath: string | null) => "drawn" | "folded" | undefined;
}

/**
 * What is folded in the system view: external/infra categories (#1821) and, in Group-by
 * mode, groups (#1858 slice B), which fold to a `<Team> (N)` stub. View state that the
 * system view recompiles with (`collapsedCategories`, `collapsedGroups`), because a fold is
 * a layout transform; the `.krs` is untouched. `key` changes with any of it.
 */
export function useFolds(groupBy: string) {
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
