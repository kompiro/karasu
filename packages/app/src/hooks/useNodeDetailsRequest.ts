import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { isTextInputFocused } from "../keyboard/chord.js";
import { findNodeCard } from "../utils/node-card.js";

/** Asks the preview to open the detail panel of a node, from the keyboard (#3083). */
export interface NodeDetailsRequest {
  nodeId: string;
  nodePath: string;
  /** The view path of the level that draws the node's card. */
  level: string[];
  /** Shows `level`. */
  openLevel: () => void;
  /** Ends the request, answered or not. */
  done: () => void;
}

type Asked = Pick<NodeDetailsRequest, "nodeId" | "nodePath" | "level">;

/**
 * The asking side. A request waits for the diagram that draws its node, so it
 * lives above the pane; `covered` drops it, because no pane is there to answer
 * while another drawing covers the diagram, and a late answer would surprise.
 */
export function useNodeDetailsRequest(
  navigateViewPath: (path: string[]) => void,
  covered: boolean,
): { request: NodeDetailsRequest | null; ask: (asked: Asked) => void } {
  const [request, setRequest] = useState<NodeDetailsRequest | null>(null);
  if (covered && request) setRequest(null);
  const ask = useCallback(
    (asked: Asked) =>
      setRequest({
        ...asked,
        openLevel: () => navigateViewPath(asked.level),
        done: () => setRequest(null),
      }),
    [navigateViewPath],
  );
  return { request: covered ? null : request, ask };
}

interface AnswerArgs {
  request: NodeDetailsRequest | null | undefined;
  svgRef: RefObject<HTMLElement | null>;
  svg: string;
  viewPath: readonly string[];
  highlightedNodeId: string | null | undefined;
  highlightedNodePath: string | null;
  /** Opens the panel at the card; `false` when the card has no details here. */
  open: (card: Element) => boolean;
}

/**
 * The pane's side. The card on screen answers at once. Without one the level
 * that draws it is shown, and the next diagram answers or ends the request: a
 * card that a collapsed group holds back is not waited for.
 */
export function useAnswerDetailsRequest({
  request,
  svgRef,
  svg,
  viewPath,
  highlightedNodeId,
  highlightedNodePath,
  open,
}: AnswerArgs): void {
  const shown = useRef<{ request: NodeDetailsRequest; svg: string } | null>(null);
  useEffect(() => {
    if (!request || !svgRef.current) return;
    const { nodeId, nodePath, level } = request;
    const waiting = shown.current?.request === request ? shown.current : null;
    // The reader went on to another node, or to typing.
    if (highlightedNodeId !== nodeId || highlightedNodePath !== nodePath) return request.done();
    if (waiting && isTextInputFocused()) return request.done();
    const card = findNodeCard(svgRef.current, nodeId, "data-node-id", nodePath, viewPath);
    if (card && open(card)) return request.done();
    if (waiting) {
      if (waiting.svg !== svg) request.done();
      return;
    }
    if (level.join("\n") === viewPath.join("\n")) return request.done();
    shown.current = { request, svg };
    request.openLevel();
  }, [request, svgRef, svg, viewPath, highlightedNodeId, highlightedNodePath, open]);
}
