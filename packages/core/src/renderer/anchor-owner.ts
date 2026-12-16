import { nodePathRefId } from "../parser/node-path.js";
import { withoutUnassignedSegment } from "../view/unassigned-system.js";
import { sanitizeId } from "./svg-renderer.js";

/**
 * Whether the level of the node at `path` is the one its anchor opens. Asked
 * only for a node that has a level in the view: the first to ask for an anchor
 * keeps it, so asking for a node without one would leave the anchor unused.
 */
export type OwnsAnchor = (path: readonly string[]) => boolean;

/**
 * Two ids that differ only in characters `sanitizeId` replaces (`a/b`, `a.b`)
 * share one anchor, and a fragment opens one level. The first such id to ask
 * keeps the anchor, so a card never opens the other one's level (#4138).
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

/** The anchor owners of one static bundle: one namespace per anchor view. */
export interface SystemAnchorOwners {
  /** `#krs-system-<id>` */
  system: OwnsAnchor;
  /** `#krs-entity-<id>` */
  entity: OwnsAnchor;
}

/**
 * Decides which node a system-view anchor names, by the index the SPA resolves
 * `#krs-system-<id>` / `#krs-entity-<id>` through (`nodePathIndex`, TPL-1583),
 * so the static bundle and the app land on the same node (TPL-1827, #2933).
 *
 * An id the index does not cover (not one of its kinds) is owned by the first
 * path the walk reaches it at, which is the level the bundle used to show.
 */
export function systemAnchorOwners(
  nodePathIndex: ReadonlyMap<string, readonly string[]>,
): SystemAnchorOwners {
  const firstSeen = new Map<string, string>();
  const ownsId = (id: string, path: readonly string[]): boolean => {
    const key = nodePathRefId(withoutUnassignedSegment(path));
    const winner = nodePathIndex.get(id);
    if (winner !== undefined) return nodePathRefId(winner) === key;
    const seen = firstSeen.get(id);
    if (seen === undefined) firstSeen.set(id, key);
    return (seen ?? key) === key;
  };
  const ownerIn = (keepsAnchor: (id: string) => boolean): OwnsAnchor => {
    return (path) => {
      const id = path[path.length - 1];
      return ownsId(id, path) && keepsAnchor(id);
    };
  };
  return { system: ownerIn(firstIdPerAnchor()), entity: ownerIn(firstIdPerAnchor()) };
}

/**
 * The org view's counterpart for ids that share an anchor. It tells ids apart,
 * not teams: two organizations may each declare a team of one id, which the
 * org drill-down does not tell apart either.
 */
export function orgAnchorOwner(): OwnsAnchor {
  const keepsAnchor = firstIdPerAnchor();
  return (path) => keepsAnchor(path[path.length - 1]);
}
