import type { ReactElement } from "react";
import type { NodeDiffMeta } from "@karasu-tools/core";
import type { useDetailPanel } from "../hooks/useDetailPanel.js";
import { keyFocus } from "../keyboard/palette-origin.js";
import { ownIdOf } from "../utils/node-card.js";
import { CanvasPanelLayer } from "./CanvasPanelLayer.js";
import { EdgeDetailPanel } from "./EdgeDetailPanel.js";
import type { Focus } from "./focus-canvas/focus-types.js";
import { NodeDetailPanel } from "./NodeDetailPanel.js";

interface DetailPanelProps {
  details: ReturnType<typeof useDetailPanel>;
  /** What the focus canvas shows; null while it is closed. */
  canvasFocus: Focus | null;
  /** Shows the focus canvas on `focus`; `from` is the control a key pressed for it. */
  onShowRelations: (focus: Focus, from: Element | null) => void;
  onDeployButtonClick?: (serviceId: string) => void;
  onTeamButtonClick?: (teamId: string, teamPath?: readonly string[]) => void;
  onJumpToEditor?: (nodeId: string, nodePath?: string | null) => void;
  nodeDiff?: Map<string, NodeDiffMeta>;
  nodeDiffByPath?: Map<string, NodeDiffMeta>;
}

/** The one detail panel of the preview (ADR-607): of a node, an edge, or an aggregated edge. */
export function DetailPanel({
  details,
  canvasFocus,
  onShowRelations,
  onDeployButtonClick,
  onTeamButtonClick,
  onJumpToEditor,
  nodeDiff,
  nodeDiffByPath,
}: DetailPanelProps) {
  const { detailPanel, nodePanel, nodePanelMetadata, panelCard, edgeRelations, closeDetailPanel } =
    details;
  if (detailPanel === null) return null;
  const { anchorX, anchorY, endsAtAnchor, focus } = detailPanel;
  const isOverCanvas = detailPanel.overCanvas !== null;
  const place = {
    anchorX,
    anchorY,
    endsAtAnchor,
    onClose: closeDetailPanel,
    isOverCanvas,
    focus,
  };
  const layered = (panel: ReactElement) =>
    isOverCanvas ? <CanvasPanelLayer anchorY={anchorY}>{panel}</CanvasPanelLayer> : panel;
  // The touch route to the focus canvas (#3057). Counted the way the canvas draws, so
  // the number equals the lanes. Not to the canvas the reader is on.
  const relationsTo = (to: Focus, count: number) =>
    canvasFocus && isSameCanvas(canvasFocus, to)
      ? undefined
      : { count, onOpen: () => onShowRelations(to, keyFocus()) };
  // Focus moves when a panel mounts, so each request mounts another one.
  const key = focus?.id ?? 0;
  if (detailPanel.kind === "edge") {
    return layered(
      <EdgeDetailPanel
        key={key}
        {...detailPanel.details}
        {...place}
        relations={
          edgeRelations ? relationsTo(edgeRelations.focus, edgeRelations.count) : undefined
        }
      />,
    );
  }
  if (!nodePanel || !nodePanelMetadata) return null;

  const { nodeId, nodePath } = nodePanel;
  // Of a card with a path, only what is under that path: the bare id may be another node's.
  const diff = nodePath === null ? nodeDiff?.get(nodeId) : nodeDiffByPath?.get(nodePath);
  return layered(
    <NodeDetailPanel
      key={key}
      nodeId={nodeId}
      metadata={nodePanelMetadata}
      {...place}
      onNavigateToDeploy={
        onDeployButtonClick && ((id) => onDeployButtonClick(ownIdOf(id, nodePath)))
      }
      onNavigateToOrg={onTeamButtonClick}
      onJumpToEditor={onJumpToEditor ? () => onJumpToEditor(nodeId, nodePath) : undefined}
      annotationDiff={diff?.changes?.annotations}
      relations={
        panelCard
          ? relationsTo({ kind: "node", id: panelCard.key }, panelCard.relations)
          : undefined
      }
    />,
  );
}

/** Whether both show the same canvas. That of a pair is the same from either end. */
function isSameCanvas(a: Focus, b: Focus): boolean {
  if (a.kind === "node" || b.kind === "node")
    return a.kind === "node" && b.kind === "node" && a.id === b.id;
  return (a.from === b.from && a.to === b.to) || (a.from === b.to && a.to === b.from);
}
