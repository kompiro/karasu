import { useEffect, useRef, type Dispatch } from "react";
import { modelPathAmong, UNASSIGNED_SYSTEM_ID, type SystemNode } from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";

interface UseSharedIdPathsArgs {
  /** The model on screen. */
  systems: readonly SystemNode[];
  /** What `systems` was compiled from: another file is another model. */
  compiledFrom: string;
  dispatch: Dispatch<AppAction>;
}

/** The ids of the top-level nodes, by whether a system has the id too. */
function topLevelIds(systems: readonly SystemNode[]) {
  const ids =
    systems.find((s) => s.id === UNASSIGNED_SYSTEM_ID)?.children.map((child) => child.id) ?? [];
  const isShared = (id: string) => modelPathAmong(systems, [UNASSIGNED_SYSTEM_ID, id]).length > 1;
  return { shared: ids.filter(isShared), alone: ids.filter((id) => !isShared(id)) };
}

/**
 * Keeps the open page and the highlight on a top-level node when a system of its
 * id comes into the model, by an edit or by a compare with a project that has one.
 * From then on the path they were opened by names the system (#4357).
 */
export function useSharedIdPaths({ systems, compiledFrom, dispatch }: UseSharedIdPathsArgs): void {
  const last = useRef({ systems, compiledFrom });
  useEffect(() => {
    const before = last.current;
    last.current = { systems, compiledFrom };
    if (before.systems === systems || before.compiledFrom !== compiledFrom) return;
    const { alone } = topLevelIds(before.systems);
    const ids = topLevelIds(systems).shared.filter((id) => alone.includes(id));
    if (ids.length > 0) dispatch({ type: "TOP_LEVEL_IDS_SHARED", ids });
  }, [systems, compiledFrom, dispatch]);
}
