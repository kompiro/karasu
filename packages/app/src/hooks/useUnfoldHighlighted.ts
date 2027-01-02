import { useEffect, useRef, type Dispatch } from "react";
import type { AppAction } from "../state/app-reducer.js";
import type { Folds } from "./useFolds.js";

interface UnfoldHighlightedArgs {
  nodeId: string | null;
  nodePath: string | null;
  /** The system view's folds; nothing else can hold the node. */
  folds: Folds;
  isSystemView: boolean;
  dispatch: Dispatch<AppAction>;
}

/**
 * Opens the folded group of a `database` canvas that holds the highlighted table (#4540):
 * the Outline, a shared link, a ghost card and the editor's cursor all name a node by
 * highlighting it, and the canvas can open with every table folded away.
 *
 * Once for each highlight. When the reader folds the group again the highlight has nothing
 * left to show, so it ends, and naming the same table once more opens the group again.
 */
export function useUnfoldHighlighted({
  nodeId,
  nodePath,
  folds,
  isSystemView,
  dispatch,
}: UnfoldHighlightedArgs): void {
  const answered = useRef<string | null>(null);
  useEffect(() => {
    if (nodeId === null || !isSystemView) {
      answered.current = null;
      return;
    }
    const highlight = JSON.stringify([nodeId, nodePath]);
    // Another highlight between two of one table, also one that is no table here.
    if (answered.current !== highlight) answered.current = null;
    // Not on a picture that is about to change, nor on the last one before an error.
    const state = folds.areDrawn ? folds.tableState(nodeId, nodePath) : undefined;
    if (state === undefined) return;
    if (answered.current === null) {
      answered.current = highlight;
      if (state === "folded") folds.unfold(nodeId);
    } else if (state === "folded") {
      dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId: null });
    }
  }, [nodeId, nodePath, folds, isSystemView, dispatch]);
}
