import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { findNodeCards } from "../utils/node-card.js";

/**
 * A request to keep one node of the preview in view (#3583). The first-run
 * tour asks for the node its step talks about: a diagram opens fitted to the
 * pane, but a visitor who zoomed or panned keeps that view across the steps
 * drawn on the same diagram, so the step's node can start outside the pane.
 *
 * A document's link to a node asks too, by the node's path (#4479).
 *
 * It lives outside the app state because few ask and only the
 * preview pane answers; threading it through the preview context would touch
 * every view for one caller. `seq` makes a repeated request for the same node
 * a new value.
 */
export interface RevealRequest {
  nodeId: string;
  /** Tells two cards of one id apart; `null` takes the first card of the id. */
  nodePath: string | null;
  seq: number;
}

let current: RevealRequest | null = null;
let nextSeq = 1;
/** The request that has had its chance to unfold; a pane that mounts later asks here. */
let unfoldTaken: RevealRequest | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/**
 * Asks the preview to keep `nodeId` in view, or withdraws the request (`null`). `folds` is
 * false for a node that no folded group can hold.
 */
export function requestReveal(
  nodeId: string | null,
  nodePath: string | null = null,
  { folds = true }: { folds?: boolean } = {},
): void {
  if (nodeId === null && current === null) return;
  current = nodeId === null ? null : { nodeId, nodePath, seq: nextSeq++ };
  if (!folds) unfoldTaken = current;
  emit();
}

/** Whether `request` may unfold: once, however often the pane is mounted (#4479). */
export function takeUnfold(request: RevealRequest): boolean {
  if (unfoldTaken === request) return false;
  unfoldTaken = request;
  return true;
}

/** Withdraws the current request: the user has panned or zoomed themselves. */
export function dismissReveal(): void {
  requestReveal(null);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): RevealRequest | null {
  return current;
}

export function useRevealRequest(): RevealRequest | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** How far the pane keeps a revealed node from its edges. */
export const REVEAL_MARGIN = 24;

function axisDelta(start: number, end: number, paneStart: number, paneEnd: number): number {
  const min = paneStart + REVEAL_MARGIN;
  const max = paneEnd - REVEAL_MARGIN;
  // Larger than the pane: show its start, where the node's name is.
  if (end - start > max - min) return min - start;
  if (start < min) return min - start;
  if (end > max) return max - end;
  return 0;
}

/**
 * The smallest shift that brings `node` inside `pane` (both in screen
 * coordinates). Zero when it is already inside, so applying it again after
 * every render never moves a node that is in view.
 */
export function revealDelta(node: Rect, pane: Rect): { x: number; y: number } {
  return {
    x: axisDelta(node.left, node.right, pane.left, pane.right),
    y: axisDelta(node.top, node.bottom, pane.top, pane.bottom),
  };
}

/** The least width beside a document that a card is moved into. */
const MIN_CLEAR_WIDTH = 80;

/** Where `container` can be seen: a document can lie over its right side (#4479). */
function clearRect(container: Element): Rect {
  const { left, top, right, bottom } = container.getBoundingClientRect();
  const over = container.closest(".document-split")?.querySelector(":scope > .document-pane");
  const edge = over ? over.getBoundingClientRect().left : right;
  return {
    left,
    top,
    bottom,
    right: edge - left < MIN_CLEAR_WIDTH ? right : Math.min(right, edge),
  };
}

type Pan = { scale: number; x: number; y: number };

/**
 * Keeps the requested node inside the preview pane by panning it (#3583): a
 * visitor who zoomed in would otherwise meet the next step with the node it
 * names outside the pane. Re-applied when the request, the diagram, its key or
 * the zoom changes, because the scene's diagram can land after the request. The
 * pan is set from where the node sits with no pan (only a reveal moves it while
 * a request stands: a press or wheel in the pane, or "fit to screen", withdraws
 * the request), so the result does not depend on the steps the visitor took to
 * get here, and it never fights the user. A document's request, which has a path,
 * starts from the pan as it is instead: the reader placed the diagram, and a card
 * already in view must not move under them (#4479).
 *
 * While a request stands it applies to whatever this pane shows, so a visitor
 * who switches tabs during a tour step sees the node kept in view there too.
 * It keeps the node inside the pane only: whether the tour panel, which floats
 * over the editor, stays clear of it is checked at the default desktop size
 * by the first-run e2e, not guaranteed here.
 */
export function useRevealNode(
  containerRef: RefObject<HTMLElement | null>,
  svgRef: RefObject<HTMLElement | null>,
  setTransform: (update: (prev: Pan) => Pan) => void,
  svg: string,
  diagramKey: string | undefined,
  scale: number,
): void {
  const reveal = useRevealRequest();
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    // Scrolling a subtree that owns its wheel (a detail panel) does not pan.
    const onWheel = (e: WheelEvent) => {
      if (!(e.target as Element | null)?.closest?.("[data-wheel-zoom-ignore]")) dismissReveal();
    };
    el.addEventListener("pointerdown", dismissReveal);
    el.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      el.removeEventListener("pointerdown", dismissReveal);
      el.removeEventListener("wheel", onWheel);
    };
  }, [containerRef]);
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!reveal || !container || !svgRef.current) return;
    const { nodeId, nodePath } = reveal;
    const [target] = findNodeCards(svgRef.current, nodeId, "data-node-id", nodePath);
    if (!target) return;
    const node = target.getBoundingClientRect();
    const pane = clearRect(container);
    setTransform((prev) => {
      // The translate is in screen pixels, so taking it off gives the node's
      // box with no pan; the reveal's shift from there is the pan to set.
      const from = nodePath === null ? { x: 0, y: 0 } : prev;
      const d = revealDelta(
        {
          left: node.left - prev.x + from.x,
          right: node.right - prev.x + from.x,
          top: node.top - prev.y + from.y,
          bottom: node.bottom - prev.y + from.y,
        },
        pane,
      );
      const x = from.x + d.x;
      const y = from.y + d.y;
      return x === prev.x && y === prev.y ? prev : { ...prev, x, y };
    });
    // `svg` and `diagramKey` are triggers: a new diagram (or the transform
    // reset that comes with a new key) moves the node again. So is `scale`: a
    // redraw of the same diagram can change it after this has measured (#3883).
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [reveal, svg, diagramKey, scale, containerRef, svgRef, setTransform]);
}

/**
 * Returns what pans a control of the diagram into `clip`, the frame that cuts the diagram
 * off, when any of it is outside (#4523): the browser scrolls to what takes focus, but the
 * diagram does not scroll.
 */
export function useKeepInView(
  clipRef: RefObject<HTMLElement | null>,
  setTransform: (update: (prev: Pan) => Pan) => void,
): (control: Element) => void {
  const [asked, setAsked] = useState<{ control: Element } | null>(null);
  // Not at once: the redraw that gave the control focus may move the diagram too.
  useLayoutEffect(() => {
    // A redraw in the same moment has taken it away, and it has no place.
    if (!asked?.control.isConnected || !clipRef.current) return;
    const box = asked.control.getBoundingClientRect();
    const pane = clearRect(clipRef.current);
    const isInside =
      box.left >= pane.left &&
      box.right <= pane.right &&
      box.top >= pane.top &&
      box.bottom <= pane.bottom;
    if (isInside) return;
    dismissReveal();
    const d = revealDelta(box, pane);
    setTransform((prev) => ({ ...prev, x: prev.x + d.x, y: prev.y + d.y }));
  }, [asked, clipRef, setTransform]);
  return (control) => setAsked({ control });
}
