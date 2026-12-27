import type { DomainEdgeDetail } from "@karasu-tools/core";
import type { SingleEdgeDetail } from "./EdgeDetailPanel.js";
import { readFocusSource, relationsCount } from "./focus-canvas/build.js";
import { cardAt } from "./focus-canvas/use-focus-trail.js";

/** What the detail panel of the preview shows, and where. */
export type DetailPanelState =
  | {
      kind: "node";
      nodeId: string;
      nodePath: string | null;
      /** The paths of the cards that were drawn when the panel was opened. */
      drawnPaths: ReadonlySet<string>;
      anchorX: number;
      anchorY: number;
    }
  | { kind: "edge"; domainEdges: DomainEdgeDetail[]; anchorX: number; anchorY: number }
  | { kind: "single-edge"; edge: SingleEdgeDetail; anchorX: number; anchorY: number };

/** The node a panel is about, on the diagram drawn now. */
export interface PanelNode {
  nodePath: string | null;
  /** The key of its card and the number of its edges; absent when no card is drawn for it. */
  card?: { key: string; relations: number };
}

/**
 * Finds the node of `panel` on the diagram `svg`; null when its card is gone. The panel
 * must not go on by the bare id, which may be the id of another node (#4383).
 */
export function panelNodeOn(
  svg: string,
  { nodeId, nodePath, drawnPaths }: Extract<DetailPanelState, { kind: "node" }>,
): PanelNode | null {
  const source = readFocusSource(svg);
  const card = cardAt(source, nodePath, nodeId, drawnPaths);
  if (card !== null) {
    const { path, key } = card;
    return { nodePath: path, card: { key, relations: relationsCount(source, key) } };
  }
  // A node that had no card when the panel was opened cannot have lost it.
  return nodePath !== null && drawnPaths.has(nodePath) ? null : { nodePath };
}
