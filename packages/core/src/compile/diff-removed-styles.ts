import type { NodeDiffMeta } from "../diff/view-diff.js";
import { parseNodePathRefId } from "../parser/node-path.js";
import { resolveNodeStyle } from "../renderer/node-style.js";
import type { ResolvedLayoutHints, ResolvedNodeStyle, ResolvedStyles } from "../types/style.js";
import { cardAnnotationsOf } from "../view/card-annotations.js";
import { UNASSIGNED_SYSTEM_ID } from "../view/unassigned-system.js";
import type { ViewSlice } from "../view/view-slice.js";

/**
 * Give what only before has on the canvas of a compared system view the style and the
 * layout hints it has on before's own page (#3197). `cards` is the diff of each card, by
 * its path.
 *
 * `styles` comes from the after model. Left to it, a removed card falls back to its bare
 * id, which another node of that id answers (ADR-2934), or none does. Where after has a
 * node under the path itself, that node is no card of this canvas: the card would not be
 * removed.
 *
 * Before's page finds the values of most cards by path, as they are nodes of the model.
 * The card of a `resource` stands beside the usecase that holds the reference, where the
 * model has no such node, so that page finds its values by id and annotations (#4552).
 * Both are read here in the order that page reads them.
 */
export function fillRemovedStyles(
  styles: ResolvedStyles,
  before: ResolvedStyles,
  beforeSlice: ViewSlice,
  cards: ReadonlyMap<string, NodeDiffMeta>,
): void {
  const fill = (key: string, style: ResolvedNodeStyle, hints: ResolvedLayoutHints): void => {
    styles.nodesByPath.set(key, style);
    styles.layoutHintsByPath.set(key, hints);
  };

  // What is no card is a frame: of a removed system, or around a page after no longer has.
  for (const [key, style] of before.nodesByPath) {
    if (styles.nodesByPath.has(key) || cards.has(key)) continue;
    fill(key, style, before.layoutHintsByPath.get(key) ?? {});
    const painted = before.paintedColorsByPath.get(key);
    if (painted !== undefined) styles.paintedColorsByPath.set(key, painted);
  }

  // The frame of the top-level nodes has no path, and is styled by its id.
  const topLevel = before.nodes.get(UNASSIGNED_SYSTEM_ID);
  if (topLevel !== undefined && !styles.nodes.has(UNASSIGNED_SYSTEM_ID)) {
    styles.nodes.set(UNASSIGNED_SYSTEM_ID, topLevel);
    const painted = before.paintedColors.get(UNASSIGNED_SYSTEM_ID);
    if (painted !== undefined) styles.paintedColors.set(UNASSIGNED_SYSTEM_ID, painted);
  }

  const annotationsOf = cardAnnotationsOf(beforeSlice);
  const nodes = new Map(beforeSlice.childNodes.map((node) => [node.id, node]));
  for (const [key, { state }] of cards) {
    if (state !== "removed") continue;
    const path = parseNodePathRefId(key);
    const id = path.at(-1) ?? key;
    const node = nodes.get(id);
    fill(
      key,
      resolveNodeStyle(before, id, node && annotationsOf(node), undefined, path),
      // Empty where it has none: without an entry, the layout takes after's for the bare id.
      before.layoutHintsByPath.get(key) ?? before.layoutHints.get(id) ?? {},
    );
  }
}
