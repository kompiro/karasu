import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { keepReturnPlace, returnFocusTo } from "../keyboard/return-place.js";

/** A panel opened from the keyboard, or from the focus canvas, and where focus goes when it closes. */
export interface PanelFocus {
  /** The pointer opened it: focus is not moved in, and goes back only if the reader has put it there. */
  byPointer?: boolean;
  returnTo: Element | null;
  /** Gives focus to a nearer place than `returnTo`; `false` when it is gone. */
  giveBack?: () => boolean;
}

/**
 * Moves focus into a panel opened from the keyboard, and back when it closes
 * (#3083). A reader who has left it (to the editor) is not pulled back.
 */
export function usePanelFocus(
  ref: RefObject<HTMLElement | null>,
  focus: PanelFocus | undefined,
): void {
  const held = useRef(false);
  // A layout effect, so that the cleanup still sees whether the panel holds focus.
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    // A panel the pointer opened has no place of its own.
    keepReturnPlace(panel, focus?.returnTo ?? null);
    if (!focus) return;
    if (!focus.byPointer) panel.focus();
    return () => {
      held.current = panel.contains(document.activeElement);
    };
  }, [ref, focus]);
  // The place is looked for once the page is as it will be: what closed the panel may
  // have redrawn or closed the focus canvas under it as well (#3932).
  useEffect(() => {
    const panel = ref.current;
    if (!focus) return;
    return () => {
      const now = document.activeElement;
      if (!held.current || (now && now !== document.body && !panel?.contains(now))) return;
      if (!focus.giveBack?.()) returnFocusTo(focus.returnTo);
    };
  }, [ref, focus]);
}
