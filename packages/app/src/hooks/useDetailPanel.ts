import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import type { NodeMetadata } from "@karasu-tools/core";
import { readFocusSource, relationsCount } from "../components/focus-canvas/build.js";
import { cardKeyOf } from "../components/focus-canvas/edge-selectors.js";
import type { FocusEdge } from "../components/focus-canvas/focus-types.js";
import { detailsPathOf } from "../utils/node-card.js";
import { followed, type DetailPanelState, type NodePanelState } from "./detail-panel-state.js";
import { useCardButton } from "./useCardButton.js";
import { useEdgePanel } from "./useEdgePanel.js";
import { useNodeDetails } from "./useNodeDetails.js";
import { useOverCanvas, type OpenedFocus, type PlaceOnCanvas } from "./useOverCanvas.js";
import { usePanelAnchor } from "./usePanelAnchor.js";
import { useAnswerDetailsRequest, type NodeDetailsRequest } from "./useNodeDetailsRequest.js";

interface UseDetailPanelArgs {
  containerRef: RefObject<HTMLElement | null>;
  svgRef: RefObject<HTMLElement | null>;
  svg: string;
  svgViewPath: readonly string[] | null;
  viewPath: readonly string[];
  nodeMetadata: ReadonlyMap<string, NodeMetadata>;
  nodeMetadataByPath: ReadonlyMap<string, NodeMetadata>;
  /** The ids of the model's systems. */
  systems: ReadonlySet<string>;
  request: NodeDetailsRequest | null | undefined;
  highlightedNodeId: string | null | undefined;
  highlightedNodePath: string | null;
  /** The focus canvas on screen (`step` of `useFocusTrail`); null while it is closed. */
  canvas: number | null;
  /** Clears what would cover a panel that the keyboard opens. */
  uncover: () => void;
}

/** The card of the panel's node and the number of its edges; null when none is drawn. */
function cardOfPanel(nodePanel: NodePanelState | null) {
  if (nodePanel === null) return null;
  const source = readFocusSource(nodePanel.svg);
  const { cardKey, nodePath } = nodePanel;
  if (nodePath !== null && !source.keysOfPath.get(nodePath)?.includes(cardKey)) return null;
  // A removed card may be at the path of an expanded service that took its place.
  if (source.cards.get(cardKey)?.removed) return null;
  return { key: cardKey, relations: relationsCount(source, cardKey) };
}

/**
 * The preview's detail panel: which one is open, where, and what the keyboard asks to
 * open. It follows its node when the diagram is redrawn.
 */
export function useDetailPanel({
  containerRef,
  svgRef,
  svg,
  svgViewPath,
  viewPath,
  nodeMetadata,
  nodeMetadataByPath,
  systems,
  request,
  highlightedNodeId,
  highlightedNodePath,
  canvas,
  uncover,
}: UseDetailPanelArgs) {
  const [detailPanel, setDetailPanel] = useState<DetailPanelState | null>(null);
  const nodePanel = detailPanel?.kind === "node" ? detailPanel : null;
  const focusRequests = useRef(0);
  const drawn = useMemo(
    () => ({ paths: new Set(nodeMetadataByPath.keys()), systems }),
    [nodeMetadataByPath, systems],
  );
  // During render, from the value that changed, so no frame shows the old node.
  if (nodePanel !== null && nodePanel.svg !== svg) {
    setDetailPanel(followed(nodePanel, svg, drawn));
  }

  // It closes with the canvas it stands over, and with a move of it.
  if (detailPanel && detailPanel.overCanvas !== null && detailPanel.overCanvas !== canvas) {
    setDetailPanel(null);
  }
  const closeDetailPanel = useCallback(() => setDetailPanel(null), []);

  const calcAnchor = usePanelAnchor(containerRef);

  const openDetailPanel = useCallback(
    (nodeId: string, target: Element, focus?: OpenedFocus, place?: PlaceOnCanvas) => {
      const nodePath = detailsPathOf(target, nodeMetadataByPath);
      const anchor = nodePath === undefined ? null : calcAnchor(place?.at ?? target);
      if (nodePath === undefined || !anchor) return setDetailPanel(null);
      const cardKey = cardKeyOf(target) ?? nodeId;
      setDetailPanel({
        kind: "node",
        nodeId,
        nodePath,
        cardKey,
        svg,
        drawn,
        focus,
        ...anchor,
        ...(place && { overCanvas: place.overCanvas }),
      });
    },
    [calcAnchor, drawn, nodeMetadataByPath, svg],
  );

  const { metadataAt, hasDetails } = useNodeDetails(nodeMetadata, nodeMetadataByPath);
  const openCardButton = useCardButton({
    metadataAt,
    nodeMetadataByPath,
    panelKey: nodePanel?.cardKey,
    focusRequestsRef: focusRequests,
    open: openDetailPanel,
  });
  const openFromKeyboard = useCallback(
    (card: Element, returnTo: Element | null) => {
      const nodeId = card.getAttribute("data-node-id");
      if (nodeId === null || !hasDetails(card)) return false;
      uncover();
      focusRequests.current += 1;
      openDetailPanel(nodeId, card, { id: focusRequests.current, returnTo });
      return true;
    },
    [hasDetails, openDetailPanel, uncover],
  );
  const { openEdgePanel, openEdgeList, edgeInfoKey, edgeRelations } = useEdgePanel({
    svg,
    systems,
    calcAnchor,
    detailPanel,
    setDetailPanel,
    focusRequestsRef: focusRequests,
  });
  const overCanvas = useOverCanvas({
    containerRef,
    canvas,
    infoKey: nodePanel?.cardKey ?? edgeInfoKey,
    focusRequestsRef: focusRequests,
  });
  const openOverCanvas = useCallback(
    (card: Element, info: Element, byKey: boolean) => {
      const nodeId = card.getAttribute("data-node-id");
      if (nodeId === null) return;
      const { focus, place } = overCanvas(info, byKey);
      openDetailPanel(nodeId, card, focus, place);
    },
    [openDetailPanel, overCanvas],
  );
  const openEdgeOverCanvas = useCallback(
    (edge: FocusEdge, info: Element, byKey: boolean) => {
      if (edge.details) openEdgePanel(edge.details, edge, info, overCanvas(info, byKey));
    },
    [openEdgePanel, overCanvas],
  );
  useAnswerDetailsRequest({
    request,
    svgRef,
    svg,
    svgViewPath,
    viewPath,
    highlightedNodeId,
    highlightedNodePath,
    open: openFromKeyboard,
  });

  const nodePanelMetadata = nodePanel
    ? metadataAt(nodePanel.nodeId, nodePanel.nodePath)
    : undefined;
  // An edit can take the panel away and bring it back. It takes focus once.
  if (nodePanel?.focus && nodePanel.svg === svg && !nodePanelMetadata) {
    setDetailPanel({ ...nodePanel, focus: undefined });
  }
  const panelCard = useMemo(() => cardOfPanel(nodePanel), [nodePanel]);

  return {
    detailPanel,
    /** Whether the pane shows it: a node's panel waits while an edit has its details away. */
    isShown: detailPanel !== null && (nodePanel === null || nodePanelMetadata !== undefined),
    setDetailPanel,
    closeDetailPanel,
    hasDetails,
    openOverCanvas,
    openDetailPanel,
    openCardButton,
    openEdgePanel,
    openEdgeList,
    openEdgeOverCanvas,
    edgeRelations,
    nodePanel,
    nodePanelMetadata,
    panelCard,
  };
}
