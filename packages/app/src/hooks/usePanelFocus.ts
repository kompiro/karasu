import { useLayoutEffect, type RefObject } from "react";
import { paletteOrigin } from "../keyboard/palette-origin.js";

/** The Outline row of the highlighted node, for a reader who was nowhere before the palette. */
const outlineRow = () => document.querySelector<HTMLElement>('.outline-item[aria-current="true"]');

/**
 * Moves focus into a panel opened from the keyboard, and back when it closes
 * (#3083). A layout effect, so that the cleanup still sees whether the panel
 * holds focus: a reader who has left it (to the editor) is not pulled back.
 */
export function usePanelFocus(ref: RefObject<HTMLElement | null>, takesFocus: boolean): void {
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!takesFocus || !panel) return;
    const before = document.activeElement;
    panel.focus();
    return () => {
      if (!panel.contains(document.activeElement)) return;
      const isPlace =
        before instanceof HTMLElement && before !== document.body && before.isConnected;
      (isPlace ? before : (paletteOrigin() ?? outlineRow()))?.focus();
    };
  }, [ref, takesFocus]);
}
