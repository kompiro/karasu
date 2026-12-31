import { parseNodePathRefId, type CategoryId } from "@karasu-tools/core";
import { useEffect, useRef, type RefObject } from "react";
import { takeUnfold, useRevealRequest } from "../state/preview-reveal.js";
import { findNodeCards } from "../utils/node-card.js";
import { levelOfNode } from "./useCrossNavigation.js";

interface UnfoldForRevealArgs {
  svgRef: RefObject<HTMLElement | null>;
  svg: string;
  /** The level `svg` draws; `null` while that is not known. */
  svgViewPath: readonly string[] | null;
  onCategoryToggle?: (category: CategoryId) => void;
  onGroupToggle?: (groupId: string) => void;
}

/** The root and a system's own level draw the same top-level cards. */
function drawsLevel(drawn: readonly string[], level: readonly string[]): boolean {
  if (drawn.length === 0) return level.length <= 1;
  return drawn.length === level.length && drawn.every((id, i) => id === level[i]);
}

/**
 * Opens the folded groups and categories of a level when a document asks for a card of
 * that level and none is drawn: the card is in one of them (#4479). Once for each
 * request, so the reader can fold them again, and once for each drawing: until the next
 * one, the folds on screen are the ones a request before this has opened.
 */
export function useUnfoldForReveal({
  svgRef,
  svg,
  svgViewPath,
  onCategoryToggle,
  onGroupToggle,
}: UnfoldForRevealArgs): void {
  const reveal = useRevealRequest();
  const drawing = useRef({ svg, unfolded: false });
  useEffect(() => {
    if (drawing.current.svg !== svg) drawing.current = { svg, unfolded: false };
    const root = svgRef.current;
    if (!root || !svgViewPath || !reveal?.nodePath) return;
    if (!drawsLevel(svgViewPath, levelOfNode(parseNodePathRefId(reveal.nodePath)))) return;
    if (!takeUnfold(reveal)) return;
    if (findNodeCards(root, reveal.nodeId, "data-node-id", reveal.nodePath).length > 0) return;
    if (drawing.current.unfolded) return;
    drawing.current.unfolded = true;
    const folded = (selector: string, attribute: string) =>
      new Set([...root.querySelectorAll(selector)].map((el) => el.getAttribute(attribute) ?? ""));
    for (const id of folded("[data-collapse-group][data-collapsed]", "data-collapse-group")) {
      onGroupToggle?.(id);
    }
    for (const id of folded(".krs-category-stub", "data-collapse-category")) {
      onCategoryToggle?.(id as CategoryId);
    }
    // `svg` is a trigger: the level can be drawn after the request.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [reveal, svg, svgRef, svgViewPath, onCategoryToggle, onGroupToggle]);
}
