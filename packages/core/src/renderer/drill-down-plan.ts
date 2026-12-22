import type { DrillChild, DrillDownCallbacks } from "./all-layers-svg.js";
import type { AnchorOwner } from "./anchor-owner.js";

/** The callbacks of a bundle whose levels are opened by a fragment. */
export interface AnchoredDrillCallbacks<S> extends DrillDownCallbacks<S> {
  /** Which of the nodes that share an anchor it opens: it has room for one level (#2933). */
  anchors: AnchorOwner;
}

/** One level of a static drill-down bundle, decided before anything is drawn. */
export interface PlannedLevel<S> {
  slice: S;
  /** Id of the node the level shows, or `"root"`. */
  viewId: string;
  /** Id the back button opens, or null on the root level. */
  parentViewId: string | null;
  /** The children whose card opens a level. */
  linked: DrillChild[];
}

/**
 * Walk the drill hierarchy and list the levels to write, in the order they are
 * written: each node before its descendants.
 *
 * A node whose anchor opens another node gets no level and no card link, but
 * the walk still descends into it: a uniquely named descendant has its own
 * anchor and gets its level. `parentViewId` is the nearest ancestor that has
 * one, so a back button never points at a level that shows another node.
 *
 * The plan comes before the drawing because a level links its children's cards,
 * and which child keeps a shared anchor is known only after the walk has been
 * through the siblings' descendants (#4138).
 */
export function planDrillDown<S>(callbacks: AnchoredDrillCallbacks<S>): PlannedLevel<S>[] {
  const { anchors } = callbacks;
  const planned: { level: PlannedLevel<S>; drillable: DrillChild[] }[] = [];

  const visit = (path: string[], viewId: string, parentViewId: string | null): void => {
    const slice = callbacks.getSlice(path);
    if (!callbacks.hasContent(slice)) return;

    const isRoot = path.length === 0;
    const names = isRoot || anchors.namesNode(path);
    const hasLevel = isRoot || anchors.claim(path);
    // A child is drillable only if it actually emits a level. Having children is
    // necessary but not sufficient: a domain whose only children are entities
    // renders an empty usecase view (entities live in the separate
    // #krs-entity-<id> view), so `hasContent` is false and no #krs-system-<id>
    // level is emitted. Linking to it would dead-end and bounce back to root.
    const drillable = callbacks
      .getChildren(slice, path)
      .filter(
        (c) => c.node.children.length > 0 && callbacks.hasContent(callbacks.getSlice(c.path)),
      );
    if (hasLevel) planned.push({ level: { slice, viewId, parentViewId, linked: [] }, drillable });
    // Siblings come before their descendants when nodes share one id (#2933).
    if (names) for (const child of drillable) anchors.namesNode(child.path);
    for (const child of drillable) {
      visit(child.path, child.node.id, hasLevel ? viewId : parentViewId);
    }
  };
  visit([], "root", null);

  return planned.map(({ level, drillable }) => ({
    ...level,
    linked: drillable.filter((c) => anchors.opens(c.path)),
  }));
}
