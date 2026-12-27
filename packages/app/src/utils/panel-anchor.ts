const PANEL_WIDTH = 360;
const GAP = 8;
/** What stays visible of a panel whose card is below the pane: its header. */
const HEADER_HEIGHT = 48;

/**
 * Where a detail panel for `target` goes in `container`: right of it, or left
 * near the right edge. Kept inside the pane, because a node chosen from the
 * keyboard may be zoomed or panned off screen (#3083).
 */
export function panelAnchor(
  target: Element,
  container: Element,
): { anchorX: number; anchorY: number } {
  const rect = target.getBoundingClientRect();
  const pane = container.getBoundingClientRect();
  const right = rect.right - pane.left + GAP;
  const left = rect.left - pane.left - PANEL_WIDTH - GAP;
  const x = right + PANEL_WIDTH > pane.width ? left : right;
  return {
    anchorX: Math.max(GAP, Math.min(x, pane.width - PANEL_WIDTH - GAP)),
    anchorY: Math.max(0, Math.min(rect.top - pane.top, pane.height - HEADER_HEIGHT)),
  };
}
