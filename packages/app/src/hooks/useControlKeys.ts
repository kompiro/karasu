import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { CARD_BUTTONS } from "./useCardButton.js";
import { returnFocusTo } from "../keyboard/return-place.js";

interface UseControlKeysArgs {
  /** The layer the diagram is injected into. */
  svgRef: RefObject<HTMLElement | null>;
  svg: string;
  /** What a click on `control` does. */
  press: (control: Element) => void;
}

/** What a control acts on: the same on the button that stands for it after a redraw. */
const TARGET = ["data-expand-node", "data-collapse-group", "data-collapse-category"];

/**
 * Enter and Space on a control drawn in the diagram (`role="button"`), as a click on it
 * (#4495). SVG has no button of its own to do that.
 */
export function useControlKeys({ svgRef, svg, press }: UseControlKeysArgs) {
  /** The control whose press is about to redraw the diagram, and the reader's place with it. */
  const pressed = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const control = pressed.current;
    if (!control) return;
    pressed.current = null;
    const now = document.activeElement;
    // The reader has gone on meanwhile.
    if (now && now !== document.body) return;
    const name = TARGET.find((attribute) => control.hasAttribute(attribute));
    const again =
      name &&
      [...(svgRef.current?.querySelectorAll(`[${name}]`) ?? [])].find(
        (el) => el.getAttribute(name) === control.getAttribute(name),
      );
    returnFocusTo(again || null);
    // `svg` is the trigger: the control is looked for in the DOM it was injected into.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [svg, svgRef]);

  // A press can also replace this pane with another one (the Org view in Tree View).
  useEffect(
    () => () => {
      if (pressed.current && document.activeElement === document.body) returnFocusTo(null);
      pressed.current = null;
    },
    [],
  );

  return (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const control = (e.target as Element).closest('[role="button"]');
    if (!control || !svgRef.current?.contains(control)) return;
    // Space would scroll the page. A held key is one press.
    e.preventDefault();
    if (e.repeat) return;
    if (!CARD_BUTTONS.some((name) => control.hasAttribute(name))) pressed.current = control;
    press(control);
  };
}
