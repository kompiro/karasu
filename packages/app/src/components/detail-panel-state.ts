import { useMemo, useState } from "react";
import { parseNodePathRefId, type DomainEdgeDetail, type NodeMetadata } from "@karasu-tools/core";
import { modelPathRef } from "../utils/node-card.js";
import type { SingleEdgeDetail } from "./EdgeDetailPanel.js";
import { readFocusSource, relationsCount } from "./focus-canvas/build.js";
import { cardAt, pathNow, type DrawnNodes } from "./focus-canvas/use-focus-trail.js";

/** What the detail panel of the preview shows, and where. */
export type DetailPanelState =
  | {
      kind: "node";
      nodeId: string;
      nodePath: string | null;
      /** What the edges call the card that was clicked (`cardKeyOf`). */
      cardKey: string;
      /** The diagram the three above were read from. */
      svg: string;
      /**
       * The nodes with details there: not of a card drawn as removed, and also of a
       * service that is expanded in place, which has a frame and no card.
       */
      drawn: DrawnNodes;
      anchorX: number;
      anchorY: number;
    }
  | { kind: "edge"; domainEdges: DomainEdgeDetail[]; anchorX: number; anchorY: number }
  | { kind: "single-edge"; edge: SingleEdgeDetail; anchorX: number; anchorY: number };

type NodePanelState = Extract<DetailPanelState, { kind: "node" }>;

/**
 * `panel` on the diagram `svg`; null when its node is gone. The bare id does not keep it
 * open: it may be the id of another node (#4383).
 */
function followed(panel: NodePanelState, svg: string, drawn: DrawnNodes): NodePanelState | null {
  if (panel.nodePath === null) return { ...panel, svg, drawn };
  const nodePath = pathNow(panel.nodePath, drawn, panel.drawn);
  if (nodePath === null) return null;
  const now = readFocusSource(svg);
  const card = cardAt(now, nodePath, {
    source: readFocusSource(panel.svg),
    path: panel.nodePath,
    key: panel.cardKey,
  });
  return { ...panel, svg, drawn, nodePath, cardKey: card ?? panel.cardKey };
}

/** The detail panel over the diagram `svg`, which follows its node when that is redrawn. */
export function useDetailPanel(
  svg: string,
  metadataByPath: ReadonlyMap<string, NodeMetadata>,
  systems: ReadonlySet<string>,
) {
  const [detailPanel, setDetailPanel] = useState<DetailPanelState | null>(null);
  const nodePanel = detailPanel?.kind === "node" ? detailPanel : null;
  const drawn = useMemo(
    () => ({
      // A top-level node is also there under the pseudo-system that holds it on the root.
      paths: new Set([...metadataByPath.keys()].map((p) => modelPathRef(parseNodePathRefId(p)))),
      systems,
    }),
    [metadataByPath, systems],
  );
  // During render, from the value that changed, so no frame shows the old node.
  if (nodePanel !== null && nodePanel.svg !== svg) {
    setDetailPanel(followed(nodePanel, svg, drawn));
  }
  /** The card of the panel's node and the number of its edges; null when none is drawn. */
  const panelCard = useMemo(() => {
    if (nodePanel === null) return null;
    const source = readFocusSource(nodePanel.svg);
    const { cardKey, nodePath } = nodePanel;
    if (nodePath !== null && !source.keysOfPath.get(nodePath)?.includes(cardKey)) return null;
    // A removed card may be at the path of an expanded service that took its place. The
    // card found by the key may also be one of another system, removed or not.
    const card = source.cards.get(cardKey);
    if (card?.removed && card.path === nodePath) return null;
    return { key: cardKey, relations: relationsCount(source, cardKey) };
  }, [nodePanel]);
  return { detailPanel, setDetailPanel, nodePanel, panelCard, drawn };
}
