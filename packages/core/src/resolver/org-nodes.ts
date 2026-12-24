import type { OrganizationBlock } from "../types/ast.js";
import type { StyleSelector } from "../types/style.js";
import { forEachTeam } from "../types/group-key.js";

/** A team or member as the style cascade sees it. */
export interface OrgNodeDescriptor {
  id: string;
  /** Organization first: ids repeat across organizations, and members' across teams (#4237). */
  path: string[];
  kind: "team" | "member";
  annotations: string[];
}

export function collectOrgNodes(organizations: OrganizationBlock[]): OrgNodeDescriptor[] {
  const nodes: OrgNodeDescriptor[] = [];
  forEachTeam(organizations, (team, path) => {
    nodes.push({ id: team.id, path, kind: "team", annotations: team.annotations });
    for (const child of team.children) {
      if (child.kind !== "member") continue;
      nodes.push({ id: child.id, path: [...path, child.id], kind: "member", annotations: [] });
    }
  });
  return nodes;
}

export function orgNodeSelectorMatches(node: OrgNodeDescriptor, sel: StyleSelector): boolean {
  // An id narrows the match, it does not short-circuit it. `#<id>` on its own
  // still reaches whatever answers to that id, because nothing else in the
  // selector constrains it; `team#<id>` (#2269) additionally has to agree on the
  // kind. Returning early here would make the compound as wide as the bare form.
  if (sel.id && sel.id !== node.id) return false;
  if (sel.nodeType === "edge") return false;
  if (sel.nodeType && sel.nodeType !== node.kind) return false;
  // Org nodes carry no tags, so tag selectors never match. Same for `facets`:
  // the property is on logical nodes, not on `team` / `member`.
  if (sel.tags.length > 0) return false;
  if (sel.facets.length > 0) return false;
  // Annotation selectors (e.g. the default-style `@migration_target` / `@deprecated`
  // badge rules) match a team carrying every required annotation — same semantics
  // as nodeSelectorMatches, so org teams get migration/deprecation badges too (#1583).
  if (sel.annotations.length > 0) {
    if (!sel.annotations.every((a) => node.annotations.includes(a))) return false;
  }
  if (!sel.nodeType && !sel.id && sel.annotations.length === 0) return false;
  return true;
}
