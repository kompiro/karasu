/**
 * The drawn edges between two cards. In the view of a service, one end of an edge
 * may be on the service's frame, and `data-edge-frame-end` says which where a card
 * has the service's id: that end does not name the card (#4345).
 */
export const CARD_EDGE = ".krs-edge[data-edge-from][data-edge-to]:not([data-edge-frame-end])";

/** The drawn edges with an end on the card `id`, already escaped for a CSS string. */
export const edgesAtCard = (id: string): string =>
  `:is([data-edge-from="${id}"]:not([data-edge-frame-end="from"]),` +
  `[data-edge-to="${id}"]:not([data-edge-frame-end="to"]))`;
