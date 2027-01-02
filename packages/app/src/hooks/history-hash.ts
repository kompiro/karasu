import { anchorId, orgAnchorId } from "@karasu-tools/core";
import type { ShareTarget } from "@karasu-tools/core";
import type { ActiveView, HighlightAttribute } from "../state/app-reducer.js";

/**
 * The URL hash the app's history navigation reads and writes: the view, the
 * drill, the highlight, and the open file (#811). Kept apart from
 * `useHistoryNavigation` so the boot can build a hash without the hook (#3598).
 */

/** The path each `<id>` of an org anchor opens (`buildOrgAnchorIndex` in core). */
type OrgPaths = ReadonlyMap<string, readonly string[]>;

/**
 * Optional hash modifiers. An object (not positional args) so callers can't
 * silently pass a value into the wrong slot — the failure mode where a
 * highlight string landed where a mode boolean was expected (see the churn when
 * the entity sub-mode was added, #1907).
 */
interface BuildHashOptions {
  /** Org Tree View mode (only meaningful when `activeView === "org"`). */
  orgTree?: boolean;
  /** Entity sub-mode (only meaningful when `activeView === "system"` and drilled). */
  entityView?: boolean;
  /** Element id to focus-highlight on arrival. */
  highlight?: string | null;
  /** Open file to carry as `?file=` (Issue #811). */
  file?: string | null;
  /** What the open model's org anchors open, to write one that opens the team drilled to. */
  orgPaths?: OrgPaths;
}

/**
 * Encodes activeView + viewPath + open file into a URL hash string.
 *
 * Examples:
 *   ("deploy", [])                                          → "#krs-deploy"
 *   ("deploy", [], { highlight: "ECommerce" })              → "#krs-deploy:ECommerce"
 *   ("system", [])                                          → "#krs-system-root"
 *   ("system", ["Payment"])                                → "#krs-system-Payment"
 *   ("org", ["a", "p", "b"])                                → "#krs-org-a.b"  (organization and team)
 *   ("org", [], { orgTree: true })                         → "#krs-org-tree"  (Tree View mode)
 *   ("org", [], { highlight: "ecTeam" })                   → "#krs-org-root:ecTeam"
 *   ("system", ["Ordering"], { entityView: true })         → "#krs-entity-Ordering"  (entity sub-mode)
 *   ("system", [], { file: "/p/before.krs" })              → "#krs-system-root?file=%2Fp%2Fbefore.krs"
 */
export function buildHash(
  activeView: ActiveView,
  viewPath: string[],
  options: BuildHashOptions = {},
): string {
  const {
    orgTree: isOrgTreeView = false,
    entityView: isEntityView = false,
    highlight: highlightNodeId = null,
    file: filePath = null,
    orgPaths,
  } = options;
  // Exhaustive dispatch on activeView — adding a new ActiveView member without
  // updating this switch fails the `never` assignment at compile time. Locks in
  // TPL-1094 (the #1094 failure mode where a new tab silently fell into
  // the fallback branch and produced the wrong hash).
  let base: string;
  switch (activeView) {
    case "deploy":
      base = "#krs-deploy";
      break;
    case "matrix":
      base = "#krs-matrix";
      break;
    // system/org are drillable: their element anchors route through the shared
    // `anchorId` grammar (core), so the SPA hash and the static drill-down SVG
    // emit one form — the cross-surface parity guarded by TPL-1827.
    // (deploy/matrix above are single-level whole-view tabs with a bare
    // `#krs-<view>` token, and org Tree View is a mode — these are not element
    // anchors and intentionally do not share the leaf grammar; see
    // docs/spec/permalink.md.)
    case "org":
      base = isOrgTreeView ? "#krs-org-tree" : `#${orgAnchor(viewPath, orgPaths)}`;
      break;
    case "system":
      // Entity sub-mode: while drilled into a domain, the same drill path is
      // addressed with the `entity` prefix (mirrors the static
      // #krs-entity-<domainId> bundle level). The sub-mode has no meaning at the
      // system root (no domain drilled), so it falls back to the system anchor.
      base =
        isEntityView && viewPath.length > 0
          ? `#${anchorId("entity", viewPath[viewPath.length - 1])}`
          : `#${anchorId("system", viewPath.length === 0 ? "root" : viewPath[viewPath.length - 1])}`;
      break;
    default: {
      const _exhaustive: never = activeView;
      throw new Error(`unhandled activeView: ${String(_exhaustive)}`);
    }
  }
  // `parseHash` decodes a highlight and ends it at `?`, so an id that holds either
  // character is written escaped.
  const highlight = highlightNodeId?.replace(/[%?]/g, encodeURIComponent);
  const withHighlight = highlight ? `${base}:${highlight}` : base;
  return filePath ? `${withHighlight}?file=${encodeURIComponent(filePath)}` : withHighlight;
}

