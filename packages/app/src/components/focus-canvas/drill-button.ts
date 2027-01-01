// The button on a card with children that opens the level inside it (#3059).

import type { Box, CardDrill, FocusCard } from "./focus-types.js";
import { LABEL_FONT, escapeXml, labelTextWidth } from "./label.js";

const HEIGHT = 20;
const PAD = 9;

/**
 * Whether boundary tabs stand on the card's lower border. Core draws one as a
 * dashed pill and its `◇ <boundary>` text, with no attribute that says so. The
 * badge of a `@planned` card has the same `◇`, on a pill that is not dashed.
 */
const hasBoundaryTab = (card: Element): boolean =>
  [...card.querySelectorAll('rect[stroke-dasharray="5 3"] + text')].some((text) =>
    text.textContent?.startsWith("◇"),
  );

/**
 * What `card` (a card of the main canvas) says about the level inside it. Only
 * `data-node-path` names that level: a ghost has children too, on another level.
 */
export function readDrill(card: Element): CardDrill | null {
  const path = card.getAttribute("data-node-path");
  if (path === null || card.getAttribute("data-has-children") !== "true") return null;
  return { path, tabbed: hasBoundaryTab(card) };
}

/**
 * How much height the button adds to a card. It stands across the card's lower
 * border and needs none, except on a card whose tabs are there: it goes below them.
 */
export const drillRoom = ({ drill }: FocusCard, label: string | null): number =>
  label !== null && drill?.tabbed ? HEIGHT : 0;

/**
 * The button of `card`, drawn at `at`; `null` for a card without one. It goes
 * beside the card's group, not in it: a button holds no other button. `side` tells
 * the two copies of a neighbour in both columns apart.
 */
export function drillButton(
  card: FocusCard,
  at: Box,
  label: string | null,
  side: string,
): { box: Box; markup: string } | null {
  if (label === null || !card.drill) return null;
  const width = Math.ceil(labelTextWidth(label)) + PAD * 2;
  const x = at.x + (at.width - width) / 2;
  const y = at.y + at.height - (card.drill.tabbed ? 0 : HEIGHT / 2);
  return {
    box: { x, y, width, height: HEIGHT },
    markup:
      `<g class="focus-canvas__drill" data-focus-drill="${escapeXml(card.id)}" data-focus-side="${side}" tabindex="0" role="button" aria-label="${escapeXml(`${label}: ${card.name}`)}">` +
      `<rect x="${x}" y="${y}" width="${width}" height="${HEIGHT}" rx="${HEIGHT / 2}"/>` +
      `<text x="${x + width / 2}" y="${y + HEIGHT / 2 + 4}" text-anchor="middle" font-size="${LABEL_FONT}px" font-family="sans-serif">${escapeXml(label)}</text></g>`,
  };
}
