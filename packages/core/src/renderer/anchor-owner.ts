import { nodePathRefId } from "../parser/node-path.js";
import type { Diagnostic, SystemNode } from "../types/ast.js";
import { modelPathAmong } from "../view/unassigned-system.js";
import { anchorId, orgAnchorId } from "./svg-renderer.js";

/**
 * Which node the anchors of one view of a static bundle open. Two kinds of
 * nodes meet in one anchor, and a fragment opens one level:
 *
 * - nodes of one id (#2933): {@link namesNode} picks one of them;
 * - nodes whose ids differ only in characters `sanitizeId` replaces (`a/b`,
 *   `a.b`, #4138), and two nodes that {@link namesNode} both picks: the first
 *   to {@link claim} the anchor keeps it. The other is reported as
 *   `drill-anchor-shared`, as its level is not written and nothing else says
 *   so: a node the names of the view's {@link AnchorForm} tell apart from the
 *   one that keeps it, or one whose anchor is the top level's.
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
  /** The anchor of the node at `path`; `[]` is the view's top level. */
  anchorOf(path: readonly string[]): string;
  /**
   * An older anchor that also opens this node's level: `krs-org-<team>`, on the
   * level it has always opened (#4241). Ask once every level is claimed.
   */
  aliasOf(path: readonly string[]): string | undefined;
}

/** Who holds an anchor: the path of a node, or `[]` for the view's top level. */
type Holder = readonly string[];

/** How a view spells the anchor of a node, and tells two holders of one anchor apart. */
interface AnchorForm {
  anchorOf: AnchorOwner["anchorOf"];
  /**
   * The names the report gives a node and the holder of its anchor, or `null`
   * when their ids are the same and `permalink.md` documents which one opens.
   */
  namesOf(path: Holder, holder: Holder): { nodeId: string; ownerId: string } | null;
  /** The older spelling the first level to claim it also answers to. */
  aliasFor?(path: Holder): string;
}

const leafOf = (path: Holder): string => path[path.length - 1];

/** `krs-<view>-<id>`: the anchor of a system or entity level is its bare id's. */
function bareIdForm(view: "system" | "entity"): AnchorForm {
  return {
    anchorOf: (path) => anchorId(view, path.length === 0 ? "root" : leafOf(path)),
    namesOf: (path, holder) =>
      leafOf(path) === leafOf(holder) ? null : { nodeId: leafOf(path), ownerId: leafOf(holder) },
  };
}

/** `krs-org-<organization>.<team>`, with `krs-org-<team>` as the older spelling (#4241). */
const ORG_FORM: AnchorForm = {
  anchorOf: (path) =>
    path.length === 0 ? anchorId("org", "root") : orgAnchorId(path[0], leafOf(path)),
  namesOf: (path, holder) => {
    if (leafOf(path) !== leafOf(holder)) return { nodeId: leafOf(path), ownerId: leafOf(holder) };
    if (path[0] === holder[0]) return null;
    // Two teams of one id: only their organizations tell them apart.
    const named = (at: Holder) => nodePathRefId([at[0], leafOf(at)]);
    return { nodeId: named(path), ownerId: named(holder) };
  },
  aliasFor: (path) => anchorId("org", leafOf(path)),
};

/**
 * @param diagnostics Where a node left without a level is reported; once, as
 *   two top-level nodes of one id have one path and both would report it.
 */
function anchorOwner(
  form: AnchorForm,
  namesNode: AnchorOwner["namesNode"],
  diagnostics: Diagnostic[],
): AnchorOwner {
  const { anchorOf } = form;
  // Holders are compared by full path: a top-level node and a system's node can
  // have one index path (`d.c`), and two teams of one id can sit at two depths.
  const owners = new Map<string, Holder>([[anchorOf([]), []]]);
  // No node takes the older spelling of the top level's anchor either.
  const aliases = new Map<string, string>([[anchorOf([]), ""]]);
  const written = new Set<string>();
  const opens: AnchorOwner["opens"] = (path) => {
    const holder = owners.get(anchorOf(path));
    return namesNode(path) && !!holder && nodePathRefId(holder) === nodePathRefId(path);
  };
  const report = (path: Holder, holder: Holder): void => {
    const names = holder.length === 0 ? { nodeId: leafOf(path) } : form.namesOf(path, holder);
    // Nodes of one id (#2933) are not reported: `permalink.md` documents which one opens.
    if (names === null) return;
    const anchor = anchorOf(path);
    const reported = diagnostics.some(
      (d) =>
        d.code === "drill-anchor-shared" &&
        d.params.anchor === anchor &&
        d.params.nodeId === names.nodeId,
    );
    if (reported) return;
    const params = { ...names, anchor };
    diagnostics.push({ severity: "warning", code: "drill-anchor-shared", params });
  };
  return {
    namesNode,
    claim(path) {
      const anchor = anchorOf(path);
      const key = nodePathRefId(path);
      const holder = owners.get(anchor);
      if (namesNode(path)) {
        if (holder === undefined) owners.set(anchor, path);
        else report(path, holder);
      }
      // Two top-level nodes of one id have one path: the second writes no level.
      if (!opens(path) || written.has(key)) return false;
      written.add(key);
      const alias = form.aliasFor?.(path);
      if (alias !== undefined && !aliases.has(alias)) aliases.set(alias, key);
      return true;
    },
    opens,
    anchorOf,
    aliasOf(path) {
      const alias = form.aliasFor?.(path);
      return alias !== undefined && aliases.get(alias) === nodePathRefId(path) ? alias : undefined;
    },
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
 * @param systems The systems the walk starts from, the "Unassigned" one included.
 */
export function systemAnchorOwners(
  nodePathIndex: ReadonlyMap<string, readonly string[]>,
  diagnostics: Diagnostic[],
  anchorPaths: ReadonlyMap<string, readonly string[]> = new Map(),
  systems: readonly SystemNode[] = [],
): SystemAnchorOwners {
  const firstSeen = new Map<string, string>();
  const namesNode = (path: readonly string[]): boolean => {
    const id = path[path.length - 1];
    const key = nodePathRefId(modelPathAmong(systems, path));
    const winner = nodePathIndex.get(id) ?? anchorPaths.get(id);
    if (winner !== undefined) return nodePathRefId(winner) === key;
    const seen = firstSeen.get(id);
    if (seen === undefined) firstSeen.set(id, key);
    return (seen ?? key) === key;
  };
  return {
    system: anchorOwner(bareIdForm("system"), namesNode, diagnostics),
    entity: anchorOwner(bareIdForm("entity"), namesNode, diagnostics),
  };
}

/**
 * The org view's counterpart. An anchor names the organization and the team
 * (#4241), so two teams of one id in two organizations each keep their own
 * level. `krs-org-<team>`, the form written before, stays on the first of them
 * the walk writes a level for (#4149), the one the SPA restores it to
 * (`buildOrgAnchorIndex`).
 */
export function orgAnchorOwner(diagnostics: Diagnostic[]): AnchorOwner {
  return anchorOwner(ORG_FORM, () => true, diagnostics);
}
