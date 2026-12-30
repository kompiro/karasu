import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import { type DomainEdgeDetail, type NodeMetadata } from "@karasu-tools/core";
import type { SingleEdgeDetail } from "../components/EdgeDetailPanel.js";
import { readFocusSource, relationsCount } from "../components/focus-canvas/build.js";
import { cardKeyOf } from "../components/focus-canvas/edge-selectors.js";
import { cardAt, pathNow, type DrawnNodes } from "../components/focus-canvas/use-focus-trail.js";
import { openDocument } from "../state/open-document.js";
import { readableDocumentsOf } from "../utils/linked-documents.js";
import { detailsPathOf } from "../utils/node-card.js";
import { panelAnchor } from "../utils/panel-anchor.js";
import type { PanelFocus } from "./usePanelFocus.js";
import { useAnswerDetailsRequest, type NodeDetailsRequest } from "./useNodeDetailsRequest.js";

type DetailPanelState =
  | {
      kind: "node";
      nodeId: string;
      nodePath: string | null;
      /** What the edges call the card the panel was opened at (`cardKeyOf`). */
      cardKey: string;
      /** The diagram the three above were read from. */
      svg: string;
      /**
       * The nodes with details there: not of a card drawn as removed, and also of a
       * service that is expanded in place, which has a frame and no card.
       */
      drawn: DrawnNodes;
      /** Set when the keyboard opened it (#3083); the pointer moves no focus. */
      focus?: PanelFocus & { id: number };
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
  /** Clears what would cover a panel that the keyboard opens. */
  uncover: () => void;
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

  const calcAnchor = useCallback(
    (target: Element) => containerRef.current && panelAnchor(target, containerRef.current),
    [containerRef],
  );

  const openDetailPanel = useCallback(
    (nodeId: string, target: Element, focus?: PanelFocus & { id: number }) => {
      const nodePath = detailsPathOf(target, nodeMetadataByPath);
      const anchor = nodePath === undefined ? null : calcAnchor(target);
      if (nodePath === undefined || !anchor) return setDetailPanel(null);
      const cardKey = cardKeyOf(target) ?? nodeId;
      setDetailPanel({ kind: "node", nodeId, nodePath, cardKey, svg, drawn, focus, ...anchor });
    },
    [calcAnchor, drawn, nodeMetadataByPath, svg],
  );

  // Of a card with a path, only what is under that path: the bare id may be another node's.
  const metadataAt = useCallback(
    (nodeId: string, nodePath: string | null) =>
      nodePath === null ? nodeMetadata.get(nodeId) : nodeMetadataByPath.get(nodePath),
    [nodeMetadata, nodeMetadataByPath],
  );

  /** Answers a click on a card's ⓘ, 🔗 or 📖; `false` when `target` is in none of them. */
  const openCardButton = useCallback(
    (target: Element) => {
      const button = target.closest(
        "[data-info-button], [data-link-button], [data-document-button]",
      );
      if (!button) return false;
      const card = button.closest("[data-node-id]") ?? button;
      const nodeId =
        button.getAttribute("data-info-button") ??
        button.getAttribute("data-link-button") ??
        button.getAttribute("data-document-button");
      if (!nodeId) return true;
      if (button.hasAttribute("data-document-button")) {
        const nodePath = detailsPathOf(card, nodeMetadataByPath);
        const metadata = nodePath === undefined ? undefined : metadataAt(nodeId, nodePath);
        const [only, ...others] = readableDocumentsOf(metadata?.links);
        // Several documents: the panel lists them.
        if (only && others.length === 0) {
          openDocument(only.path);
          return true;
        }
      }
      openDetailPanel(nodeId, card);
      return true;
    },
    [metadataAt, nodeMetadataByPath, openDetailPanel],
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

  const nodePanelMetadata = nodePanel
    ? metadataAt(nodePanel.nodeId, nodePanel.nodePath)
    : undefined;
  // An edit can take the panel away and bring it back. It takes focus once.
  if (nodePanel?.focus && nodePanel.svg === svg && !nodePanelMetadata) {
    setDetailPanel({ ...nodePanel, focus: undefined });
  }
  /** The card of the panel's node and the number of its edges; null when none is drawn. */
  const panelCard = useMemo(() => {
    if (nodePanel === null) return null;
    const source = readFocusSource(nodePanel.svg);
    const { cardKey, nodePath } = nodePanel;
    if (nodePath !== null && !source.keysOfPath.get(nodePath)?.includes(cardKey)) return null;
    // A removed card may be at the path of an expanded service that took its place.
    if (source.cards.get(cardKey)?.removed) return null;
    return { key: cardKey, relations: relationsCount(source, cardKey) };
  }, [nodePanel]);

  return {
    detailPanel,
    setDetailPanel,
    openDetailPanel,
    openCardButton,
    calcAnchor,
    nodePanel,
    nodePanelMetadata,
    panelCard,
  };
}
