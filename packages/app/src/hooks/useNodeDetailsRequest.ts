import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { readerFocus } from "../keyboard/palette-origin.js";
import { returnPlaceOf } from "../keyboard/return-place.js";
import { findNodeCards, isCardOf } from "../utils/node-card.js";

/** Asks the preview to open the detail panel of a node, from the keyboard (#3083). */
export interface NodeDetailsRequest {
  nodeId: string;
  nodePath: string;
  /** The view path of the level that draws the node's card. */
  level: string[];
  /** What had focus when the reader asked: where it goes when the panel closes. */
  returnTo: Element | null;
  /** Shows `level`. */
  openLevel: () => void;
  /** Ends the request, answered or not. */
  done: () => void;
}

type Asked = Pick<NodeDetailsRequest, "nodeId" | "nodePath" | "level">;

/**
 * The asking side. A request waits for the diagram that draws its node, so it
 * lives above the pane. The reader's next key, press or move in the history ends
 * one that still waits, so a panel never takes focus from what they went on to do.
 */
export function useNodeDetailsRequest(navigateViewPath: (path: string[]) => void): {
  request: NodeDetailsRequest | null;
  /** The request has shown the level of its node, and waits for the diagram. */
  openedLevel: boolean;
  ask: (asked: Asked) => void;
} {
  const [request, setRequest] = useState<NodeDetailsRequest | null>(null);
  const [opened, setOpened] = useState(false);
  const ask = useCallback(
    (asked: Asked) => {
      setOpened(false);
      setRequest({
        ...asked,
        returnTo: returnPlaceOf(readerFocus()),
        openLevel: () => {
          setOpened(true);
          navigateViewPath(asked.level);
        },
        done: () => setRequest(null),
      });
    },
    [navigateViewPath],
  );
  useEffect(() => {
    if (!request) return;
    const goneOn = (e: Event) => {
      // The held key that asked is not a next one.
      if (!(e instanceof KeyboardEvent && e.repeat)) request.done();
    };
    document.addEventListener("keydown", goneOn, true);
    document.addEventListener("pointerdown", goneOn, true);
    // Back and Forward of the browser itself. Captured, to end it before the move.
    window.addEventListener("popstate", goneOn, true);
    return () => {
      document.removeEventListener("keydown", goneOn, true);
      document.removeEventListener("pointerdown", goneOn, true);
      window.removeEventListener("popstate", goneOn, true);
    };
  }, [request]);
  return { request, openedLevel: opened && request !== null, ask };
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
  /** The level `svg` draws; `null` while it is another file's. */
  svgViewPath: readonly string[] | null;
  viewPath: readonly string[];
  highlightedNodeId: string | null | undefined;
  highlightedNodePath: string | null;
  /** Opens the panel at the card; `false` when the card has no details here. */
  open: (card: Element, returnTo: Element | null) => boolean;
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
  /** The request whose level was opened, and the level it was opened from. */
  const opened = useRef<{ request: NodeDetailsRequest; from: readonly string[] } | null>(null);
  useEffect(() => {
    if (!request || !svgRef.current) return;
    const { nodeId, nodePath, level, returnTo } = request;
    // Another node was highlighted since.
    if (highlightedNodeId !== nodeId || highlightedNodePath !== nodePath) return request.done();
    if (svgViewPath === null || !sameLevel(svgViewPath, viewPath)) return;
    // A card that several resources share describes one of them, so it may not be this one.
    const cards = findNodeCards(svgRef.current, nodeId, "data-node-id", nodePath);
    if (cards.some((card) => isCardOf(card, nodePath) && open(card, returnTo)))
      return request.done();
    if (sameLevel(level, viewPath)) return request.done();
    if (opened.current?.request === request) {
      if (!sameLevel(opened.current.from, viewPath)) request.done();
      return;
    }
    opened.current = { request, from: viewPath };
    request.openLevel();
    // `svg` is a trigger: the body reads the cards it injected.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [request, svgRef, svg, svgViewPath, viewPath, highlightedNodeId, highlightedNodePath, open]);
}
