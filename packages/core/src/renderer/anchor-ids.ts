import { collectDeclaredNodePaths } from "../parser/reference-validation.js";
import type { KrsFile, OrgNode } from "../types/ast.js";
import { forEachTeam } from "../types/group-key.js";
import { buildOrgPathIndex } from "../view/org-view-extract.js";
import { orgAnchorSegment, sanitizeId } from "./svg-renderer.js";

/** Every id of the model an anchor can name, by the anchors' namespace. */
export interface ModelAnchorIds {
  /**
   * `#krs-system-<id>` and `#krs-entity-<id>`: each node of the logical and
   * physical tree, usecases and entities included.
   */
  system: string[];
  /** `#krs-org-<id>`, the form read for older links: each organization, team and member. */
  org: string[];
}

/**
 * Every id of the model an anchor can name, listed once each in declaration
 * order. A team and a service are in different lists: `#krs-system-a_b` and
 * `#krs-org-a_b` are different anchors, as the static bundle has them.
 *
 * `nodePathIndex` is no substitute: it leaves out usecases (#4189), so an id
 * it holds can share its anchor with one it does not (#4138).
 */
export function modelAnchorIds(file: KrsFile): ModelAnchorIds {
  const org = new Set<string>();
  const walk = (nodes: readonly OrgNode[]): void => {
    for (const node of nodes) {
      org.add(node.id);
      walk(node.children);
    }
  };
  for (const block of file.organizations) {
    org.add(block.id);
    walk(block.teams);
  }
  return { system: [...collectDeclaredNodePaths(file).keys()], org: [...org] };
}

/**
 * The id each anchor's `<id>` (`krs-<view>-<id>`) names: the one id of `ids`
 * that `sanitizeId` turns into it. A hash carries the anchor form, so
 * `受注・発注` arrives as `受注_発注` and is found under that key.
 *
 * `null` when two ids share the anchor (`a/b` and `a_b`): the anchor cannot say
 * which one it was written for, and opening the other would show the wrong node
 * (`drill-anchor-shared`).
 */
export function anchorIdIndex(ids: Iterable<string>): Map<string, string | null> {
  const index = new Map<string, string | null>();
  for (const id of new Set(ids)) {
    const anchor = sanitizeId(id);
    index.set(anchor, index.has(anchor) ? null : id);
  }
  return index;
}

/**
 * The path index a hash's node is looked up in (#4138). A hash names a node by
 * its anchor form (`受注_発注` for `受注・発注`), so each id of `index` is kept
 * under that form as well as under its own. An anchor that two ids of the model
 * share (`ids`, usecases included) opens the top level (`[]`): it cannot say
 * which of them it was made for, and the other must not open.
 */
export function anchorPathIndex(
  index: ReadonlyMap<string, string[]>,
  ids: readonly string[],
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [anchor, id] of anchorIdIndex([...ids, ...index.keys()])) {
    const path = id === null ? [] : index.get(id);
    if (path === undefined) continue;
    out.set(anchor, path);
    if (id !== null) out.set(id, path);
  }
  return out;
}

/**
 * The full path each `<id>` of an org anchor opens, in both forms (#4241):
 *
 * - `<organization>.<team>`, which every team's link is written in. When two
 *   teams differ only in characters `sanitizeId` replaces, it opens the top
 *   level, like any shared anchor (`drill-anchor-shared`).
 * - `<team>`, read for links made before: the team {@link buildOrgPathIndex}
 *   gives the bare id. It opens what it always has.
 *
 * The two overlap only for a hash written by hand with an unsanitized id
 * (`team "A.T"`); the first form wins there.
 *
 * @param ids Every id of the org view (`ModelAnchorIds.org`).
 */
export function buildOrgAnchorIndex(
  organizations: KrsFile["organizations"],
  ids: readonly string[],
): Map<string, string[]> {
  const index = anchorPathIndex(buildOrgPathIndex(organizations), ids);
  const teams = new Map<string, { path: string[]; drillable: boolean }>();
  forEachTeam(organizations, (team, path) => {
    const segment = orgAnchorSegment(path[0], team.id);
    const drillable = team.children.length > 0;
    const found = teams.get(segment);
    if (found === undefined) {
      teams.set(segment, { path, drillable });
    } else if (found.path.length > 0) {
      const same = found.path[0] === path[0] && found.path[found.path.length - 1] === team.id;
      if (!same) teams.set(segment, { path: [], drillable: true });
      // A repeated team id (`duplicate-team-id`): the one the static bundle writes a level for.
      else if (drillable && !found.drillable) teams.set(segment, { path, drillable });
    }
  });
  for (const [segment, { path }] of teams) index.set(segment, path);
  return index;
}
