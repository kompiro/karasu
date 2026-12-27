import { useMemo, useState } from "react";
import type { DomainEdgeDetail, NodeMetadata } from "@karasu-tools/core";
import type { SingleEdgeDetail } from "./EdgeDetailPanel.js";
import { readFocusSource, relationsCount } from "./focus-canvas/build.js";
import { cardAt } from "./focus-canvas/use-focus-trail.js";

/** What the detail panel of the preview shows, and where. */
export type DetailPanelState =
  | {
      kind: "node";
      nodeId: string;
      nodePath: string | null;
      /** The diagram the two above were read from. */
      svg: string;
      /** The paths of the cards on that diagram. */
      drawnPaths: ReadonlySet<string>;
      anchorX: number;
      anchorY: number;
    }
  | { kind: "edge"; domainEdges: DomainEdgeDetail[]; anchorX: number; anchorY: number }
  | { kind: "single-edge"; edge: SingleEdgeDetail; anchorX: number; anchorY: number };

type NodePanelState = Extract<DetailPanelState, { kind: "node" }>;

export const drawnPathsOf = (svg: string): ReadonlySet<string> =>
  new Set(readFocusSource(svg).keyOfPath.keys());

/**
 * `panel` on the diagram `svg`; null when its node is gone. The bare id does not keep it
 * open: it may be the id of another node (#4383). A node the model still has at its path
 * keeps its panel while no card is drawn for it, as a service expanded in place.
 */
function followed(
  panel: NodePanelState,
  svg: string,
  metadataByPath: ReadonlyMap<string, NodeMetadata>,
): NodePanelState | null {
  const now = { ...panel, svg, drawnPaths: drawnPathsOf(svg) };
  if (panel.nodePath !== null && metadataByPath.has(panel.nodePath)) return now;
  const card = cardAt(readFocusSource(svg), panel.nodePath, panel.nodeId, panel.drawnPaths);
  return card === null ? null : { ...now, nodePath: card.path };
}

/** The detail panel over the diagram `svg`, which follows its node when that is redrawn. */
export function useDetailPanel(svg: string, metadataByPath: ReadonlyMap<string, NodeMetadata>) {
  const [detailPanel, setDetailPanel] = useState<DetailPanelState | null>(null);
  const nodePanel = detailPanel?.kind === "node" ? detailPanel : null;
  // During render, from the value that changed, so no frame shows the old node.
  if (nodePanel !== null && nodePanel.svg !== svg) {
    setDetailPanel(followed(nodePanel, svg, metadataByPath));
  }
  /** The card of the panel's node and the number of its edges; null when none is drawn. */
  const panelCard = useMemo(() => {
    if (nodePanel === null) return null;
    const source = readFocusSource(nodePanel.svg);
    const { nodeId, nodePath } = nodePanel;
    const key = nodePath === null ? nodeId : source.keyOfPath.get(nodePath);
    return key === undefined ? null : { key, relations: relationsCount(source, key) };
  }, [nodePanel]);
  return { detailPanel, setDetailPanel, nodePanel, panelCard };
}
