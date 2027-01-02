import { nodePathRefId } from "../parser/node-path.js";
import { declaredGroupOrderOf } from "../renderer/group-labels.js";
import type { LayoutOptions } from "../renderer/layout-types.js";
import { mergeMembership, parseBoundaryScopeKey, type KrsFile } from "../types/ast.js";
import type { RemovedKeys } from "./diff-team-sides.js";

/**
 * The boundaries of a compare: the after model's, and for a removed node the ones it had,
 * as `compileSystemDiff` says.
 */
export function mergeBoundarySides(
  before: KrsFile,
  after: KrsFile,
  removed: RemovedKeys,
): Pick<LayoutOptions, "boundaryMembership" | "scopedBoundaryMembership" | "declaredGroupOrder"> {
  const mergedBoundaryMembership = new Map<string, string[]>();
  for (const [key, boundaryIds] of after.boundaryMembership) {
    if (!removed.cards.has(key)) mergedBoundaryMembership.set(key, [...boundaryIds]);
  }
  for (const key of [...removed.cards, ...removed.others]) {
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
  //
  // A scoped member is a card on its scope's canvas, so its state is the card's
  // own, not the bare id's (which another system's card may answer).
  const mergedScopedBoundaryMembership = new Map<string, Map<string, string[]>>();
  for (const side of [after, before]) {
    for (const [scope, membership] of side.scopedBoundaryMembership) {
      const scopePath = parseBoundaryScopeKey(scope);
      for (const [id, boundaryIds] of membership) {
        const isRemoved = removed.cards.has(nodePathRefId([...scopePath, id]));
        if (isRemoved !== (side === before)) continue;
        const target = mergedScopedBoundaryMembership.get(scope) ?? new Map<string, string[]>();
        mergedScopedBoundaryMembership.set(scope, target);
        mergeMembership(target, id, boundaryIds);
      }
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
