// Keeps an icon card's title clear of the corner lane.
//
// Shape mode measures the card from its text, so the two never meet. An icon
// card's title is fitted to the card instead, and its row is the lane's row, so
// the width left for it depends on what the lane holds in this render
// (#2639, #4358).

import type { Rect } from "./layout-types.js";
import type { CornerLane } from "./corner-lane.js";
import { estimateTextWidth } from "./rendering-constants.js";
import { truncateToWidth } from "./svg-builder.js";

/**
 * Gap between a title and the lane. Wider than the gap inside the lane, because
 * the title's width is an estimate and a wide font runs past it; it also holds
 * the "…" of a title that has no room at all.
 */
const TITLE_GAP = 8;

/** A title line as the card would draw it if the lane were empty. */
export interface TitleLine {
  label: string;
  x: number;
  /** Vertical centre of the line. */
  y: number;
  /** `text-anchor` of the line; an icon's slot declares its own. */
  anchor: string;
  fontSize: number;
  /** Width the card itself leaves for the title. */
  maxWidth: number;
  charWidth: number;
  cjkWidth: number;
}

/** Returns the text to draw for a title. */
export type TitleFitter = (line: TitleLine) => string;

/** A packed lane and the rectangle its residents cover. */
export interface OccupiedLane {
  lane: CornerLane;
  occupied: Rect;
}

/**
 * Width the title may take before it reaches the lane (zero or less when the
 * lane covers its anchor), or undefined when the lane is no limit: it is empty,
 * it is on another row, or the title ends at its anchor and grows away from it.
 */
function roomBeside(line: TitleLine, occupied: Rect): number | undefined {
  if (occupied.width <= 0) return undefined;
  const half = line.fontSize / 2;
  if (line.y + half <= occupied.y || line.y - half >= occupied.y + occupied.height) {
    return undefined;
  }
  if (line.anchor === "end") return undefined;
  const room = occupied.x - TITLE_GAP - line.x;
  return line.anchor === "middle" ? room * 2 : room;
}

/**
 * Fits a title and the corner lane into one row. The chip's label yields first,
 * leaving its glyph, as it does when the lane is too wide for the card; the
 * title is cut only when that is not enough. A title that fits beside the full
 * lane changes neither.
 */
export function fitTitleBesideLane(
  line: TitleLine,
  full: OccupiedLane,
  glyphOnly: OccupiedLane,
): { text: string; lane: CornerLane } {
  const text = truncateToWidth(line.label, line.maxWidth, line.charWidth, line.cjkWidth);
  // A CJK glyph is one em wide. The card's own budget reads a narrower figure,
  // which a neighbour a few pixels away cannot absorb.
  const cjkWidth = Math.max(line.cjkWidth, line.fontSize);
  const width = estimateTextWidth(text, line.charWidth, cjkWidth);
  const fits = (room: number | undefined): boolean => room === undefined || width <= room;

  if (fits(roomBeside(line, full.occupied))) return { text, lane: full.lane };
  const room = roomBeside(line, glyphOnly.occupied);
  if (room === undefined || fits(room)) return { text, lane: glyphOnly.lane };
  // A custom icon can put its title under the lane, where no text clears it.
  if (glyphOnly.occupied.x <= line.x) return { text, lane: full.lane };
  return {
    text: truncateToWidth(line.label, room, line.charWidth, cjkWidth),
    lane: glyphOnly.lane,
  };
}
