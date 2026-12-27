import { useLayoutEffect, type RefObject } from "react";
import { keepReturnPlace, returnFocusTo } from "../keyboard/return-place.js";

/** A panel opened from the keyboard, and where focus goes when it closes. */
export interface PanelFocus {
  returnTo: Element | null;
}

/**
 * Moves focus into a panel opened from the keyboard, and back when it closes
 * (#3083). A layout effect, so that the cleanup still sees whether the panel
 * holds focus: a reader who has left it (to the editor) is not pulled back.
 */
export function usePanelFocus(
  ref: RefObject<HTMLElement | null>,
  focus: PanelFocus | undefined,
): void {
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    // A panel the pointer opened has no place of its own.
    keepReturnPlace(panel, focus?.returnTo ?? null);
    if (!focus) return;
    panel.focus();
    return () => {
      if (panel.contains(document.activeElement)) returnFocusTo(focus.returnTo);
    };
  }, [ref, focus]);
}
