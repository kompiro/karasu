import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from "react";
import { parseNodePathRefId } from "@karasu-tools/core";
import { Button } from "@/components/ui/button";
import { InjectedHtml } from "../InjectedHtml.js";
import { useTranslation } from "../../i18n/index.js";
import { useArrowKeys } from "../../hooks/useArrowKeys.js";
import { canvasRows, twinOf } from "../../keyboard/control-rows.js";
import { keepReturnPlace, returnFocusTo, returnPlaceOf } from "../../keyboard/return-place.js";
import { buildFocusCanvas } from "./build.js";
import type { Focus, FocusEdge, FocusSource } from "./focus-types.js";
import { useCanvasScale } from "./use-canvas-scale.js";

/** Text on the canvas that a press selects instead of panning: edge labels and what the cards say. */
const SELECTABLE = ".focus-canvas__label, .focus-canvas__card text";

/** What a control of the canvas is, whatever the drawing it is on. */
const IDENTITY = [
  "data-focus-node",
  "data-focus-drill",
  "data-focus-from",
  "data-focus-to",
  "data-focus-info",
];
/**
 * What tells equals apart, the best match first: a neighbour can stand in both columns,
 * and two edges can join one pair. The copy or the label may be gone from the new drawing.
 */
const MATCHES = [["data-focus-side", "aria-label"], ["data-focus-side"], []].map((names) => [
  ...IDENTITY,
  ...names,
]);
function counterpartOf(control: Element, layer: Element): Element | undefined {
  const sameIn = (drawing: Element, names: string[]) =>
    canvasRows(drawing)
      .flat()
      .filter((el) => names.every((name) => el.getAttribute(name) === control.getAttribute(name)));
  // The ⓘ of a line is known by its label too, which an edit may have changed.
  const ofLine = control.hasAttribute("data-focus-line") ? [["data-focus-line"]] : [];
  const names = [...MATCHES, ...ofLine].find((match) => sameIn(layer, match).length > 0);
  return names && twinOf(control, layer, (drawing) => sameIn(drawing, names));
}

/** Movement under which a press is a click, as on the main canvas (`PreviewPane`). */
const CLICK_THRESHOLD = 3;

interface CanvasDetails {
  /** Whether the card has details to open. An edge has those in its `details`. */
  has: (card: Element) => boolean;
  /** Opens them from `info`, the ⓘ of the card's copy. `byKey` when a key pressed it. */
  open: (card: Element, info: Element, byKey: boolean) => void;
  /** Opens those of an edge from `info`, the ⓘ of its line. */
  openEdge: (edge: FocusEdge, info: Element, byKey: boolean) => void;
  /** Closes the panel over the canvas; null while there is none. A click on the drawing or the backdrop does only that. */
  close: (() => void) | null;
}

export interface FocusCanvasProps {
  source: FocusSource;
  /** Changes when the canvas opens and with each move or Back, and not when an edit redraws the canvas. */
  step: number;
  /** Whether there is a canvas for Back to show. */
  canGoBack: boolean;
  /** What the canvas shows, by the card keys of `source`. */
  focus: Focus;
  /** Show `focus` next, keeping the trail for Back. */
  onNavigate: (focus: Focus) => void;
  onBack: () => void;
  onClose: () => void;
  /** Open the level at `path` on the main canvas, after `onClose`. Unset, no card offers it. */
  onDrillDown?: (path: string[]) => void;
  /** The details of a card's node, which open over the canvas. */
  details: CanvasDetails;
  /**
   * Where the reader was, when a command of the palette opened the canvas: what
   * has focus at mount is the palette's own input then.
   */
  from?: Element | null;
}

// A press on the overlay is not a press on the diagram under it: it must not
// start a pan, open a panel or a context menu, or drill down.
const stop = (e: MouseEvent) => e.stopPropagation();

/**
 * The focus canvas (#3031): one edge, or one node with its neighbours, drawn
 * over the preview with every label in full. Not modal: it covers the preview
 * pane only, so the editor stays usable, and it is rebuilt from each new
 * diagram (`source`).
 */
