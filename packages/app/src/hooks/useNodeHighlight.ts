import { useEffect, type RefObject } from "react";
import type { HighlightAttribute } from "../state/app-reducer.js";
import { findNodeCards } from "../utils/node-card.js";

/**
 * Mark the elements of the injected `svg` that stand for the highlighted node.
 *
 * One attribute, chosen by the pane's view (#2818). No fallback to another
 * attribute: the id spaces differ, and a miss must stay a miss. The same holds
 * for `nodePath`: a card of the id at another path is another node (#4237, #2935).
 */
export function useNodeHighlight(
  ref: RefObject<HTMLElement | null>,
  svg: string,
  nodeId: string | null | undefined,
  attribute: HighlightAttribute,
  nodePath: string | null,
): void {
  useEffect(() => {
    if (!ref.current) return;
    for (const el of ref.current.querySelectorAll(".karasu-highlighted")) {
      el.classList.remove("karasu-highlighted");
    }
    if (!nodeId) return;
    for (const el of findNodeCards(ref.current, nodeId, attribute, nodePath)) {
      el.classList.add("karasu-highlighted");
    }
    // `svg` is a trigger, not a value this body reads: re-rendering the
    // diagram replaces the DOM nodes, so the highlight has to be re-applied
    // to the new ones. Dropping it would leave the class on a detached node.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [ref, nodeId, attribute, nodePath, svg]);
}
