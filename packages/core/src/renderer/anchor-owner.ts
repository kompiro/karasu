import { nodePathRefId } from "../parser/node-path.js";
import type { Diagnostic } from "../types/ast.js";
import { withoutUnassignedSegment } from "../view/unassigned-system.js";
import { anchorId, sanitizeId } from "./svg-renderer.js";

/**
 * Which node the anchors of one view of a static bundle open. Two kinds of
 * nodes meet in one anchor, and a fragment opens one level:
 *
 * - nodes of one id (#2933): {@link namesNode} picks one of them;
 * - nodes whose ids differ only in characters `sanitizeId` replaces (`a/b`,
 *   `a.b`, #4138), and two nodes that {@link namesNode} both picks: the first
 *   to {@link claim} the anchor keeps it. A node whose id differs from the
 *   one that keeps it, or whose id is `root`, is reported as
 *   `drill-anchor-shared`: its level is not written, and nothing else says so.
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

/** The view an anchor opens: the `<view>` of `krs-<view>-<id>`. */
type AnchorView = "system" | "entity" | "org";

/** Who holds an anchor: the path key and id of a node, or the view's top level. */
type Holder = { key: string; id?: string };

/**
 * @param diagnostics Where a node left without a level is reported; once, as
 *   two top-level nodes of one id have one path and both would report it.
 */
function anchorOwner(
  view: AnchorView,
  namesNode: AnchorOwner["namesNode"],
  diagnostics: Diagnostic[],
): AnchorOwner {
  // Keyed by the full path: a top-level node and a system's node can have one
  // index path (`d.c`), and two teams of one id can sit at two depths.
  const owners = new Map<string, Holder>([[ROOT_SEGMENT, { key: "" }]]);
  const written = new Set<string>();
  const opens: AnchorOwner["opens"] = (path) =>
    namesNode(path) && owners.get(sanitizeId(path[path.length - 1]))?.key === nodePathRefId(path);
  const report = (nodeId: string, ownerId: string | undefined): void => {
    const anchor = anchorId(view, nodeId);
    const reported = diagnostics.some(
      (d) =>
        d.code === "drill-anchor-shared" &&
        d.params.anchor === anchor &&
        d.params.nodeId === nodeId,
    );
    if (reported) return;
    const params = ownerId === undefined ? { nodeId, anchor } : { nodeId, anchor, ownerId };
    diagnostics.push({ severity: "warning", code: "drill-anchor-shared", params });
  };
  return {
    namesNode,
    claim(path) {
      const id = path[path.length - 1];
      const segment = sanitizeId(id);
      const key = nodePathRefId(path);
      const holder = owners.get(segment);
      if (namesNode(path) && holder === undefined) owners.set(segment, { key, id });
      // Nodes of one id (#2933) are not reported: `permalink.md` documents which one opens.
      else if (namesNode(path) && holder !== undefined && holder.id !== id) report(id, holder.id);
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
 * An id the index does not cover (not one of its kinds) stands for its path
 * in `anchorPaths` (`buildSystemAnchorPaths`), the map the SPA restores such a
 * hash through (#4189). An id neither covers stands for the first path the
 * walk reaches it at, which is the level the bundle used to show.
 *
 * @param diagnostics The bundle's list, where a node left without a level is
 *   reported (`drill-anchor-shared`).
 */
export function systemAnchorOwners(
  nodePathIndex: ReadonlyMap<string, readonly string[]>,
  diagnostics: Diagnostic[],
  anchorPaths: ReadonlyMap<string, readonly string[]> = new Map(),
): SystemAnchorOwners {
  const firstSeen = new Map<string, string>();
  const namesNode = (path: readonly string[]): boolean => {
    const id = path[path.length - 1];
    const key = nodePathRefId(withoutUnassignedSegment(path));
    const winner = nodePathIndex.get(id) ?? anchorPaths.get(id);
    if (winner !== undefined) return nodePathRefId(winner) === key;
    const seen = firstSeen.get(id);
    if (seen === undefined) firstSeen.set(id, key);
    return (seen ?? key) === key;
  };
  return {
    system: anchorOwner("system", namesNode, diagnostics),
    entity: anchorOwner("entity", namesNode, diagnostics),
  };
}

/**
 * The org view's counterpart. Two teams of one id in two organizations both
 * name it, and the first one the walk writes a level for keeps it (#4149). The
 * SPA restores the hash to the same one through `buildOrgPathIndex`.
 */
export function orgAnchorOwner(diagnostics: Diagnostic[]): AnchorOwner {
  return anchorOwner("org", () => true, diagnostics);
}