/**
 * An org path starts with its organization, and the anchor names that and the
 * team (#4241). A path of one segment is a team without its organization, from
 * a share made before the payload carried one: the older anchor names it. So
 * does it when `orgPaths` opens the team by that one only: `T` in `x/y` and in
 * `x_y` share the anchor `x_y.T`, which opens the top level.
 */
function orgAnchor(viewPath: readonly string[], orgPaths?: OrgPaths): string {
  if (viewPath.length === 0) return anchorId("org", "root");
  const team = viewPath[viewPath.length - 1];
  const older = anchorId("org", team);
  if (viewPath.length === 1) return older;
  const anchor = orgAnchorId(viewPath[0], team);
  const opens = (written: string) =>
    samePath(orgPaths?.get(parseHash(`#${written}`)?.nodeId ?? "") ?? [], viewPath);
  return !opens(anchor) && opens(older) ? older : anchor;
}

/**
 * Convert a deep permalink {@link ShareTarget} (carried inside a shared
 * `#s=` payload, #1827) into the canonical `#krs-<view>-<node>:highlight`
 * hash. Reuses {@link buildHash} so the share path and the in-app navigation
 * path emit one grammar. The leaf `node` becomes the single-segment viewPath,
 * or follows the `organization` it is a team of;
 * `useHistoryNavigation` reconstructs the full path from it via the node-path
 * index on mount, exactly as a normal drill hash resolves.
 */
export function shareTargetToHash(target: ShareTarget): string {
  const { view, node, organization } = target;
  const path = view === "org" && organization && node ? [organization, node] : node ? [node] : [];
  return buildHash(view, path, {
    orgTree: target.orgTree ?? false,
    entityView: target.entityView ?? false,
    highlight: target.highlight ?? null,
  });
}

/**
 * The attribute a `:<highlight>` restored from the hash is matched against
 * (#2818). The hash carries no id space of its own; on the deploy view the
 * suffix is what the deploy-jump button and a share link write, a node id,
 * which the deploy view marks on the container realizing it. Every other view
 * marks nodes directly.
 */
export function hashHighlightAttribute(view: ActiveView): HighlightAttribute {
  return view === "deploy" ? "data-realized-node-id" : "data-node-id";
}

/**
 * Undo the percent-encoding of a fragment. A browser returns a non-ASCII
 * character of `location.hash` encoded (`編集` as `%E7%B7%A8%E9%9B%86`), and a
 * copied link carries that form too. A `%` that starts no valid sequence stays
 * as it is: the value comes from a URL anyone can write, so it must not throw.
 */
function decodeFragment(fragment: string): string {
  return fragment.replace(/(?:%[0-9a-fA-F]{2})+/g, (escaped) => {
    try {
      return decodeURIComponent(escaped);
    } catch {
      return escaped;
    }
  });
}

/**
 * Whether two hashes name the same place, whichever of them the browser encoded.
 * Compares what {@link parseHash} reads, so an encoded `:` (`#krs-system-A%3AB`,
 * node `A:B`) stays apart from a literal one (`#krs-system-A:B`, node `A` with
 * highlight `B`), and `+` and `%2B` in `?file=` name different files. A hash
 * that is not a karasu anchor is compared as written.
 */
export function isSameHash(a: string, b: string): boolean {
  const left = parseHash(a);
  const right = parseHash(b);
  if (!left || !right) return a === b;
  return (Object.keys(left) as (keyof typeof left)[]).every((key) => left[key] === right[key]);
}

export function samePath(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((segment, i) => segment === b[i]);
}

/**
 * Whether two org hashes spell one team two ways (`#krs-org-T` and
 * `#krs-org-A.T`, #4241) and agree in everything else. A hash that names no
 * team by `orgPaths` (not compiled yet, stale, or a shared anchor) is not
 * known to be the same place.
 */
