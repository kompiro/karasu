/** The widest a detail panel gets. One with little text is narrower. */
const PANEL_MAX_WIDTH = 360;
/** The narrowest it is squeezed to before it moves over its card. */
const PANEL_MIN_WIDTH = 200;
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
 * Where a detail panel for `target` goes in `container`: right of it, or left when the
 * right has no room for a wide panel and less room than the left, or hardly any. Kept
 * inside the pane, because a node chosen from the keyboard may be zoomed or panned off
 * screen (#3083).
 */
export function panelAnchor(target: Element, container: Element): PanelAnchor {
  const rect = target.getBoundingClientRect();
  const pane = container.getBoundingClientRect();
  const start = Math.max(GAP, rect.right - pane.left + GAP);
  const end = Math.min(rect.left - pane.left, pane.width) - GAP;
  const roomOnRight = pane.width - GAP - start;
  const endsAtAnchor =
    roomOnRight < PANEL_MIN_WIDTH || (roomOnRight < PANEL_MAX_WIDTH && end - GAP >= roomOnRight);
  return {
    anchorX: endsAtAnchor ? end : start,
    anchorY: Math.max(0, Math.min(rect.top - pane.top, pane.height - HEADER_HEIGHT)),
    endsAtAnchor,
  };
}

/**
 * The style that puts a panel at its anchor, from the left edge of the pane. The percentages
 * keep it inside the pane when that gets narrower: all but the one in the translation, which
 * is the panel's own width, are of the pane.
 */
export function panelPosition({
  anchorX,
  endsAtAnchor,
}: Pick<PanelAnchor, "anchorX" | "endsAtAnchor">) {
  if (!endsAtAnchor) {
    const start = `max(${GAP}px, min(${anchorX}px, 100% - ${PANEL_MIN_WIDTH + GAP}px))`;
    return { maxWidth: `min(${PANEL_MAX_WIDTH}px, 100% - ${start} - ${GAP}px)`, marginLeft: start };
  }
  return {
    maxWidth: `min(${PANEL_MAX_WIDTH}px, 100% - ${2 * GAP}px, ${Math.max(PANEL_MIN_WIDTH, anchorX - GAP)}px)`,
    marginLeft: `min(0px, 100% - ${anchorX + GAP}px)`,
    transform: `translateX(max(${GAP}px, ${anchorX}px - 100%))`,
  };
}
