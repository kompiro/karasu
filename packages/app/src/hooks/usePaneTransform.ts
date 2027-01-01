import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from "react";
import { useKeepInView, useRevealNode } from "../state/preview-reveal.js";
import {
  FITTED,
  keepDrawnSize,
  movedPastClick,
  shrinkToFit,
  zoomAt,
  type PaneTransform,
  type Size,
} from "../utils/pane-transform.js";

interface PaneTransformOptions {
  /** The pane root: the wheel is taken here, the detail panels' aside. */
  containerRef: RefObject<HTMLElement | null>;
  /** The frame that clips the zoom layer. It never scrolls, so it is what is measured. */
  clipRef: RefObject<HTMLElement | null>;
  /** The zoom layer the diagram's `<svg>` is injected into. */
  layerRef: RefObject<HTMLElement | null>;
  svg: string;
  /** Which diagram is on screen; a new one opens fitted (#3178). */
  diagramKey: string | undefined;
  /** A number that changes each time the reader asks to see the whole diagram. */
  fitRequest: number | undefined;
}

interface PaneTransformState {
  transform: PaneTransform;
  isDragging: boolean;
  startDrag: (e: MouseEvent) => void;
  drag: (e: MouseEvent) => void;
  /** Ends the drag. True when the press and release were a click on the diagram. */
  endDrag: (e: MouseEvent) => boolean;
  cancelDrag: () => void;
  /** Pans until `control`, which the keyboard has gone to, can be seen. */
  keepInView: (control: Element) => void;
}

const sizeOf = (el: HTMLElement): Size => ({ width: el.clientWidth, height: el.clientHeight });

/** The drawn diagram's natural size, or null when its root has no readable `viewBox`. */
function diagramSize(layer: HTMLElement | null): Size | null {
  const box = layer?.querySelector("svg")?.viewBox?.baseVal;
  return box && box.width > 0 && box.height > 0 ? { width: box.width, height: box.height } : null;
}

/** The preview pane's zoom and pan: wheel, drag, fit, and what resets or keeps them. */
export function usePaneTransform({
  containerRef,
  clipRef,
  layerRef,
  svg,
  diagramKey,
  fitRequest,
}: PaneTransformOptions): PaneTransformState {
  const [transform, setTransform] = useState(FITTED);
  // Reset during render, from the value that changed, so neither a new diagram
  // nor a fit ever paints once at the old transform.
  const [transformDiagram, setTransformDiagram] = useState(diagramKey);
  const [answeredFit, setAnsweredFit] = useState(fitRequest);
  if (transformDiagram !== diagramKey || answeredFit !== fitRequest) {
    setTransformDiagram(diagramKey);
    setAnsweredFit(fitRequest);
    setTransform(FITTED);
  }

  useRevealNode(containerRef, layerRef, setTransform, svg, diagramKey, transform.scale);
  const keepInView = useKeepInView(containerRef, setTransform);

  // A redraw of the same diagram can change how far the pane shrinks it. What
  // is remembered is the diagram's size, not the shrink: both shrinks are then
  // taken in the pane as it is now, so a resize in between stays out of the ratio.
  const drawn = useRef<{ key: string | undefined; size: Size } | null>(null);
  useLayoutEffect(() => {
    const clip = clipRef.current;
    const size = diagramSize(layerRef.current);
    if (!clip || !size) return;
    const before = drawn.current;
    drawn.current = { key: diagramKey, size };
    if (!before || before.key !== diagramKey) return;
    if (before.size.width === size.width && before.size.height === size.height) return;
    setTransform((prev) => keepDrawnSize(prev, before.size, size, sizeOf(clip)));
    // `svg` is the trigger: the size is read from the DOM it was injected into.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [svg, diagramKey, clipRef, layerRef]);

  // Attach the zoom handler as a native, non-passive wheel listener. React's
  // synthetic onWheel is registered passively (React 17+), so a preventDefault
  // there is a no-op and the page/ancestor scrolls while zooming (#1537).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Subtrees that own their scrolling (e.g. the detail panels) opt out via
      // data-wheel-zoom-ignore. We can't rely on their React synthetic
      // stopPropagation here because this is a native listener on the ancestor
      // container, which fires first during the bubble phase (#1537).
      if ((e.target as Element | null)?.closest?.("[data-wheel-zoom-ignore]")) return;
      e.preventDefault();
      const clip = clipRef.current;
      if (!clip) return;
      const size = diagramSize(layerRef.current);
      const shrink = size ? shrinkToFit(size, sizeOf(clip)) : 1;
      const box = clip.getBoundingClientRect();
      const cursor = {
        x: e.clientX - box.left - box.width / 2,
        y: e.clientY - box.top - box.height / 2,
      };
      const factor = e.deltaY > 0 ? 0.9 : 1.1;
      setTransform((prev) => zoomAt(prev, factor, cursor, shrink));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [containerRef, clipRef, layerRef]);

  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);
  const pressedAt = useRef({ x: 0, y: 0 });
  // Whether this press has moved far enough to be a pan and not a click.
  const isPanningRef = useRef(false);
  const draggedTo = useRef({ x: 0, y: 0 });

  const startDrag = useCallback((e: MouseEvent) => {
    if (e.button !== 0) return;
    isDraggingRef.current = true;
    isPanningRef.current = false;
    setIsDragging(true);
    pressedAt.current = { x: e.clientX, y: e.clientY };
    draggedTo.current = pressedAt.current;
  }, []);

  const drag = useCallback((e: MouseEvent) => {
    if (!isDraggingRef.current) return;
    // A hand moves the mouse a pixel or two during a click. Panning by that would
    // take the diagram out of the fitted state, and the redraw the click asks for
    // (a collapse) would then keep the old size instead of fitting.
    const at = { x: e.clientX, y: e.clientY };
    if (!isPanningRef.current && !movedPastClick(pressedAt.current, at)) return;
    isPanningRef.current = true;
    // By the step since the last move, not by the offset from the press: a zoom
    // at the cursor or a fit may move the diagram in the middle of a drag.
    const dx = at.x - draggedTo.current.x;
    const dy = at.y - draggedTo.current.y;
    draggedTo.current = at;
    setTransform((prev) => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
  }, []);

  const cancelDrag = useCallback(() => {
    isDraggingRef.current = false;
    setIsDragging(false);
  }, []);

  const endDrag = useCallback(
    (e: MouseEvent) => {
      const wasPressed = isDraggingRef.current;
      cancelDrag();
      // A pan that ends where it began is still not a click.
      if (!wasPressed || isPanningRef.current) return false;
      return !movedPastClick(pressedAt.current, { x: e.clientX, y: e.clientY });
    },
    [cancelDrag],
  );

  return { transform, isDragging, startDrag, drag, endDrag, cancelDrag, keepInView };
}