export function isSameTeamHash(a: string, b: string, orgPaths: OrgPaths | undefined): boolean {
  const left = parseHash(a);
  const right = parseHash(b);
  if (left?.activeView !== "org" || right?.activeView !== "org") return false;
  const path = (nodeId: string | null) => (nodeId === null ? [] : (orgPaths?.get(nodeId) ?? []));
  const [from, to] = [path(left.nodeId), path(right.nodeId)];
  return (
    from.length > 0 &&
    samePath(from, to) &&
    left.isOrgTreeView === right.isOrgTreeView &&
    left.highlightNodeId === right.highlightNodeId &&
    left.filePath === right.filePath
  );
}

/**
 * Decodes a URL hash string into { activeView, nodeId, isOrgTreeView, highlightNodeId, filePath }.
 * nodeId is null for root and tree-view hashes.
 * highlightNodeId is extracted from the optional colon-suffixed segment (e.g. "#krs-deploy:ECommerce").
 * filePath is extracted from the optional `?file=<encoded>` suffix (Issue #811).
 * Returns null for unrecognized hashes.
 */
export function parseHash(hash: string): {
  activeView: ActiveView;
  nodeId: string | null;
  isOrgTreeView: boolean;
  isEntityView: boolean;
  highlightNodeId: string | null;
  filePath: string | null;
} | null {
  // Strip the `?file=` suffix first so it doesn't interfere with `:` parsing.
  let filePath: string | null = null;
  let core = hash;
  const queryIdx = hash.indexOf("?", 1);
  if (queryIdx !== -1) {
    const query = hash.slice(queryIdx + 1);
    core = hash.slice(0, queryIdx);
    const params = new URLSearchParams(query);
    const f = params.get("file");
    if (f) filePath = f;
  }

  // Extract optional highlight suffix: "#krs-deploy:ECommerce" → base="#krs-deploy", highlight="ECommerce"
  const colonIdx = core.indexOf(":", 1);
  let highlightNodeId: string | null = null;
  let base = core;
  if (colonIdx !== -1) {
    highlightNodeId = decodeFragment(core.slice(colonIdx + 1)) || null;
    base = core.slice(0, colonIdx);
  }
  // Decoded after the split, so an encoded `:` or `?` is not read as a separator.
  base = decodeFragment(base);

  // Exhaustive dispatch table — `satisfies Record<ActiveView, ...>` on
  // PARSE_DISPATCHERS makes adding a new ActiveView a compile error here as
  // well as in buildHash. Each dispatcher matches a disjoint prefix, so
  // iteration order is irrelevant.
  for (const view of Object.keys(PARSE_DISPATCHERS) as ActiveView[]) {
    const parsed = PARSE_DISPATCHERS[view](base);
    if (parsed) return { ...parsed, highlightNodeId, filePath };
  }
  return null;
}

type ParseResult = {
  activeView: ActiveView;
  nodeId: string | null;
  isOrgTreeView: boolean;
  isEntityView: boolean;
};

const PARSE_DISPATCHERS = {
  deploy: (base) =>
    base === "#krs-deploy"
      ? { activeView: "deploy", nodeId: null, isOrgTreeView: false, isEntityView: false }
      : null,
  matrix: (base) =>
    base === "#krs-matrix"
      ? { activeView: "matrix", nodeId: null, isOrgTreeView: false, isEntityView: false }
      : null,
  org: (base) => {
    if (base === "#krs-org-tree")
      return { activeView: "org", nodeId: null, isOrgTreeView: true, isEntityView: false };
    const m = base.match(/^#krs-org-(.+)$/);
    if (!m) return null;
    return {
      activeView: "org",
      nodeId: m[1] === "root" ? null : m[1],
      isOrgTreeView: false,
      isEntityView: false,
    };
  },
  system: (base) => {
    // The entity view is a system-view sub-mode keyed by the drilled domain id,
    // so its #krs-entity-<domainId> hash resolves to activeView "system" with
    // the entity sub-mode on. Checked before the plain system anchor.
    const em = base.match(/^#krs-entity-(.+)$/);
    if (em) {
      return {
        activeView: "system",
        nodeId: em[1] === "root" ? null : em[1],
        isOrgTreeView: false,
        isEntityView: true,
      };
    }
    const m = base.match(/^#krs-system-(.+)$/);
    if (!m) return null;
    return {
      activeView: "system",
      nodeId: m[1] === "root" ? null : m[1],
      isOrgTreeView: false,
      isEntityView: false,
    };
  },
} satisfies Record<ActiveView, (base: string) => ParseResult | null>;
