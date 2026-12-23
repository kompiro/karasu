/** Card sizes and grid placement of the org view, in shape mode and in icon mode. */

// Shape mode constants
export const CARD_WIDTH = 220;
export const CARD_HEIGHT = 120;
export const CARD_GAP = 20;
export const CARDS_PER_ROW = 3;
export const PADDING = 40;
export const HEADER_HEIGHT = 36;

// Icon mode constants
export const ICON_CARD_WIDTH = 160;
export const ICON_TITLE_HEIGHT = 28;
export const ICON_CARD_HEIGHT_SHORT = 56;
export const ICON_CARD_HEIGHT_LONG = 100;
export const ICON_LABEL_MAX_WIDTH = 116; // effective text budget = 116 - 7.5(ellipsis) = 108.5px

export function iconCardHeight(hasDesc: boolean): number {
  return hasDesc ? ICON_CARD_HEIGHT_LONG : ICON_CARD_HEIGHT_SHORT;
}

export function iconGridLayout(heights: number[]): {
  positions: Array<{ x: number; y: number }>;
  totalWidth: number;
  totalHeight: number;
} {
  const positions: Array<{ x: number; y: number }> = [];
  const rows = Math.ceil(heights.length / CARDS_PER_ROW);
  const cols = Math.min(heights.length, CARDS_PER_ROW);

  let curY = PADDING;
  for (let r = 0; r < rows; r++) {
    const rowStart = r * CARDS_PER_ROW;
    const rowHeights = heights.slice(rowStart, rowStart + CARDS_PER_ROW);
    const rowMaxH = Math.max(...rowHeights);
    for (let c = 0; c < rowHeights.length; c++) {
      positions.push({ x: PADDING + c * (ICON_CARD_WIDTH + CARD_GAP), y: curY });
    }
    curY += rowMaxH + (r < rows - 1 ? CARD_GAP : 0);
  }

  return {
    positions,
    totalWidth: cols * ICON_CARD_WIDTH + (cols - 1) * CARD_GAP + PADDING * 2,
    totalHeight: curY + PADDING,
  };
}

export function gridLayout(count: number): { totalWidth: number; totalHeight: number } {
  const cols = Math.min(count, CARDS_PER_ROW);
  const rows = Math.ceil(count / CARDS_PER_ROW);
  return {
    totalWidth: cols * CARD_WIDTH + (cols - 1) * CARD_GAP + PADDING * 2,
    totalHeight: rows * CARD_HEIGHT + (rows - 1) * CARD_GAP + PADDING * 2,
  };
}

export function cardPos(index: number): { x: number; y: number } {
  const col = index % CARDS_PER_ROW;
  const row = Math.floor(index / CARDS_PER_ROW);
  return {
    x: PADDING + col * (CARD_WIDTH + CARD_GAP),
    y: PADDING + row * (CARD_HEIGHT + CARD_GAP),
  };
}
