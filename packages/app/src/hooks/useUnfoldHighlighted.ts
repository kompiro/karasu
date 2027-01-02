import { useEffect, useRef, type Dispatch } from "react";
import type { AppAction } from "../state/app-reducer.js";
import type { Folds } from "./fold-types.js";

interface UnfoldHighlightedArgs {
  nodeId: string | null;
  nodePath: string | null;
  /** The folds of one drawing of the system view. */
  folds: Folds;
  /** Whether that drawing is the one shown. */
  isShown: boolean;
  dispatch: Dispatch<AppAction>;
}

/**
 * Opens the folded group that holds the card of the highlighted node: a table on a
 * `database` canvas (#4540), or a foreign entity in the entity view (#4541). The Outline, a
 * shared link, a ghost card and the editor's cursor all name a node by highlighting it, and
 * the canvas can open with every one folded away.
 *
 * When the reader folds the group again the highlight has nothing left to show, so it ends,
 * and naming the same node once more opens the group again. A group that folds for another
 * reason, such as another axis or the end of a compare, is opened for it.
 */
export function useUnfoldHighlighted({
  nodeId,
  nodePath,
  folds,
  isShown,
  dispatch,
}: UnfoldHighlightedArgs): void {
  const answered = useRef<string | null>(null);
  useEffect(() => {
    if (nodeId === null || !isShown) {
      answered.current = null;
      return;
    }
    const highlight = JSON.stringify([nodeId, nodePath, folds.axis]);
    // Another highlight between two of one card, also one that is none here, or
    // other groups for the same one.
    if (answered.current !== highlight) answered.current = null;
    // Not on a picture that is about to change, nor on the last one before an error.
    const state = folds.areDrawn ? folds.cardState(nodeId, nodePath) : undefined;
    if (state === undefined) return;
    const isAnswered = answered.current !== null;
    answered.current = highlight;
    if (state === "drawn") return;
    if (isAnswered && state === "folded-by-reader") {
      dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId: null });
    } else {
      folds.unfold(nodeId, nodePath);
    }
  }, [nodeId, nodePath, folds, isShown, dispatch]);
}
