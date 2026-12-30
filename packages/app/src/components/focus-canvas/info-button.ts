// The ⓘ of a card that opens the details of its node (#3932).

import { boxInCard } from "./card-box.js";
import type { Box, CardInfo, FocusCard } from "./focus-types.js";
import { escapeXml } from "./label.js";

/** Radius of what takes a press; the ⓘ inside it is drawn at 8. */
const HIT_RADIUS = 12;

export interface InfoOptions {
  /** Whether a card of the main canvas has details to open. */
  has: (card: Element) => boolean;
  /** What the control of the card with this name is called. */
  name: (card: string) => string;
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
  side = "",
): string {
  if (!card.info || !options?.has(card.info.card)) return "";
  const { box } = card.info;
  const cx = at.x + box.x - card.box.x + box.width / 2;
  const cy = at.y + box.y - card.box.y + box.height / 2;
  return (
    `<g class="focus-canvas__info" data-focus-info="${escapeXml(card.id)}" data-focus-side="${side}" tabindex="0" role="button" aria-label="${escapeXml(options.name(card.name))}">` +
    `<circle cx="${cx}" cy="${cy}" r="${HIT_RADIUS}"/>` +
    `<circle class="focus-canvas__info-ring" cx="${cx}" cy="${cy}" r="8"/></g>`
  );
}
