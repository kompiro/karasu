/**
 * The drawn edges between two cards. In the view of a service, one end of an edge
 * may be on the service's frame, and `data-edge-frame-end` says which where a card
 * has the service's id: that end does not name the card (#4345).
 */
export const CARD_EDGE = ".krs-edge[data-edge-from][data-edge-to]:not([data-edge-frame-end])";

/**
 * What the edges call a card: its `data-node-key` where another card or a frame has
 * its id too (a domain of a service expanded in place, #4383, or a card of another
 * system, #4411), else its id. The Relations canvas tells cards apart by this.
 */
export const cardKeyOf = (card: Element): string | null =>
  card.getAttribute("data-node-key") ?? card.getAttribute("data-node-id");

/** The card key at one end of a drawn edge, or the id of the frame the end is on. */
export const edgeEndOf = (edge: Element, side: "from" | "to"): string | null =>
  edge.getAttribute(`data-edge-${side}-key`) ?? edge.getAttribute(`data-edge-${side}`);

/** The drawn edges with an end on the card with the key `key`, already escaped for a CSS string. */
export const edgesAtCard = (key: string): string => {
  const at = (side: "from" | "to") =>
    `[data-edge-${side}-key="${key}"],` +
    `[data-edge-${side}="${key}"]:not([data-edge-${side}-key],[data-edge-frame-end="${side}"])`;
  return `:is(${at("from")},${at("to")})`;
};
