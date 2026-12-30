import { useEffect } from "react";

/** What stands above the tree's menu: an open dialog, menu or tooltip of Radix. */
const ABOVE = ':is([role="dialog"], [role="menu"])[data-state="open"], [role="tooltip"]';

/**
 * Closes the file tree's context menu on Esc and on a click or right-click outside it
 * (#3932). In the capture phase, as Radix does: a surface that stops its own events
 * (the focus canvas) still closes the menu, and the preview sees that this Esc is used.
 */
export function useDismissMenu(isOpen: boolean, close: () => void): void {
  useEffect(() => {
    if (!isOpen) return;
    const onPress = (e: MouseEvent) => {
      if (!(e.target instanceof Element && e.target.closest(".context-menu"))) close();
    };
    const onKey = (e: KeyboardEvent) => {
      // What the keyboard opened since (the command palette, a toolbar menu) is above, and closes first.
      if (e.key !== "Escape" || document.querySelector(ABOVE)) return;
      e.preventDefault();
      close();
    };
    document.addEventListener("click", onPress, true);
    document.addEventListener("contextmenu", onPress, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("click", onPress, true);
      document.removeEventListener("contextmenu", onPress, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [isOpen, close]);
}
