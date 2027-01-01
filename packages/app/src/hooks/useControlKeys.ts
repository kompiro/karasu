import {
  useEffect,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { cardKeyOf } from "../components/focus-canvas/edge-selectors.js";
import { CARD_BUTTONS } from "./useCardButton.js";
import { diagramRows, twinOf } from "../keyboard/control-rows.js";
import { LISTED_LABEL, listedTwinOf } from "../utils/edge-detail.js";
import { returnFocusTo } from "../keyboard/return-place.js";
import { useArrowKeys } from "./useArrowKeys.js";

interface UseControlKeysArgs {
  /** The layer the diagram is injected into. */
  svgRef: RefObject<HTMLElement | null>;
  svg: string;
  /** What a click on `control` does. */
  press: (control: Element) => void;
  /** Pans the diagram until `control` can be seen. */
  keepInView: (control: Element) => void;
}

/**
 * What a ⊕/⊖ acts on: the same on the one that stands for it after a redraw. The id of a
 * service counts only where it has no path (a ghost).
 */
const TOGGLES = [
  "data-expand-path",
  "data-expand-node",
  "data-collapse-group",
  "data-collapse-category",
];
/** What a control of a card is. The card says which one of its kind. */
const ON_CARD = [...CARD_BUTTONS, "data-deploy-button", "data-team-button"];

/** The control in `layer` that stands for `control` after a redraw. */
function counterpartOf(control: Element, layer: Element | null): Element | undefined {
  if (control.matches(LISTED_LABEL)) return listedTwinOf(control, layer);
  const cardOf = (el: Element) => {
    const card = el.closest("[data-node-id]");
    // Expanding a service can change the key of a card, not its path. A ghost has no path.
    return card && (card.getAttribute("data-node-path") ?? cardKeyOf(card));
  };
  const toggle = TOGGLES.find((name) => control.hasAttribute(name));
  const name = toggle ?? ON_CARD.find((attribute) => control.hasAttribute(attribute));
  if (!name) return undefined;
  // Each system has a ⊖ of its own for the same team or category.
  return twinOf(control, layer, (drawing) =>
    [...drawing.querySelectorAll(`[${name}]`)].filter(
      (el) =>
        el.getAttribute(name) === control.getAttribute(name) &&
        (toggle !== undefined || cardOf(el) === cardOf(control)),
    ),
  );
}

/**
 * Enter and Space on a control drawn in the diagram (`role="button"`), as a click on it
 * (#4495), and the arrow keys from one to the next (#4523). SVG has no button of its own
 * to do that.
 */
export function useControlKeys({ svgRef, svg, press, keepInView }: UseControlKeysArgs) {
  // Before the effect below, which hands focus to a control of the new drawing.
  const arrows = useArrowKeys({
    layerRef: svgRef,
    svg,
    rowsOf: diagramRows,
    counterpartOf,
  });
  /**
   * The control whose press is about to redraw the diagram, and the reader's place with
   * it. First the control they have gone on to since, if any.
   */
  const places = useRef<Element[]>([]);
  useLayoutEffect(() => {
    const before = places.current;
    if (before.length === 0) return;
    places.current = [];
    const now = document.activeElement;
    // The reader has gone on to something that the redraw left alone.
    if (now && now !== document.body) return;
    returnFocusTo(before.map((el) => counterpartOf(el, svgRef.current)).find(Boolean));
    // `svg` is the trigger: the control is looked for in the DOM it was injected into.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [svg, svgRef]);

  // A press can also replace this pane with another one (the Org view in Tree View).
  useEffect(
    () => () => {
      if (places.current.length > 0 && document.activeElement === document.body) {
        returnFocusTo(null);
      }
      places.current = [];
    },
    [],
  );

  /** What had focus when the reader went to another window, which gives it back later. */
  const leftWindowOn = useRef<Element | null>(null);
  const onBlur = (e: FocusEvent) => {
    leftWindowOn.current = document.activeElement === e.target ? e.target : null;
  };
  const onFocus = (e: FocusEvent) => {
    const isBack = leftWindowOn.current === e.target;
    leftWindowOn.current = null;
    const control = places.current.at(-1);
    if (control) places.current = [e.target, control];
    const taken = arrows.takeStop(e);
    // Not for the pointer: what it pressed is in sight, and must not move under it. Nor for
    // a window come back to: the reader may have zoomed away from the control since.
    if (!isBack && taken?.matches(":focus-visible")) keepInView(taken);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const control = arrows.pressedBy(e);
    // A held key is one press.
    if (!control || e.repeat) return;
    // These open a panel, and the diagram stays as it is.
    const opensPanel = [LISTED_LABEL, ...CARD_BUTTONS.map((name) => `[${name}]`)].join(", ");
    if (!control.matches(opensPanel)) places.current = [control];
    press(control);
  };
  return { onFocus, onBlur, onKeyDown };
}
