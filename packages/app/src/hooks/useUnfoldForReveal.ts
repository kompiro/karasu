import { parseNodePathRefId } from "@karasu-tools/core";
import { useEffect, type RefObject } from "react";
import { takeUnfold, useRevealRequest } from "../state/preview-reveal.js";
import { findNodeCards } from "../utils/node-card.js";
import { levelOfNode } from "./useCrossNavigation.js";
import type { Folds } from "./fold-types.js";

interface UnfoldForRevealArgs {
  svgRef: RefObject<HTMLElement | null>;
  svg: string;
  /** The level `svg` draws; `null` while that is not known. */
  svgViewPath: readonly string[] | null;
  /** Absent in a view that folds nothing. */
  folds?: Folds;
}

/** The root and a system's own level draw the same top-level cards. */
function drawsLevel(drawn: readonly string[], level: readonly string[]): boolean {
  if (drawn.length === 0) return level.length <= 1;
  return drawn.length === level.length && drawn.every((id, i) => id === level[i]);
}

/**
 * Opens the folded groups and categories when a document asks for a card and its level is
 * drawn without it: the card is in one of them (#4479). All of them, because a folded
 * category hides the control of a folded group that is in it; on a `database` canvas the
 * group is known, and only that one opens (#4540). Decided once for each
 * request, so the reader can fold them again, and on a drawing that has every fold made
 * so far: one before that can still show a card that is about to go.
 */
export function useUnfoldForReveal({ svgRef, svg, svgViewPath, folds }: UnfoldForRevealArgs): void {
  const reveal = useRevealRequest();
  useEffect(() => {
    const root = svgRef.current;
    if (!root || !svg || !svgViewPath || !folds?.areDrawn || !reveal?.nodePath) return;
    if (!drawsLevel(svgViewPath, levelOfNode(parseNodePathRefId(reveal.nodePath)))) return;
    if (!takeUnfold(reveal)) return;
    if (findNodeCards(root, reveal.nodeId, "data-node-id", reveal.nodePath).length > 0) return;
    folds.unfold(reveal.nodeId, reveal.nodePath);
  }, [reveal, svg, svgRef, svgViewPath, folds]);
}
