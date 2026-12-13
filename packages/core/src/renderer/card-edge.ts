import type { KrsEdge } from "../types/ast.js";
import { edgeKey } from "../view/edge-key.js";
import { edgeTargetKey } from "../resolver/edge-endpoint.js";
import type { ViewSlice } from "../view/view-slice.js";

/**
 * An edge as a canvas draws it. A path to a node deeper inside another block of
 * the same system (`Api -> Shop.Web.Catalog`) ends on the card that holds the
 * node, so `to` is that card and every pass places, routes and folds the edge
 * like any other. `writtenTo` keeps the target the model spells. It tells the
 * edge from the others between the two cards, so style and compare-mode state
 * are read by it ({@link writtenEdgeKey}). Unset where `to` is what the model names.
 */
export interface CardEdge extends KrsEdge {
  writtenTo?: string;
}

/** The {@link edgeKey} of the edge the model wrote. */
export function writtenEdgeKey(edge: Pick<CardEdge, "from" | "to" | "writtenTo">): string {
  return edgeKey({ from: edge.from, to: edge.writtenTo ?? edge.to });
}

/** A copy of `edge` between two stubs or cards, standing for more than itself. */
export function foldedEdge(edge: CardEdge, from: string, to: string): CardEdge {
  // Nothing that describes one of the edges it stands for survives: the label
  // goes, and so do the property block's `description` / `link`, which would
  // otherwise put the first constituent's prose on a bundle it does not
  // describe. The aggregated "N domain edges" drops them for the same reason
  // (`derived-edges.ts`). The sync/async kind is a property of the bundle, so
  // it stays.
  const stub: CardEdge = { ...edge, from, to, label: undefined };
  delete stub.description;
  delete stub.links;
  delete stub.writtenTo;
  return stub;
}

/**
 * The edges of a single-system canvas. The multi-system root draws the deeper
 * paths after its frames are placed instead (`layoutCrossSystemEdges`).
 */
export function canvasEdgesOf(
  slice: Pick<ViewSlice, "childEdges" | "crossSystemEdges" | "crossSystemTargets">,
): CardEdge[] {
  const deeper = slice.crossSystemEdges.flatMap((edge): CardEdge[] => {
    const card = slice.crossSystemTargets.get(edgeTargetKey(edge))?.[1];
    // An edge into the source's own content is drawn in its drill-down.
    if (card === undefined || card === edge.from) return [];
    return [{ ...edge, to: card, writtenTo: edge.to }];
  });
  return deeper.length > 0 ? [...slice.childEdges, ...deeper] : slice.childEdges;
}
