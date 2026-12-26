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
 * lives above the pane.
 */
export function useNodeDetailsRequest(navigateViewPath: (path: string[]) => void): {
  request: NodeDetailsRequest | null;
  ask: (asked: Asked) => void;
} {
  const [request, setRequest] = useState<NodeDetailsRequest | null>(null);
  const ask = useCallback(
    (asked: Asked) =>
      setRequest({
        ...asked,
        openLevel: () => navigateViewPath(asked.level),
        done: () => setRequest(null),
      }),
    [navigateViewPath],
  );
  return { request, ask };
}

/**
 * Ends a request that no pane can answer, because another drawing (the entity
 * view, all layers) covers the diagram. Left waiting, it would open the panel
 * whenever that drawing closes.
 */
export function useEndUnanswerable(
  request: NodeDetailsRequest | null | undefined,
  showsDiagram: boolean,
): void {
  useEffect(() => {
    if (request && !showsDiagram) request.done();
  }, [request, showsDiagram]);
}

interface AnswerArgs {
  request: NodeDetailsRequest | null | undefined;
  svgRef: RefObject<HTMLElement | null>;
  /** A trigger: the cards are read from the DOM. */
  svg: string;
  /** The level `svg` draws. */
  svgViewPath: readonly string[];
  viewPath: readonly string[];
  highlightedNodeId: string | null | undefined;
  highlightedNodePath: string | null;
  /** Opens the panel at the card; `false` when the card has no details here. */
  open: (card: Element) => boolean;
}

const sameLevel = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((segment, i) => segment === b[i]);

/**
 * The pane's side. A diagram on its way to another level is waited for, then the
 * card on screen answers. Without one the level that draws it is shown, once. A
 * card that this level does not show either (a collapsed group holds it back)
 * ends the request.
 */
export function useAnswerDetailsRequest({
  request,
  svgRef,
  svg,
  svgViewPath,
  viewPath,
  highlightedNodeId,
  highlightedNodePath,
  open,
}: AnswerArgs): void {
  const opened = useRef<NodeDetailsRequest | null>(null);
  useEffect(() => {
    if (!request || !svgRef.current) return;
    const { nodeId, nodePath, level } = request;
    // The reader went on to another node, or to typing.
    if (highlightedNodeId !== nodeId || highlightedNodePath !== nodePath) return request.done();
    if (opened.current === request && isTextInputFocused()) return request.done();
    if (!sameLevel(svgViewPath, viewPath)) return;
    const card = findNodeCard(svgRef.current, nodeId, "data-node-id", nodePath, viewPath);
    if (card && open(card)) return request.done();
    if (opened.current === request || sameLevel(level, viewPath)) return request.done();
    opened.current = request;
    request.openLevel();
    // `svg` is a trigger: the body reads the cards it injected.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [request, svgRef, svg, svgViewPath, viewPath, highlightedNodeId, highlightedNodePath, open]);
}