export function FocusCanvas({
  source,
  step,
  canGoBack,
  focus,
  onNavigate,
  onBack,
  onClose,
  onDrillDown,
  details,
  from = null,
}: FocusCanvasProps) {
  const { t } = useTranslation();
  const bodyRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const smallerRef = useRef<HTMLButtonElement>(null);
  const largerRef = useRef<HTMLButtonElement>(null);
  // An edit redraws the canvas without a move: the card or lane that had
  // focus is replaced with the drawing. Keep focus in the canvas then, but
  // only if it was there: an edit typed in the editor keeps the editor's.
  const focusInDrawing = useRef(false);
  /** Focus the panel itself: no card or lane of the drawing has focus after. */
  const focusPanel = useCallback(() => {
    focusInDrawing.current = false;
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  // Keyboard focus (#3057): the canvas takes it when it opens and after every
  // move (a card or lane that was pressed is gone with the drawing it was in),
  // and hands it back to whatever had it before when the canvas closes.
  const openedFrom = useRef(from);
  useEffect(() => {
    const origin = openedFrom.current;
    const place = returnPlaceOf(origin ?? document.activeElement);
    const canvas = panelRef.current;
    if (canvas) keepReturnPlace(canvas, place);
    return () => {
      // Focus that has gone elsewhere (to the editor, or to a detail panel the
      // keyboard opened over this canvas, #3083) stays there.
      const now = document.activeElement;
      if (now && now !== document.body && !canvas?.contains(now)) return;
      // Opened with the pointer, nothing may have had focus: none is given then.
      if (origin || (place && place !== document.body)) returnFocusTo(place);
    };
  }, []);
  useEffect(() => {
    focusPanel();
    // `step` is a trigger, not a value this body reads: each move replaces
    // the drawing, and the control that had focus with it.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [step, focusPanel]);
  // An edit can take the earlier canvases away, and the Back button with them.
  const focusOnBack = useRef(false);
  useEffect(() => {
    if (canGoBack || !focusOnBack.current) return;
    focusOnBack.current = false;
    if (document.activeElement === document.body) focusPanel();
  }, [canGoBack, focusPanel]);
  // Drag to move the view, as on the main canvas: a press anywhere in the
  // canvas starts a pan, and one that moved past the threshold is not a click
  // on whatever card or line it ended over.
  const pan = useRef<{
    /** Where the drag is counted from: the pointer, and the scroll at that moment. */
    x: number;
    y: number;
    left: number;
    top: number;
    /** Where the pointer is now. */
    at: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  // Whether the press that ends in a click began on the backdrop. A drag that
  // starts in the canvas and ends on the backdrop also clicks the backdrop
  // (the click goes to the two targets' common ancestor); that is a pan, not
  // a request to close.
  const pressedBackdrop = useRef(false);
  const [panning, setPanning] = useState(false);

  useEffect(() => {
    if (!panning) return;
    const onMove = (e: globalThis.MouseEvent) => {
      const body = bodyRef.current;
      const start = pan.current;
      if (!body || !start) return;
      start.at = { x: e.clientX, y: e.clientY };
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.abs(dx) > CLICK_THRESHOLD || Math.abs(dy) > CLICK_THRESHOLD) start.moved = true;
      if (!start.moved) return;
      body.scrollLeft = start.left - dx;
      body.scrollTop = start.top - dy;
    };
    const onUp = () => {
      suppressClick.current = pan.current?.moved ?? false;
      pan.current = null;
      setPanning(false);
    };
    // Capture phase: the overlay stops a release inside it from bubbling (so
    // the diagram underneath never sees it), which would also keep it from a
    // bubbling listener here and leave the pan running after the button is up.
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("mouseup", onUp, true);
    return () => {
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mouseup", onUp, true);
    };
  }, [panning]);

  const onBodyMouseDown = (e: MouseEvent) => {
    if (e.button !== 0 || !bodyRef.current) return;
    // Left over from a drag that ended outside the drawing: its click did not reach `onBodyClick`.
    suppressClick.current = false;
    // A press on text (a label, or what a card says) is for selecting it: the
    // browser's selection, not a pan. Panning starts from anywhere else.
    if ((e.target as Element).closest(SELECTABLE)) return;
    e.preventDefault(); // no text selection while dragging
    // Nor does the browser drop an earlier one then, which `onBodyClick` would
    // take for the end of a selection, and do nothing.
    window.getSelection()?.removeAllRanges();
    pan.current = {
      x: e.clientX,
      y: e.clientY,
      left: bodyRef.current.scrollLeft,
      top: bodyRef.current.scrollTop,
      at: { x: e.clientX, y: e.clientY },
      moved: false,
    };
    setPanning(true);
  };

  // One layout, whatever the pane's width: the pane changes the scale it is
  // shown at (below), and never rearranges the picture.
  const drillLabel = onDrillDown ? t("focusCanvas.drillDown") : null;
  const hasDetails = details.has;
  const drawing = useMemo(() => {
    const info = { has: hasDetails, name: (name: string) => t("focusCanvas.details", { name }) };
    return buildFocusCanvas(source, focus, { drillLabel, info });
  }, [source, focus, drillLabel, hasDetails, t]);
  // The string, not an object: `InjectedHtml` replaces the DOM exactly when it
  // changes, so the effects below that act on the drawing key on it too.
  const svg = drawing.svg;
  const { scale, isZoomed, canShrink, canEnlarge, ...shown } = useCanvasScale({
    overlayRef,
    panelRef,
    bodyRef,
    drawing,
    step,
  });

  // At an end of the range a button is disabled, and would take the keyboard's place with it.
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (!canShrink && active === smallerRef.current) largerRef.current?.focus();
    if (!canEnlarge && active === largerRef.current) smallerRef.current?.focus();
  }, [canShrink, canEnlarge]);
  // A zoom in the middle of a drag moves the view: the drag goes on from there.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const start = pan.current;
    if (!body || !start) return;
    Object.assign(start, start.at, { left: body.scrollLeft, top: body.scrollTop });
    // `scale` is a trigger, not a value this body reads.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [scale]);

  useEffect(() => {
    const active = document.activeElement;
    if (focusInDrawing.current && !(active && bodyRef.current?.contains(active))) focusPanel();
    // `svg` is a trigger, not a value this body reads: a new drawing
    // replaces the control that had focus.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [svg, focusPanel]);

  // A canvas larger than the panel opens on what it is about: the node, or the
  // middle of the pair (where the labels are). Both axes, so a narrow pane
  // shows the subject first and scrolls to the rest.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    // A reader who zoomed is looking at a part of their choice: an edit leaves it there.
    if (!body || isZoomed) return;
    const centre =
      focus.kind === "node"
        ? body.querySelector(`[data-focus-node="${CSS.escape(focus.id)}"]`)
        : body.querySelector(".focus-canvas__svg");
    if (!centre) return;
    const target = centre.getBoundingClientRect();
    const view = body.getBoundingClientRect();
    body.scrollLeft += target.left - view.left - (view.width - target.width) / 2;
    body.scrollTop += target.top - view.top - (view.height - target.height) / 2;
    // The rest are triggers, not values this body reads: a new drawing replaces
    // the body's content and a new scale its size, so the scroll has to be set again.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [svg, focus, step, isZoomed, scale, shown.fittedTo]);

  const name = (id: string) => source.cards.get(id)?.name ?? id;
  const title = focus.kind === "edge" ? `${name(focus.from)} → ${name(focus.to)}` : name(focus.id);

  /** What a press on `target` does: open the details of its card or line, or the level of its card, or move to its card's node or its lane's pair. */
  const activate = (target: Element, byKey: boolean) => {
    const info = target.closest("[data-focus-info]");
    if (info) {
      const edge = source.edges[Number(info.getAttribute("data-focus-edge") ?? -1)];
      const card = source.cards.get(info.getAttribute("data-focus-info") ?? "")?.info?.card;
      // The press leaves focus where it was: in the editor, Esc would not reach the panel.
      if (!panelRef.current?.contains(document.activeElement)) focusPanel();
      if (edge) details.openEdge(edge, info, byKey);
      else if (card) details.open(card, info, byKey);
      return;
    }
    const drill = target.closest("[data-focus-drill]")?.getAttribute("data-focus-drill");
    if (drill) {
      const level = source.cards.get(drill)?.drill?.path;
      if (!level || !onDrillDown) return;
      // The canvas is about the level it was opened on, so it does not stay for the next.
      onClose();
      onDrillDown(parseNodePathRefId(level));
      return;
    }
    const card = target.closest("[data-focus-node]")?.getAttribute("data-focus-node");
    if (card) {
      if (!(focus.kind === "node" && focus.id === card)) onNavigate({ kind: "node", id: card });
      return;
    }
    const lane = target.closest("[data-focus-from]");
    if (lane && focus.kind === "node") {
      onNavigate({
        kind: "edge",
        from: lane.getAttribute("data-focus-from") ?? "",
        to: lane.getAttribute("data-focus-to") ?? "",
      });
    }
  };

  const onBodyClick = (e: MouseEvent) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    // The end of a text selection is not a click on the card or lane under it.
    if (window.getSelection()?.toString()) return;
    if (details.close) return details.close();
    activate(e.target as Element, false);
  };

  // Enter and Space press a control, as a click does (#3057); the arrow keys go to the next.
  const arrows = useArrowKeys({ layerRef: bodyRef, svg, rowsOf: canvasRows, counterpartOf });
  const onBodyKeyDown = (e: ReactKeyboardEvent) => {
    const control = arrows.pressedBy(e);
    if (control) activate(control, true);
  };

  return (
    <div
      ref={overlayRef}
      className="focus-canvas"
      // The pane's wheel zoom is a native listener; this is how a subtree that
      // scrolls on its own opts out of it (#1537).
      data-wheel-zoom-ignore=""
      onMouseDown={(e) => {
        stop(e);
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onMouseUp={stop}
      onDoubleClick={stop}
      onContextMenu={stop}
      onClick={(e) => {
        stop(e);
        if (e.target === e.currentTarget && pressedBackdrop.current) (details.close ?? onClose)();
      }}
    >
      <div
        ref={panelRef}
        className="focus-canvas__panel"
        tabIndex={-1}
        role="region"
        aria-label={t("focusCanvas.region")}
        data-focus={focus.kind}
        data-widened={shown.isWidened ? "" : undefined}
      >
        <div className="focus-canvas__bar">
          {canGoBack && (
            <Button
              className="focus-canvas__back"
              onClick={onBack}
              onFocus={() => {
                focusOnBack.current = true;
              }}
              onBlur={(e) => {
                // As in the drawing below: a removed button blurs toward nothing.
                if (e.relatedTarget) focusOnBack.current = false;
              }}
            >
              {t("focusCanvas.back")}
            </Button>
          )}
          <span className="focus-canvas__title">{title}</span>
          {focus.kind === "node" && (
            <span className="focus-canvas__count">
              {t("focusCanvas.counts", { incoming: drawing.incoming, outgoing: drawing.outgoing })}
            </span>
          )}
          <div className="focus-canvas__actions">
            <Button ref={smallerRef} disabled={!canShrink} onClick={() => shown.stepBy("out")}>
              {t("focusCanvas.smaller")}
            </Button>
            <Button ref={largerRef} disabled={!canEnlarge} onClick={() => shown.stepBy("in")}>
              {t("focusCanvas.larger")}
            </Button>
            <Button className="focus-canvas__close" onClick={onClose}>
              {t("focusCanvas.close")}
            </Button>
          </div>
        </div>
        <InjectedHtml
          ref={bodyRef}
          className="focus-canvas__body"
          role="group"
          aria-label={t("focusCanvas.controls")}
          // The drawing's own colour, for the room beside one that is narrower than the panel.
          style={{ ...shown.sizeStyle, backgroundColor: source.background ?? undefined }}
          data-panning={panning ? "" : undefined}
          onMouseDown={onBodyMouseDown}
          onClick={onBodyClick}
          onKeyDown={onBodyKeyDown}
          onFocus={(e) => {
            arrows.takeStop(e);
            focusInDrawing.current = true;
          }}
          onBlur={(e) => {
            // A blur toward somewhere else is a real move. A control removed
            // by a redraw blurs (if at all) toward nothing.
            if (e.relatedTarget && !bodyRef.current?.contains(e.relatedTarget)) {
              focusInDrawing.current = false;
            }
          }}
          html={svg}
        />
      </div>
    </div>
  );
}
