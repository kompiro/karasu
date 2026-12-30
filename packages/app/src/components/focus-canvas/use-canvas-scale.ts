import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import type { Size } from "../../utils/pane-transform.js";
import { openingScale, scaleRange, stepScale, wheelScale, type Room } from "./scale.js";

interface CanvasScaleOptions {
  /** The overlay over the pane. The panel inside shrinks to its drawing, so this is what is measured. */
  overlayRef: RefObject<HTMLElement | null>;
  panelRef: RefObject<HTMLElement | null>;
  /** The part of the panel that scrolls, with the drawing in it. */
  bodyRef: RefObject<HTMLElement | null>;
  drawing: Size;
  /** Changes with each canvas shown, and not when an edit redraws it. */
  step: number;
}

/** A point of the drawing, as a share of its size, and where on the screen it stays. */
interface Anchor {
  x: number;
  y: number;
  /** Null for the middle of the panel, which a panel made wider moves. */
  at: { x: number; y: number } | null;
}

const middleOf = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

function roomIn(overlay: HTMLElement, panel: HTMLElement, body: HTMLElement): Room {
  // Computed styles and rects, not `offsetWidth` and `clientWidth`: those round, and
  // a drawing a fraction of a pixel too wide has a scrollbar. A pane beside the
  // editor can have a fraction in its width, and a border has one at 125% zoom.
  const pad = getComputedStyle(overlay);
  const border = getComputedStyle(panel);
  const px = (value: string) => Number.parseFloat(value) || 0;
  const outer = overlay.getBoundingClientRect();
  const width = outer.width - px(pad.paddingLeft) - px(pad.paddingRight);
  const height = outer.height - px(pad.paddingTop) - px(pad.paddingBottom);
  const borders = {
    x: px(border.borderLeftWidth) + px(border.borderRightWidth),
    y: px(border.borderTopWidth) + px(border.borderBottomWidth),
  };
  // The body scrolls only for some drawings, and its scrollbar has the app's own style.
  const overflow = body.style.overflowY;
  body.style.overflowY = "scroll";
  const taken = body.offsetWidth - body.clientWidth;
  body.style.overflowY = overflow;
  return {
    width: Math.floor(width - borders.x),
    height: Math.floor(height - borders.y - (body.offsetTop - panel.clientTop - panel.offsetTop)),
    // Its width is known only rounded, so a pixel more.
    scrollbar: taken > 0 ? taken + 1 : 0,
  };
}

const sameRoom = (a: Room | null, b: Room) =>
  a !== null && a.width === b.width && a.height === b.height && a.scrollbar === b.scrollbar;

/**
 * The scale the drawing is shown at (#3181): fitted to the pane's width until
 * the reader zooms, and then the reader's until they move to another canvas.
 */
export function useCanvasScale({
  overlayRef,
  panelRef,
  bodyRef,
  drawing,
  step,
}: CanvasScaleOptions) {
  const [room, setRoom] = useState<Room | null>(null);
  // By the canvas it was chosen on, so a move forgets it.
  const [zoom, setZoom] = useState<{ step: number; scale: number } | null>(null);
  // Not forgotten on a move: a panel that shrank again would move the buttons.
  const [isWidened, setIsWidened] = useState(false);

  const isZoomed = zoom !== null && zoom.step === step;
  const scale = isZoomed ? zoom.scale : openingScale(drawing, room);
  const range = scaleRange(drawing, room);

  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    const panel = panelRef.current;
    const body = bodyRef.current;
    if (!overlay || !panel || !body) return;
    const measure = () => {
      const now = roomIn(overlay, panel, body);
      setRoom((before) => (sameRoom(before, now) ? before : now));
    };
    measure();
    // jsdom has no ResizeObserver, and lays nothing out to resize.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(overlay);
    // The next canvas's title can make the bar taller, which takes from the body.
    observer.observe(body);
    return () => observer.disconnect();
  }, [overlayRef, panelRef, bodyRef]);

  const anchor = useRef<Anchor | null>(null);
  /** Shows the drawing at `next`, keeping the point at `at` (the middle of the panel, when null) where it is. */
  const zoomTo = (next: number, at: Anchor["at"]) => {
    const body = bodyRef.current;
    const svg = body?.querySelector(".focus-canvas__svg");
    if (next === scale || !body || !svg) return;
    const point = at ?? middleOf(body);
    const drawn = svg.getBoundingClientRect();
    anchor.current = {
      x: (point.x - drawn.left) / (drawn.width || 1),
      y: (point.y - drawn.top) / (drawn.height || 1),
      at,
    };
    setZoom({ step, scale: next });
    setIsWidened(true);
  };
  useLayoutEffect(() => {
    const kept = anchor.current;
    anchor.current = null;
    const body = bodyRef.current;
    const svg = body?.querySelector(".focus-canvas__svg");
    if (!kept || !body || !svg) return;
    const point = kept.at ?? middleOf(body);
    const drawn = svg.getBoundingClientRect();
    body.scrollLeft += drawn.left + kept.x * drawn.width - point.x;
    body.scrollTop += drawn.top + kept.y * drawn.height - point.y;
    // `scale` is a trigger: the size is read from the drawing it was applied to.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [scale, bodyRef]);

  // The listener stays for as long as the canvas is open, and reads the scale of the last render.
  const onWheel = useRef<(e: WheelEvent) => void>(() => {});
  useLayoutEffect(() => {
    onWheel.current = (e) => {
      // Without the key the wheel scrolls the panel, as it always has.
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault(); // the browser would zoom the page
      if (!bodyRef.current?.contains(e.target as Node | null)) return;
      const lines = e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 16;
      zoomTo(wheelScale(scale, e.deltaY * lines, range), { x: e.clientX, y: e.clientY });
    };
  });
  // Native and non-passive: React's `onWheel` cannot stop the page zoom (TPL-1537).
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const listener = (e: WheelEvent) => onWheel.current(e);
    overlay.addEventListener("wheel", listener, { passive: false });
    return () => overlay.removeEventListener("wheel", listener);
  }, [overlayRef]);

  const stepBy = (direction: "in" | "out") => {
    const next = stepScale(scale, direction, range);
    zoomTo(next, null);
  };

  return {
    scale,
    isZoomed,
    isWidened,
    /** The width the drawing was fitted to. */
    fittedTo: room?.width ?? null,
    canShrink: scale > range.min,
    canEnlarge: scale < range.max,
    stepBy,
    /** For the element around the `<svg>`: the drawing itself is the same at any scale (ADR-3022). */
    sizeStyle: {
      "--focus-canvas-width": `${drawing.width * scale}px`,
      "--focus-canvas-height": `${drawing.height * scale}px`,
    } as CSSProperties,
  };
}
