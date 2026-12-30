import { parseNodePathRefId, type CategoryId } from "@karasu-tools/core";
import { useEffect, useRef, type RefObject } from "react";
import { useRevealRequest, type RevealRequest } from "../state/preview-reveal.js";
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
 * request, so the reader can fold them again.
 */
export function useUnfoldForReveal({
  svgRef,
  svg,
  svgViewPath,
  onCategoryToggle,
  onGroupToggle,
}: UnfoldForRevealArgs): void {
  const reveal = useRevealRequest();
  const answered = useRef<RevealRequest | null>(null);
  useEffect(() => {
    const root = svgRef.current;
    if (!root || !svgViewPath || !reveal?.nodePath || answered.current === reveal) return;
    if (!drawsLevel(svgViewPath, levelOfNode(parseNodePathRefId(reveal.nodePath)))) return;
    answered.current = reveal;
    if (findNodeCards(root, reveal.nodeId, "data-node-id", reveal.nodePath).length > 0) return;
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
