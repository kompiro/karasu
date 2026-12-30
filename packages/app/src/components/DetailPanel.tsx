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
  const { detailPanel, nodePanel, nodePanelMetadata, panelCard, closeDetailPanel } = details;
  if (detailPanel === null) return null;
  const { anchorX, anchorY } = detailPanel;
  const place = { anchorX, anchorY, onClose: closeDetailPanel };
  if (detailPanel.kind === "edge") {
    return <EdgeDetailPanel domainEdges={detailPanel.domainEdges} {...place} />;
  }
  if (detailPanel.kind === "single-edge") {
    return <EdgeDetailPanel edge={detailPanel.edge} {...place} />;
  }
  if (!nodePanel || !nodePanelMetadata) return null;

  const { nodeId, nodePath, focus } = nodePanel;
  // Of a card with a path, only what is under that path: the bare id may be another node's.
  const diff = nodePath === null ? nodeDiff?.get(nodeId) : nodeDiffByPath?.get(nodePath);
  const isOnCanvas = canvasFocus?.kind === "node" && canvasFocus.id === panelCard?.key;
  const isOverCanvas = nodePanel.overCanvas !== null;
  const panel = (
    <NodeDetailPanel
      // Focus moves when the panel mounts, so each request mounts another one.
      key={focus?.id ?? 0}
      focus={focus}
      isOverCanvas={isOverCanvas}
      nodeId={nodeId}
      metadata={nodePanelMetadata}
      {...place}
      onNavigateToDeploy={
        onDeployButtonClick && ((id) => onDeployButtonClick(ownIdOf(id, nodePath)))
      }
      onNavigateToOrg={onTeamButtonClick}
      onJumpToEditor={onJumpToEditor ? () => onJumpToEditor(nodeId, nodePath) : undefined}
      annotationDiff={diff?.changes?.annotations}
      // The touch route to the focus canvas (#3057). Counted the way the pill
      // counts, so the number equals the lanes.
      relations={
        panelCard && !isOnCanvas
          ? {
              count: panelCard.relations,
              onOpen: () => onShowRelations({ kind: "node", id: panelCard.key }, keyFocus()),
            }
          : undefined
      }
    />
  );
  return isOverCanvas ? <CanvasPanelLayer anchorY={anchorY}>{panel}</CanvasPanelLayer> : panel;
}
