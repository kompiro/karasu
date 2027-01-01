// The ⓘ that opens details over the focus canvas: of a card (#3932), and of a line (#3058).

import { boxInCard } from "./card-box.js";
import type { EdgeLine } from "../../utils/edge-detail.js";
import type { Box, CardInfo, FocusCard } from "./focus-types.js";
import { escapeXml } from "./label.js";

/** Radius of what takes a press, and of the ⓘ drawn inside it. */
const HIT_RADIUS = 12;
const RADIUS = 8;
/** The room the ⓘ of a line takes in front of its label. */
export const LINE_INFO_ROOM = 22;

export interface InfoOptions {
  /** Whether a card of the main canvas has details to open. */
  has: (card: Element) => boolean;
  /** What the control of the card or line with this name is called. */
  name: (subject: string) => string;
}

/** The ⓘ that `card` (a card of the main canvas) draws; null for one without. */
export function readInfo(card: Element): CardInfo | null {
  const button = card.querySelector("[data-info-button]");
  const box = button && boxInCard(button, card);
  return box ? { card, box } : null;
}

/**
 * The control over the ⓘ in the copy of `card`, which stands at `at`; empty for a
 * card that opens no details. The copy already draws the ⓘ, so this is what takes
 * the press. It comes right after the card's group and not in it: a button holds no
 * other button. `side` tells the two copies of a neighbour in both columns apart.
 */
export function infoButton(
  card: FocusCard,
  at: Box,
  options: InfoOptions | null,
  side: string,
): string {
  if (!card.info || !options?.has(card.info.card)) return "";
  const { box } = card.info;
  const cx = at.x + box.x - card.box.x + box.width / 2;
  const cy = at.y + box.y - card.box.y + box.height / 2;
  return (
    `<g class="focus-canvas__info" data-focus-info="${escapeXml(card.id)}" data-focus-side="${side}" tabindex="0" role="button" aria-label="${escapeXml(options.name(card.name))}">` +
    `<circle cx="${cx}" cy="${cy}" r="${HIT_RADIUS}"/>` +
    `<circle class="focus-canvas__info-ring" cx="${cx}" cy="${cy}" r="${RADIUS}"/></g>`
  );
}

/** How the ⓘ of `line` is found again on a new drawing, where lines have other places. */
export const lineInfoKey = ({ from, to, kind, label }: EdgeLine): string =>
  JSON.stringify([from, to, kind, label]);

/**
 * The ⓘ of the line at `index` of the source's edges, with its left end at `at`. It comes
 * right after the line's group: on a node's canvas that group is a button. `nth` tells
 * the lines with the same key apart, and `data-focus-line` is the pair it joins, which
 * an edit of its label leaves as it is.
 */
export function lineInfoButton(
  line: EdgeLine & { textFill: string },
  index: number,
  nth: number,
  at: { x: number; y: number },
  name: string,
): { box: Box; markup: string } {
  const cx = at.x + RADIUS;
  const size = HIT_RADIUS * 2;
  const box = { x: cx - HIT_RADIUS, y: at.y - HIT_RADIUS, width: size, height: size };
  const color = escapeXml(line.textFill);
  return {
    box,
    markup:
      `<g class="focus-canvas__info" data-focus-info="${escapeXml(lineInfoKey(line))}" data-focus-side="${nth}" data-focus-edge="${index}" data-focus-line="${escapeXml(JSON.stringify([line.from, line.to]))}" tabindex="0" role="button" aria-label="${escapeXml(name)}">` +
      `<rect x="${box.x}" y="${box.y}" width="${size}" height="${size}" fill="transparent"/>` +
      `<circle class="focus-canvas__info-ring" cx="${cx}" cy="${at.y}" r="${RADIUS}" stroke="${color}"/>` +
      `<text x="${cx}" y="${at.y}" dy="0.35em" text-anchor="middle" fill="${color}" font-size="10px" font-style="italic" font-family="sans-serif">i</text></g>`,
  };
}
