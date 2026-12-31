import { parseNodePathRefId, type CategoryId } from "@karasu-tools/core";
import { useEffect, type RefObject } from "react";
import { takeUnfold, useRevealRequest } from "../state/preview-reveal.js";
import { findNodeCards } from "../utils/node-card.js";
import { levelOfNode } from "./useCrossNavigation.js";
import type { ToggleItem } from "./useCollapsibleSet.js";

interface UnfoldForRevealArgs {
  svgRef: RefObject<HTMLElement | null>;
  svg: string;
  /** The level `svg` draws; `null` while that is not known. */
  svgViewPath: readonly string[] | null;
  onCategoryToggle?: ToggleItem<CategoryId>;
  onGroupToggle?: ToggleItem<string>;
}

/** The root and a system's own level draw the same top-level cards. */
function drawsLevel(drawn: readonly string[], level: readonly string[]): boolean {
  if (drawn.length === 0) return level.length <= 1;
  return drawn.length === level.length && drawn.every((id, i) => id === level[i]);
}

/**
 * Opens the folded groups and categories of a level when a document asks for a card of
 * that level and none is drawn: the card is in one of them (#4479). Once for each
 * request, so the reader can fold them again. The folds on screen may be open already,
 * by a request before this that is not drawn yet. For the same reason a card that is
 * drawn can be about to go: what is drawn open is asked to stay so.
 */
export function useUnfoldForReveal({
  svgRef,
  svg,
  svgViewPath,
  onCategoryToggle,
  onGroupToggle,
}: UnfoldForRevealArgs): void {
  const reveal = useRevealRequest();
  useEffect(() => {
    const root = svgRef.current;
    if (!root || !svgViewPath || !reveal?.nodePath) return;
    if (!drawsLevel(svgViewPath, levelOfNode(parseNodePathRefId(reveal.nodePath)))) return;
    if (!takeUnfold(reveal)) return;
    const isDrawn = findNodeCards(root, reveal.nodeId, "data-node-id", reveal.nodePath).length > 0;
    const groups = isDrawn
      ? "[data-collapse-group]:not([data-collapsed])"
      : "[data-collapse-group][data-collapsed]";
    const categories = isDrawn ? ".krs-cat-collapse" : ".krs-category-stub";
    const idsOf = (selector: string, attribute: string) =>
      new Set([...root.querySelectorAll(selector)].map((el) => el.getAttribute(attribute) ?? ""));
    for (const id of idsOf(groups, "data-collapse-group")) {
      onGroupToggle?.(id, false);
    }
    for (const id of idsOf(categories, "data-collapse-category")) {
      onCategoryToggle?.(id as CategoryId, false);
    }
    // `svg` is a trigger: the level can be drawn after the request.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [reveal, svg, svgRef, svgViewPath, onCategoryToggle, onGroupToggle]);
}
