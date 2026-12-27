import { useMemo, useState } from "react";
import type { DomainEdgeDetail, NodeMetadata } from "@karasu-tools/core";
import type { SingleEdgeDetail } from "./EdgeDetailPanel.js";
import { readFocusSource, relationsCount } from "./focus-canvas/build.js";
import { pathNow } from "./focus-canvas/use-focus-trail.js";

/** What the detail panel of the preview shows, and where. */
export type DetailPanelState =
  | {
      kind: "node";
      nodeId: string;
      nodePath: string | null;
      /** The diagram the two above were read from. */
      svg: string;
      /** The paths of the nodes on that diagram. */
      paths: ReadonlySet<string>;
      anchorX: number;
      anchorY: number;
    }
  | { kind: "edge"; domainEdges: DomainEdgeDetail[]; anchorX: number; anchorY: number }
  | { kind: "single-edge"; edge: SingleEdgeDetail; anchorX: number; anchorY: number };

type NodePanelState = Extract<DetailPanelState, { kind: "node" }>;

type MetadataByPath = ReadonlyMap<string, NodeMetadata>;

/**
 * The paths of the nodes on the diagram `svg`: of its cards, and of those with metadata
 * alone, as a service that is expanded in place and has a frame for its card.
 */
export const pathsOn = (svg: string, metadataByPath: MetadataByPath): ReadonlySet<string> =>
  new Set([...readFocusSource(svg).keyOfPath.keys(), ...metadataByPath.keys()]);

/**
 * `panel` on the diagram `svg`; null when its node is gone. The bare id does not keep it
 * open: it may be the id of another node (#4383).
 */
function followed(
  panel: NodePanelState,
  svg: string,
  metadataByPath: MetadataByPath,
): NodePanelState | null {
  const paths = pathsOn(svg, metadataByPath);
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
    const { nodeId, nodePath } = nodePanel;
    const key = nodePath === null ? nodeId : source.keyOfPath.get(nodePath);
    return key === undefined ? null : { key, relations: relationsCount(source, key) };
  }, [nodePanel]);
  return { detailPanel, setDetailPanel, nodePanel, panelCard };
}
