import { useCallback, useRef, useState, type RefObject } from "react";
import type { DomainEdgeDetail, NodeMetadata } from "@karasu-tools/core";
import type { SingleEdgeDetail } from "../components/EdgeDetailPanel.js";
import { detailsPathOf } from "../utils/node-card.js";
import { panelAnchor } from "../utils/panel-anchor.js";
import type { PanelFocus } from "./usePanelFocus.js";
import { useAnswerDetailsRequest, type NodeDetailsRequest } from "./useNodeDetailsRequest.js";

type DetailPanelState =
  | {
      kind: "node";
      nodeId: string;
      nodePath: string | null;
      /** Set when the keyboard opened it (#3083); the pointer moves no focus. */
      focus?: PanelFocus & { id: number };
      anchorX: number;
      anchorY: number;
    }
  | { kind: "edge"; domainEdges: DomainEdgeDetail[]; anchorX: number; anchorY: number }
  | { kind: "single-edge"; edge: SingleEdgeDetail; anchorX: number; anchorY: number };

interface UseDetailPanelArgs {
  containerRef: RefObject<HTMLElement | null>;
  svgRef: RefObject<HTMLElement | null>;
  svg: string;
  svgViewPath: readonly string[] | null;
  viewPath: readonly string[];
  nodeMetadata: ReadonlyMap<string, NodeMetadata>;
  nodeMetadataByPath: ReadonlyMap<string, NodeMetadata>;
  request: NodeDetailsRequest | null | undefined;
  highlightedNodeId: string | null | undefined;
  highlightedNodePath: string | null;
  /** Clears what would cover a panel that the keyboard opens. */
  uncover: () => void;
}

/** The preview's detail panel: which one is open, where, and what the keyboard asks to open. */
export function useDetailPanel({
  containerRef,
  svgRef,
  svg,
  svgViewPath,
  viewPath,
  nodeMetadata,
  nodeMetadataByPath,
  request,
  highlightedNodeId,
  highlightedNodePath,
  uncover,
}: UseDetailPanelArgs) {
  const [detailPanel, setDetailPanel] = useState<DetailPanelState | null>(null);
  const focusRequests = useRef(0);

  const calcAnchor = useCallback(
    (target: Element) => containerRef.current && panelAnchor(target, containerRef.current),
    [containerRef],
  );

  const openDetailPanel = useCallback(
    (nodeId: string, target: Element, focus?: PanelFocus & { id: number }) => {
      const nodePath = detailsPathOf(target, nodeMetadataByPath);
      const anchor = nodePath === undefined ? null : calcAnchor(target);
      if (nodePath === undefined || !anchor) return setDetailPanel(null);
      setDetailPanel({ kind: "node", nodeId, nodePath, focus, ...anchor });
    },
    [calcAnchor, nodeMetadataByPath],
  );

  // Of a card with a path, only what is under that path: the bare id may be another node's.
  const metadataAt = useCallback(
    (nodeId: string, nodePath: string | null) =>
      nodePath === null ? nodeMetadata.get(nodeId) : nodeMetadataByPath.get(nodePath),
    [nodeMetadata, nodeMetadataByPath],
  );

  const openFromKeyboard = useCallback(
    (card: Element, returnTo: Element | null) => {
      const nodeId = card.getAttribute("data-node-id");
      const nodePath = detailsPathOf(card, nodeMetadataByPath);
      if (nodeId === null || nodePath === undefined || !metadataAt(nodeId, nodePath)) return false;
      uncover();
      focusRequests.current += 1;
      openDetailPanel(nodeId, card, { id: focusRequests.current, returnTo });
      return true;
    },
    [metadataAt, nodeMetadataByPath, openDetailPanel, uncover],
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

  const nodePanelMetadata =
    detailPanel?.kind === "node" ? metadataAt(detailPanel.nodeId, detailPanel.nodePath) : undefined;
  // An edit can take the panel away and bring it back. It takes focus once.
  if (detailPanel?.kind === "node" && detailPanel.focus && !nodePanelMetadata) {
    setDetailPanel({ ...detailPanel, focus: undefined });
  }

  return { detailPanel, setDetailPanel, openDetailPanel, calcAnchor, nodePanelMetadata };
}
