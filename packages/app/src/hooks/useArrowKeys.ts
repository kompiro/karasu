import {
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { controlAfter, type ControlRows } from "../keyboard/control-rows.js";

interface UseArrowKeysArgs {
  /** The layer the drawing is injected into. */
  layerRef: RefObject<HTMLElement | null>;
  /** The drawing. A new one brings controls that are all Tab stops of their own. */
  svg: string;
  rowsOf: (layer: Element) => ControlRows;
  /** The control in `layer` that stands for `control`, which a redraw has taken away. */
  counterpartOf: (control: Element, layer: Element) => Element | undefined;
}

/**
 * One Tab stop for a whole drawing, and the arrow keys between its controls (#4523).
 * Without it, the stops to go past the diagram grow with every card in it. The stop is
 * the control that had focus last, or the first one.
 */
export function useArrowKeys({ layerRef, svg, rowsOf, counterpartOf }: UseArrowKeysArgs) {
  const stop = useRef<Element | null>(null);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const controls = rowsOf(layer).flat();
    const before = stop.current;
    stop.current =
      (before && (layer.contains(before) ? before : counterpartOf(before, layer))) ??
      controls[0] ??
      null;
    for (const el of controls) el.setAttribute("tabindex", el === stop.current ? "0" : "-1");
    // `svg` is the trigger: the controls are the ones in the DOM it was injected into.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [svg, layerRef, rowsOf, counterpartOf]);

  /** The control of the drawing that `e` is on. */
  const controlOf = (e: FocusEvent | KeyboardEvent): Element | null => {
    const control = (e.target as Element).closest('[role="button"]');
    return control && layerRef.current?.contains(control) ? control : null;
  };
  /** Makes the control that took focus the stop, and returns it. */
  const takeStop = (e: FocusEvent): Element | null => {
    const control = controlOf(e);
    if (!control) return null;
    stop.current?.setAttribute("tabindex", "-1");
    control.setAttribute("tabindex", "0");
    stop.current = control;
    return control;
  };
  /** The control that `e` presses, with Enter or Space. An arrow key, Home or End moves focus. */
  const pressedBy = (e: KeyboardEvent): Element | null => {
    const control = controlOf(e);
    if (!control) return null;
    const isPress = e.key === "Enter" || e.key === " ";
    // With a modifier the others are the browser's, or go back and forward.
    if (!isPress && (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)) return null;
    const next = isPress ? control : controlAfter(rowsOf(layerRef.current!), control, e.key);
    if (!next) return null;
    // Space and the arrow keys would scroll too.
    e.preventDefault();
    if (isPress) return control;
    (next as SVGElement).focus();
    return null;
  };
  return { takeStop, pressedBy };
}
