import { nodePathRefId } from "../parser/node-path.js";
import type { NodeDiffMeta } from "../diff/view-diff.js";
import { declaredGroupOrderOf } from "../renderer/group-labels.js";
import type { LayoutOptions } from "../renderer/layout-types.js";
import { mergeMembership, parseBoundaryScopeKey, type KrsFile } from "../types/ast.js";

/**
 * The boundaries of a compare: the after model's, and for a removed node the ones it had,
 * as `compileSystemDiff` says. `cards` is the diff of each card, by its path.
 */
export function mergeBoundarySides(
  before: KrsFile,
  after: KrsFile,
  removedKeys: readonly string[],
  cards: ReadonlyMap<string, NodeDiffMeta>,
): Pick<LayoutOptions, "boundaryMembership" | "scopedBoundaryMembership" | "declaredGroupOrder"> {
  const mergedBoundaryMembership = new Map<string, string[]>();
  for (const [id, boundaryIds] of after.boundaryMembership) {
    mergedBoundaryMembership.set(id, [...boundaryIds]);
  }
  for (const key of removedKeys) {
    if (mergedBoundaryMembership.has(key)) continue;
    const formerBoundaries = before.boundaryMembership.get(key);
    if (formerBoundaries !== undefined) {
      mergeMembership(mergedBoundaryMembership, key, formerBoundaries);
    }
  }
  // Same backfill for the scoped boundary axis (#2036). It is keyed by scope, so
  // the before-side membership is restored under its own scope key — the same
  // key the removed node's canvas is drawn with — rather than flattened. Scoped
  // and top-level indexes are disjoint (a scoped member never appears in the
  // flat `boundaryMembership`), so without this a node whose only membership was
  // a scoped `boundary` would drop out of its frame in diff view.
  const mergedScopedBoundaryMembership = new Map<string, Map<string, string[]>>();
  for (const [scope, membership] of after.scopedBoundaryMembership) {
    const copy = new Map<string, string[]>();
    for (const [id, boundaryIds] of membership) copy.set(id, [...boundaryIds]);
    mergedScopedBoundaryMembership.set(scope, copy);
  }
  for (const [scope, membership] of before.scopedBoundaryMembership) {
    const scopePath = parseBoundaryScopeKey(scope);
    for (const [id, boundaryIds] of membership) {
      // A scoped member is a card on its scope's canvas, so its state is the
      // card's own, not the bare id's (which another system's card may answer).
      if (cards.get(nodePathRefId([...scopePath, id]))?.state !== "removed") continue;
      let target = mergedScopedBoundaryMembership.get(scope);
      if (target === undefined) {
        target = new Map<string, string[]>();
        mergedScopedBoundaryMembership.set(scope, target);
      }
      if (!target.has(id)) mergeMembership(target, id, boundaryIds);
    }
  }

  return {
    boundaryMembership: mergedBoundaryMembership,
    scopedBoundaryMembership: mergedScopedBoundaryMembership,
    declaredGroupOrder: [
      ...new Set([after, before].flatMap((krsFile) => declaredGroupOrderOf(krsFile, "boundary"))),
    ],
  };
}
