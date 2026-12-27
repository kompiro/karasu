import { useMemo, useState } from "react";
import type { DomainEdgeDetail, NodeMetadata } from "@karasu-tools/core";
import type { SingleEdgeDetail } from "./EdgeDetailPanel.js";
import { readFocusSource, relationsCount } from "./focus-canvas/build.js";
import { cardAt, pathNow } from "./focus-canvas/use-focus-trail.js";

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
       * The paths of the nodes with details there: not of a card drawn as removed, and also
       * of a service that is expanded in place, which has a frame and no card.
       */
      paths: ReadonlySet<string>;
      anchorX: number;
      anchorY: number;
    }
  | { kind: "edge"; domainEdges: DomainEdgeDetail[]; anchorX: number; anchorY: number }
  | { kind: "single-edge"; edge: SingleEdgeDetail; anchorX: number; anchorY: number };

type NodePanelState = Extract<DetailPanelState, { kind: "node" }>;

type MetadataByPath = ReadonlyMap<string, NodeMetadata>;

/**
 * `panel` on the diagram `svg`; null when its node is gone. The bare id does not keep it
 * open: it may be the id of another node (#4383).
 */
function followed(
  panel: NodePanelState,
  svg: string,
  metadataByPath: MetadataByPath,
): NodePanelState | null {
  const paths = new Set(metadataByPath.keys());
  if (panel.nodePath === null) return { ...panel, svg, paths };
  const nodePath = pathNow(panel.nodePath, paths, panel.paths);
  return nodePath === null ? null : { ...panel, svg, paths, nodePath };
}

/** The detail panel over the diagram `svg`, which follows its node when that is redrawn. */
export function useDetailPanel(svg: string, metadataByPath: MetadataByPath) {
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
    const { cardKey, nodePath } = nodePanel;
    const key = nodePath === null ? cardKey : cardAt(source, nodePath, cardKey);
    if (key === null) return null;
    // A removed card may be at the path of an expanded service that took its place. The
    // card found by the key may also be one of another system, removed or not.
    const card = source.cards.get(key);
    if (card?.removed && card.path === nodePath) return null;
    return { key, relations: relationsCount(source, key) };
  }, [nodePanel]);
  return { detailPanel, setDetailPanel, nodePanel, panelCard };
}
