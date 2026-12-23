import { collectDeclaredNodePaths } from "../parser/reference-validation.js";
import type { KrsFile, OrgNode } from "../types/ast.js";
import { sanitizeId } from "./svg-renderer.js";

/** Every id of the model an anchor can name, by the anchors' namespace. */
export interface ModelAnchorIds {
  /**
   * `#krs-system-<id>` and `#krs-entity-<id>`: each node of the logical and
   * physical tree, usecases and entities included.
   */
  system: string[];
  /** `#krs-org-<id>`: each organization, team and member. */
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
