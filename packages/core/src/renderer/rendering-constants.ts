/**
 * Shared numeric constants used across SVG rendering pipeline.
 * Centralised here to avoid duplication across layout, deploy-unit-grid,
 * svg-renderer, and org-renderer.
 */

// Text-measurement constants
export const CHAR_WIDTH = 9; // approximate px per character at base font size
export const NODE_PADDING_X = 40; // horizontal padding inside nodes
export const NODE_PADDING_Y = 24; // vertical padding inside nodes

// Text-stack layout constants shared by layout.ts / deploy-unit-grid.ts
// measurement and (eventually) the renderer's drawn line advance (#2366 B).
export const LINE_HEIGHT = 18; // px reserved per text line in node measurement
export const DESCRIPTION_FONT_RATIO = 0.85; // description char-width ratio (measurement)
export const META_FONT_RATIO = 0.7; // meta row char-width ratio

// Icon-mode text layout constants
// Pre-compensated for charDisplayWidth's 0.8x Latin factor so the effective
// Latin estimates stay at the calibrated ~7.5px (13px font) / ~6.5px (11px
// font); without this the 0.8x rescale (#2366 C) would under-estimate
// icon-card text against the fixed slot budgets and let long titles escape
// truncation. CJK keeps its own calibrated widths (below) — deriving CJK as
// 1.5x the compensated base would overshoot to 14.1px and over-truncate
// (review of #2399).
export const ICON_LABEL_CHAR_WIDTH = 9.4;
export const ICON_DESC_CHAR_WIDTH = 8.1;
export const ICON_LABEL_CJK_WIDTH = 11.25; // = 7.5 * 1.5, the pre-#2366 effective value
export const ICON_DESC_CJK_WIDTH = 9.75; // = 6.5 * 1.5
export const ICON_DESC_MAX_WIDTH = 144; // px available for description text

/**
 * Estimated display width of a single character. CJK characters (code point
 * above U+2E80) count as 1.5× `charWidth`; everything else counts as 0.8×.
 *
 * The Latin factor is calibrated against real sans-serif metrics: at 13px the
 * average mixed-case Latin glyph is ≈7.2px, i.e. 0.8 × CHAR_WIDTH(9). The old
 * 1.0× factor overestimated Latin text by ~25%, which made description
 * truncation fire long before the card was actually full (#2366 proposal C).
 *
 * This is the shared heuristic used by node measurement (layout / deploy-unit-grid)
 * and text fitting (svg-builder's truncate/wrap). `renderer/matrix-svg.ts`
 * intentionally uses a different, wider-coverage heuristic tuned for table
 * column sizing — see the comment there before unifying the two.
 */
export function charDisplayWidth(ch: string, charWidth: number, cjkWidth?: number): number {
  return ch.charCodeAt(0) > 0x2e80 ? (cjkWidth ?? charWidth * 1.5) : charWidth * 0.8;
}

/**
 * Cap on how much a description may widen its card (#2366 proposal C). Below
 * the cap the card grows so the text fits on one line; past it the text wraps
 * into up to {@link DESC_MAX_LINES} lines before the ellipsis kicks in.
 */
export const DESC_MAX_CONTENT_WIDTH = 260;
export const DESC_MAX_LINES = 2;

/**
 * Font stack for diagram chrome (labels, table cells, footers).
 *
 * Shared so a change to the typeface reaches every renderer at once; it was
 * spelled out privately in `matrix-svg.ts` and `team-dependency-graph.ts`
 * before #2636, which is how one diagram ends up in a different face than the
 * rest after an edit.
 */
export const CHROME_FONT_STACK = "system-ui, -apple-system, 'Segoe UI', sans-serif";

/** Opacity of the ghost layer: context edges, nodes and frames drawn behind the view. */
export const GHOST_OPACITY = 0.3;

/** Gap between a meta glyph box and its text, px. */
export const META_GLYPH_GAP = 3;

/**
 * Measured width of a meta chip (vector glyph + gap + text) at the base font
 * size. The glyph box is `metaFontSize + 4` px; at the 13px base font the meta
 * font rounds to 9px, giving a 13px glyph box. Shared by `measureNode` and the
 * renderer so reserved width matches drawn width (#2366 proposal D).
 *
 * Like every `CHAR_WIDTH`-based estimate, this assumes the 13px base font:
 * a `.krs.style` font-size override changes drawn sizes without changing
 * measurement (pre-existing limitation, applies to labels too).
 */
export function metaChipWidth(text: string): number {
  const metaFontSize = Math.round(13 * META_FONT_RATIO);
  return metaFontSize + 4 + META_GLYPH_GAP + estimateTextWidth(text, CHAR_WIDTH * META_FONT_RATIO);
}

/**
 * Estimate the rendered pixel width of `text` at `charWidth` px per character,
 * counting CJK characters as 1.5× via {@link charDisplayWidth}, or as
 * `cjkWidth` px each when it is given.
 */
export function estimateTextWidth(text: string, charWidth: number, cjkWidth?: number): number {
  let width = 0;
  for (const ch of text) {
    width += charDisplayWidth(ch, charWidth, cjkWidth);
  }
  return width;
}

/**
 * Width of a frame's title, which is drawn at 12px bold, wider than the regular
 * weight {@link CHAR_WIDTH} stands for. In Chromium's sans-serif a Latin glyph is
 * about 7.4px in prose and 8px in a PascalCase id, and a CJK glyph is 12px. Some
 * Linux fonts round every glyph, Latin and CJK, to whole pixels of the screen, so
 * in a diagram zoomed out to half its size a CJK glyph takes about 13px. Zoomed out
 * further the rounding has no bound, and a title can pass the edge of its frame. A
 * title all in capitals is drawn wider than this too.
 */
export function frameTitleWidth(label: string): number {
  return estimateTextWidth(label, 8 / 0.8, 13);
}

/** Font size of the line under a card, as a share of the card's label. */
export const SUB_LABEL_FONT_RATIO = 0.75;

/** The line under a ghost card, as it is drawn. */
export function subLabelText(subLabel: string): string {
  return `(${subLabel})`;
}

/**
 * Width of that line at the base font size, like {@link metaChipWidth}. With the
 * fonts that round (see {@link frameTitleWidth}), long lines side by side can
 * overlap in a diagram zoomed out below half its size.
 */
export function subLabelWidth(subLabel: string): number {
  return estimateTextWidth(subLabelText(subLabel), CHAR_WIDTH * SUB_LABEL_FONT_RATIO);
}

/** Grapheme budget for the `👥` owner chip on a node card before elision. */
const TEAM_CHIP_MAX_CHARS = 15;

/**
 * The owner chip's display string — the team's label (or id), elided at
 * {@link TEAM_CHIP_MAX_CHARS}. Shared by `measureNode` and the renderer so the
 * reserved width always matches the drawn text; labels can be much longer than
 * the team ids the chip used to show (Issue #2157).
 */
export function teamChipText(teamLabel: string): string {
  const chars = [...teamLabel];
  return chars.length > TEAM_CHIP_MAX_CHARS
    ? chars.slice(0, TEAM_CHIP_MAX_CHARS).join("") + "…"
    : teamLabel;
}

/** How far above its anchor an edge label's baseline is written. */
export const LABEL_BASELINE_LIFT = 6;
