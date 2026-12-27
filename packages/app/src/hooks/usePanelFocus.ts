import { useLayoutEffect, type RefObject } from "react";
import { keepReturnPlace } from "../keyboard/return-place.js";

/**
 * Where the reader goes on when their own place is gone: the Outline row of the
 * highlighted node, or without the Outline the tab of the view on screen.
 */
const nextPlace = () =>
  document.querySelector<HTMLElement>('.outline-item[aria-current="true"]') ??
  document.querySelector<HTMLElement>('.diagram-tab-bar [role="tab"][aria-selected="true"]');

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
      if (!panel.contains(document.activeElement)) return;
      const goBack = () => {
        const { returnTo } = focus;
        const isPlace =
          returnTo instanceof HTMLElement && returnTo !== document.body && returnTo.isConnected;
        (isPlace ? returnTo : nextPlace())?.focus();
      };
      goBack();
      // What closes the panel can take that place away too, as a move to another view does.
      queueMicrotask(() => {
        if (document.activeElement === document.body) goBack();
      });
    };
  }, [ref, focus]);
}
