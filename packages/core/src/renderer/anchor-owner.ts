import { nodePathRefId } from "../parser/node-path.js";
import { withoutUnassignedSegment } from "../view/unassigned-system.js";
import { sanitizeId } from "./svg-renderer.js";

/**
 * Which node the anchors of one view of a static bundle open. Two kinds of
 * nodes meet in one anchor, and a fragment opens one level:
 *
 * - nodes of one id (#2933): {@link namesNode} picks one of them;
 * - nodes whose ids differ only in characters `sanitizeId` replaces (`a/b`,
 *   `a.b`, #4138), and two nodes that {@link namesNode} both picks: the first
 *   to {@link claim} the anchor keeps it.
 */
export interface AnchorOwner {
  /** Whether the node at `path` is the one its bare id stands for. */
  namesNode(path: readonly string[]): boolean;
  /**
   * Takes the anchor for the node at `path`, and says whether its level is
   * written. Call it only for a node that has a level, in the order the levels
   * are written: a browser opens the first of two elements with one `id`, so
   * this order keeps every published link on the level it opened.
   */
  claim(path: readonly string[]): boolean;
  /** Whether the anchor opens this node's level. Ask once every level is claimed. */
  opens(path: readonly string[]): boolean;
}

/** The anchor of a view's top level, which no node can take. */
const ROOT_SEGMENT = "root";

/**
 * @param taken Anchors that are not a node's, such as the view's top level.
 */
function anchorOwner(namesNode: AnchorOwner["namesNode"], taken: string[] = []): AnchorOwner {
  // Keyed by the full path: a top-level node and a system's node can have one
  // index path (`d.c`), and two teams of one id can sit at two depths.
  const owners = new Map(taken.map((segment) => [segment, ""]));
  const written = new Set<string>();
  const opens: AnchorOwner["opens"] = (path) =>
    namesNode(path) && owners.get(sanitizeId(path[path.length - 1])) === nodePathRefId(path);
  return {
    namesNode,
    claim(path) {
      const segment = sanitizeId(path[path.length - 1]);
      const key = nodePathRefId(path);
      if (namesNode(path) && !owners.has(segment)) owners.set(segment, key);
      // Two top-level nodes of one id have one path: the second writes no level.
      if (!opens(path) || written.has(key)) return false;
      written.add(key);
      return true;
    },
    opens,
  };
}

/** The anchor owners of one static bundle: one namespace per anchor view. */
export interface SystemAnchorOwners {
  /** `#krs-system-<id>` */
  system: AnchorOwner;
  /** `#krs-entity-<id>` */
  entity: AnchorOwner;
}

/**
 * Picks between nodes of one id by the index the SPA resolves
 * `#krs-system-<id>` / `#krs-entity-<id>` through (`nodePathIndex`, TPL-1583),
 * so the static bundle and the app land on the same one (TPL-1827, #2933).
 *
 * An id the index does not cover (not one of its kinds) stands for the first
 * path the walk reaches it at, which is the level the bundle used to show.
 */
export function systemAnchorOwners(
  nodePathIndex: ReadonlyMap<string, readonly string[]>,
): SystemAnchorOwners {
  const firstSeen = new Map<string, string>();
  const namesNode = (path: readonly string[]): boolean => {
    const id = path[path.length - 1];
    const key = nodePathRefId(withoutUnassignedSegment(path));
    const winner = nodePathIndex.get(id);
    if (winner !== undefined) return nodePathRefId(winner) === key;
    const seen = firstSeen.get(id);
    if (seen === undefined) firstSeen.set(id, key);
    return (seen ?? key) === key;
  };
  return {
    system: anchorOwner(namesNode, [ROOT_SEGMENT]),
    entity: anchorOwner(namesNode, [ROOT_SEGMENT]),
  };
}

/**
 * The org view's counterpart. It tells ids apart, not teams: two teams of one
 * id in two organizations both name it, and the first one keeps it, as the org
 * drill-down does not tell them apart (#4149).
 */
export function orgAnchorOwner(): AnchorOwner {
  return anchorOwner(() => true, [ROOT_SEGMENT]);
}
