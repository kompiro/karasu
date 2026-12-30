import { useEffect } from "react";

/** Where Esc belongs to the element that has focus (closing the editor's suggestions, say). */
const FIELDS = "input, textarea, select, [contenteditable], .monaco-editor";

/**
 * Esc in the preview pane (#3932): one press closes the pane's top surface, and only
 * that. `closeTop` closes it; null while the pane has none open. The one Esc listener
 * of the pane (`.claude/rules/app-layers.md`).
 */
export function usePaneEscape(closeTop: (() => void) | null): void {
  useEffect(() => {
    if (!closeTop) return;
    const onKey = (e: KeyboardEvent) => {
      // A held key is one press. A surface above the pane has already handled this
      // one when the default is prevented: it listens in the capture phase.
      if (e.key !== "Escape" || e.repeat || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest(FIELDS)) return;
      closeTop();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [closeTop]);
}
