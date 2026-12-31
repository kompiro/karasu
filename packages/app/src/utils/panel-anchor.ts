/** The widest a detail panel gets. One with little text is narrower. */
const PANEL_MAX_WIDTH = 360;
const GAP = 8;
/** What stays visible of a panel whose card is below the pane: its header. */
const HEADER_HEIGHT = 48;

export interface PanelAnchor {
  /** Where the panel starts; where it ends when `endsAtAnchor`. From the pane's left edge. */
  anchorX: number;
  anchorY: number;
  /** The panel stands left of its card, so how far left it starts depends on its width (#4494). */
  endsAtAnchor?: boolean;
}

/**
 * Where a detail panel for `target` goes in `container`: right of it, or left
 * near the right edge. Kept inside the pane, because a node chosen from the
 * keyboard may be zoomed or panned off screen (#3083).
 */
export function panelAnchor(target: Element, container: Element): PanelAnchor {
  const rect = target.getBoundingClientRect();
  const pane = container.getBoundingClientRect();
  const right = rect.right - pane.left + GAP;
  const endsAtAnchor = right + PANEL_MAX_WIDTH > pane.width;
  return {
    anchorX: endsAtAnchor
      ? Math.min(rect.left - pane.left, pane.width) - GAP
      : Math.max(GAP, right),
    anchorY: Math.max(0, Math.min(rect.top - pane.top, pane.height - HEADER_HEIGHT)),
    endsAtAnchor,
  };
}

/**
 * The style that puts a panel at its anchor. It stays `GAP` inside the pane, also when the
 * pane got narrower since: `100cqi` is the width of the pane for a panel over the focus
 * canvas, whose layer is a size container (`.canvas-panel-layer`).
 */
export function panelPosition({
  anchorX,
  endsAtAnchor,
}: Pick<PanelAnchor, "anchorX" | "endsAtAnchor">) {
  const paneEnd = `100cqi - ${GAP}px`;
  const start = endsAtAnchor
    ? `min(${anchorX}px, ${paneEnd}) - 100%`
    : `min(${anchorX}px, ${paneEnd} - 100%)`;
  return {
    left: 0,
    maxWidth: `min(${PANEL_MAX_WIDTH}px, 100% - ${2 * GAP}px)`,
    // In a translation, 100% is the panel's own width.
    transform: `translateX(max(${GAP}px, ${start}))`,
  };
}
