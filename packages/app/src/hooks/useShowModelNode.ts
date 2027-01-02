import { useCallback, type RefObject } from "react";
import { useAppContext } from "../state/app-context.js";
import { endDeepLinkRestore } from "../state/deep-link-restore.js";
import { usePreview } from "../state/preview-context.js";
import { requestReveal } from "../state/preview-reveal.js";
import type { ModelNode } from "../utils/document-html.js";
import { findNodeCards, isEntityCard } from "../utils/node-card.js";

/**
 * Highlights a node for a reader who is reading about it: on the diagram on screen
 * when its card is there, so that the diagram does not change under them, and
 * otherwise on the level that has the card.
 */
export function useShowModelNode(
  diagramRef: RefObject<HTMLElement | null>,
): (node: ModelNode) => void {
  const { dispatch } = useAppContext();
  const {
    activeView,
    onActiveViewChange,
    systemView,
    isAllLayersOpen,
    onAllLayersToggle,
    isEntityViewOpen,
    onEntityViewToggle,
    entityFolds,
  } = usePreview();
  const { onGhostClick } = systemView;
  return useCallback(
    ({ path, ref, kind }) => {
      const nodeId = path.at(-1);
      const diagram = diagramRef.current;
      if (nodeId === undefined || !diagram) return;
      // In a folded domain of the entity view: the highlight opens it (`useUnfoldHighlighted`).
      const isFoldedHere =
        kind === "entity" &&
        isEntityViewOpen &&
        entityFolds?.folds.cardState(nodeId, ref)?.startsWith("folded") === true;
      const onScreen =
        activeView === "system" &&
        (isFoldedHere ||
          findNodeCards(diagram, nodeId, "data-node-id", ref).some(
            (card) => isEntityCard(card) === (kind === "entity"),
          ));
      if (onScreen) {
        endDeepLinkRestore();
        dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId, nodePath: ref });
      } else {
        if (activeView !== "system") onActiveViewChange("system");
        if (isAllLayersOpen) onAllLayersToggle();
        // An entity has a card in the entity view alone, and no other node has one there.
        if (isEntityViewOpen !== (kind === "entity")) onEntityViewToggle();
        onGhostClick?.(ref);
      }
      requestReveal(nodeId, ref, { folds: kind !== "entity" });
    },
    [
      diagramRef,
      dispatch,
      activeView,
      onActiveViewChange,
      onGhostClick,
      isAllLayersOpen,
      onAllLayersToggle,
      isEntityViewOpen,
      onEntityViewToggle,
      entityFolds,
    ],
  );
}
