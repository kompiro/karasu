import { nodePathRefId } from "../parser/node-path.js";
import { withoutUnassignedSegment } from "../view/unassigned-system.js";
import { sanitizeId } from "./svg-renderer.js";

/** Whether the node at `path` is the one its anchor names in this bundle. */
export type OwnsAnchor = (path: readonly string[]) => boolean;

/**
 * Two ids that differ only in characters `sanitizeId` replaces (`a/b`, `a.b`)
 * share one anchor, and a fragment opens one level. The first such id the walk
 * asks about keeps the anchor, so a card never opens the other one's level
 * (#4138).
 */
function firstIdPerAnchor(): (id: string) => boolean {
  const owners = new Map<string, string>();
  return (id) => {
    const segment = sanitizeId(id);
    const owner = owners.get(segment) ?? id;
    owners.set(segment, owner);
    return owner === id;
  };
}

/**
 * Decides which node a system-view anchor names, by the index the SPA resolves
 * `#krs-system-<id>` / `#krs-entity-<id>` through (`nodePathIndex`, TPL-1583),
 * so the static bundle and the app land on the same node (TPL-1827, #2933).
 *
 * An id the index does not cover (not one of its kinds) is owned by the first
 * path the walk reaches it at, which is the level the bundle used to show.
 */
export function systemAnchorOwner(
  nodePathIndex: ReadonlyMap<string, readonly string[]>,
): OwnsAnchor {
  const firstSeen = new Map<string, string>();
  const keepsAnchor = firstIdPerAnchor();
  const ownsId = (id: string, path: readonly string[]): boolean => {
    const key = nodePathRefId(withoutUnassignedSegment(path));
    const winner = nodePathIndex.get(id);
    if (winner !== undefined) return nodePathRefId(winner) === key;
    const seen = firstSeen.get(id);
    if (seen === undefined) firstSeen.set(id, key);
    return (seen ?? key) === key;
  };
  return (path) => {
    const id = path[path.length - 1];
    return ownsId(id, path) && keepsAnchor(id);
  };
}

/** The org view's counterpart: a team keeps its anchor unless another id took it. */
export function orgAnchorOwner(): OwnsAnchor {
  const keepsAnchor = firstIdPerAnchor();
  return (path) => keepsAnchor(path[path.length - 1]);
}
