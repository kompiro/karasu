/** What keeps the bundles of edges at one card apart: the card, and the cycle (#4385). */
import type { LayoutEdge } from "./layout-types.js";

/**
 * The end `id` as edges bundled on one line are grouped by it: a cyclic edge and
 * a plain one keep a line each. A shared one takes one colour, and would show an
 * edge outside the cycle as part of it (TPL-3027). A `#` of the id is doubled, so
 * a card whose id ends in `#cyclic` has no key in common with another card.
 */
export function bundleEnd(edge: LayoutEdge, id: string): string {
  const end = id.replaceAll("#", "##");
  return edge.cyclic === true ? `${end}#cyclic` : end;
}

/** Orders bundles by the card at `end`, then a cycle's bundle apart from the card's other one. */
export function byBundle(a: LayoutEdge[], b: LayoutEdge[], end: "from" | "to"): number {
  const [x, y] = [bundleEnd(a[0], a[0][end]), bundleEnd(b[0], b[0][end])];
  return x === y ? 0 : x < y ? -1 : 1;
}
