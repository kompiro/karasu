import type { NodeDiffMeta } from "../diff/view-diff.js";
import { parseNodePathRefId } from "../parser/node-path.js";
import { resolveNodeStyle } from "../renderer/node-style.js";
import type { ResolvedStyles } from "../types/style.js";
import { cardAnnotationsOf } from "../view/card-annotations.js";
import type { ViewSlice } from "../view/view-slice.js";

/**
 * Give each removed card of a compared system view the style and the layout hint it has
 * on before's own page (#3197). `cards` is the diff of each card, by its path.
 *
 * `styles` comes from the after model, which has no such card. Left to it, the card falls
 * back to its bare id, which another node of that id answers (ADR-2934), or no node does.
 *
 * Most cards are a node of the model, and before has their values under the card's path.
 * The card of a `resource` is not: it stands beside the usecase that holds the reference,
 * so its path is no node's, and before's page finds its values by id and annotations
 * (#4552). Both are read here in the order that page reads them.
 */
export function fillRemovedCardStyles(
  styles: ResolvedStyles,
  before: ResolvedStyles,
  beforeSlice: ViewSlice,
  cards: ReadonlyMap<string, NodeDiffMeta>,
): void {
  const annotationsOf = cardAnnotationsOf(beforeSlice);
  const nodes = new Map(beforeSlice.childNodes.map((node) => [node.id, node]));
  for (const [key, meta] of cards) {
    if (meta.state !== "removed") continue;
    const path = parseNodePathRefId(key);
    const id = path.at(-1) ?? key;
    const node = nodes.get(id);
    // What after has under the path is a node it still draws, unless the card is a
    // `resource`: then it is an entity of that id, which this page has no card for.
    if (node?.kind !== "resource" && styles.nodesByPath.has(key)) continue;

    const annotations = node && annotationsOf(node);
    styles.nodesByPath.set(key, resolveNodeStyle(before, id, annotations, undefined, path));
    const painted = before.paintedColorsByPath.get(key);
    if (painted !== undefined) styles.paintedColorsByPath.set(key, painted);
    // An empty entry too: with none, the layout takes the hint after has for the bare id.
    const hints = before.layoutHintsByPath.get(key) ?? before.layoutHints.get(id) ?? {};
    styles.layoutHintsByPath.set(key, hints);
  }
}
