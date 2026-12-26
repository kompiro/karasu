import { useLayoutEffect, type RefObject } from "react";

/** The Outline row of the highlighted node, when the reader's own place is gone. */
const outlineRow = () => document.querySelector<HTMLElement>('.outline-item[aria-current="true"]');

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
    if (!focus || !panel) return;
    panel.focus();
    return () => {
      if (!panel.contains(document.activeElement)) return;
      const { returnTo } = focus;
      const isPlace =
        returnTo instanceof HTMLElement && returnTo !== document.body && returnTo.isConnected;
      (isPlace ? returnTo : outlineRow())?.focus();
    };
  }, [ref, focus]);
}
