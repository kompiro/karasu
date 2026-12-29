import { useEffect, useRef, type Dispatch } from "react";
import { modelPathAmong, UNASSIGNED_SYSTEM_ID, type SystemNode } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";

interface UseSharedIdPathsArgs {
  /** The model on screen. */
  systems: readonly SystemNode[];
  /**
   * The opening of the file that `systems` was compiled for: another file is another
   * model. Both sides of a compare, swapped or not, are of one opening.
   */
  compiledOpening: number;
  viewPath: readonly string[];
  dispatch: Dispatch<AppAction>;
}

/** The ids of the top-level nodes, each with whether a system has the id too. */
function sharedByTopLevelId(systems: readonly SystemNode[]): Map<string, boolean> {
  const nodes = systems.find((s) => s.id === UNASSIGNED_SYSTEM_ID)?.children ?? [];
  const isShared = (id: string) => modelPathAmong(systems, [UNASSIGNED_SYSTEM_ID, id]).length > 1;
  return new Map(nodes.map(({ id }) => [id, isShared(id)]));
}

/**
 * Keeps the open page and the highlight on a top-level node when a system of its
 * id comes into the model or leaves it, by an edit or by a compare with a project that
 * has one: the node's path changes with that, and the old one may name the system (#4357).
 *
 * An id that no top-level node has is remembered until another page opens. While
 * `system Web {` is typed above `service Web`, the service is inside the system.
 */
export function useSharedIdPaths({
  systems,
  compiledOpening,
  viewPath,
  dispatch,
}: UseSharedIdPathsArgs): void {
  const last = useRef({
    compiledOpening,
    viewPath,
    shared: new Map<string, boolean>(),
  });
  useEffect(() => {
    const before = last.current;
    const now = sharedByTopLevelId(systems);
    const isSameVisit = before.compiledOpening === compiledOpening && before.viewPath === viewPath;
    const shared = isSameVisit ? new Map([...before.shared, ...now]) : now;
    last.current = { compiledOpening, viewPath, shared };
    if (!isSameVisit) return;
    const changed = [...now].filter(([id, isShared]) => before.shared.get(id) === !isShared);
    if (changed.length > 0) {
      dispatch({ type: "TOP_LEVEL_IDS_SHARED", sharedById: new Map(changed) });
    }
  }, [systems, compiledOpening, viewPath, dispatch]);
}
