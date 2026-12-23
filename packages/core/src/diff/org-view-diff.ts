import type { MemberNode, NodeIdPath, OrganizationBlock, TeamNode } from "../types/ast.js";
import { nodePathRefId } from "../parser/node-path.js";
import { quotedIdLiteral } from "../formatter/quote-id.js";
import {
  extractOrgView,
  resolveTeamChain,
  type OrgViewSlice,
  type ResolvedTeamChain,
} from "../view/org-view-extract.js";
import type { ViewPath } from "../view/view-slice.js";
import type { DiffState, EdgeDiffMeta, NodeDiffMeta } from "./view-diff.js";

export interface DiffedOrgView {
  /** Union OrgViewSlice — passed to the existing org renderer. */
  slice: OrgViewSlice;
  /** Diff state keyed by team or member id. */
  nodes: Map<string, NodeDiffMeta>;
  /** Diff state keyed by `ownsEdgeKey(teamId, ref)`. */
  edges: Map<string, EdgeDiffMeta>;
  /**
   * The same two maps for each top-level team on its own. Two organizations can
   * each have a team of one id, and the maps above hold one of them (#4149).
   * Absent below the top level, where every card is of one organization.
   */
  byTeam?: ReadonlyMap<TeamNode, Pick<DiffedOrgView, "nodes" | "edges">>;
  /**
   * The focused team's before-side path, when both sides have one. It differs
   * from `slice.focusedPath` when the team's organization does (#4237).
   */
  beforeFocusedPath?: readonly string[];
}

/**
 * Key used by the org-view diff to identify a team → owned-node edge. `ref`
 * is the author-written reference encoded (`nodePathRefId`) — the diff compares
 * notation, not resolution, so `owns Payment` vs `owns Shop.Payment` is a
 * remove + add (#2088), and `owns Shop.Api` vs `owns "Shop.Api"` are two
 * edges, not one (#2819).
 *
 * Both halves may carry the `#owns#` separator (a team id is a quoted id like
 * any other), so a team id that would make the join ambiguous (it carries `#`,
 * or the `"` / `\` the quoted form is built from) is wrapped in the `.krs`
 * string-literal form. A bare team id then ends at its first `#` and a quoted
 * one at its closing quote, so the key splits one way only; the ref is
 * everything after the separator and may hold anything. Every other team id
 * keeps the `${teamId}#owns#${ref}` it always had.
 */
export function ownsEdgeKey(teamId: string, ref: string): string {
  const team = /[#"\\]/.test(teamId) ? quotedIdLiteral(teamId) : teamId;
  return `${team}#owns#${ref}`;
}

function setDescriptiveStateForTeam(
  team: TeamNode,
  state: "added" | "removed",
  nodes: Map<string, NodeDiffMeta>,
  edges: Map<string, EdgeDiffMeta>,
): void {
  nodes.set(team.id, { state });
  for (const ref of team.properties.owns) {
    edges.set(ownsEdgeKey(team.id, nodePathRefId(ref)), { state });
  }
  for (const child of team.children) {
    if (child.kind === "team") {
      setDescriptiveStateForTeam(child, state, nodes, edges);
    } else {
      nodes.set(child.id, { state });
    }
  }
}

function commonChanges(
  before: TeamNode | MemberNode,
  after: TeamNode | MemberNode,
): NodeDiffMeta["changes"] | undefined {
  const out: NonNullable<NodeDiffMeta["changes"]> = {};
  if ((before.label ?? "") !== (after.label ?? "")) {
    out.label = { before: before.label, after: after.label };
  }
  const beforeDesc = before.properties.description;
  const afterDesc = after.properties.description;
  if ((beforeDesc ?? "") !== (afterDesc ?? "")) {
    out.description = { before: beforeDesc, after: afterDesc };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function diffOwns(
  teamId: string,
  beforeOwns: readonly NodeIdPath[],
  afterOwns: readonly NodeIdPath[],
  edges: Map<string, EdgeDiffMeta>,
): { merged: NodeIdPath[]; anyChanged: boolean } {
  const beforeSet = new Set(beforeOwns.map(nodePathRefId));
  const merged: NodeIdPath[] = [...afterOwns];
  const seen = new Set<string>();
  let anyChanged = false;

  for (const ref of afterOwns) {
    const key = nodePathRefId(ref);
    const state: DiffState = beforeSet.has(key) ? "unchanged" : "added";
    if (state === "added") anyChanged = true;
    edges.set(ownsEdgeKey(teamId, key), { state });
    seen.add(key);
  }
  for (const ref of beforeOwns) {
    const key = nodePathRefId(ref);
    if (seen.has(key)) continue;
    edges.set(ownsEdgeKey(teamId, key), { state: "removed" });
    anyChanged = true;
    merged.push(ref);
  }
  return { merged, anyChanged };
}

function mergeChildren(
  before: readonly (TeamNode | MemberNode)[],
  after: readonly (TeamNode | MemberNode)[],
  nodes: Map<string, NodeDiffMeta>,
  edges: Map<string, EdgeDiffMeta>,
): (TeamNode | MemberNode)[] {
  const beforeById = new Map(before.map((c) => [c.id, c]));
  const merged: (TeamNode | MemberNode)[] = [];
  const seen = new Set<string>();

  for (const child of after) {
    const prev = beforeById.get(child.id);
    if (prev === undefined) {
      if (child.kind === "team") {
        setDescriptiveStateForTeam(child, "added", nodes, edges);
      } else {
        nodes.set(child.id, { state: "added" });
      }
      merged.push(child);
    } else if (child.kind === "team" && prev.kind === "team") {
      merged.push(mergeTeam(prev, child, nodes, edges));
    } else if (child.kind === "member" && prev.kind === "member") {
      const changes = commonChanges(prev, child);
      nodes.set(child.id, { state: changes ? "changed" : "unchanged", changes });
      merged.push(child);
    } else {
      // Kind flipped (team ↔ member) with the same id. Keep only the
      // after-side shape in the merged tree so the SVG stays well-formed
      // (no duplicate data-node-id="X"); mark the node as `changed` and
      // record the kind change for detail panels to surface.
      if (prev.kind === "team") {
        // Clear any owns edges the removed team carried; the merged node is a member.
        for (const ref of prev.properties.owns) {
          edges.set(ownsEdgeKey(prev.id, nodePathRefId(ref)), { state: "removed" });
        }
      }
      if (child.kind === "team") {
        for (const ref of child.properties.owns) {
          edges.set(ownsEdgeKey(child.id, nodePathRefId(ref)), { state: "added" });
        }
      }
      nodes.set(child.id, { state: "changed" });
      merged.push(child);
    }
    seen.add(child.id);
  }
  for (const child of before) {
    if (seen.has(child.id)) continue;
    if (child.kind === "team") {
      setDescriptiveStateForTeam(child, "removed", nodes, edges);
    } else {
      nodes.set(child.id, { state: "removed" });
    }
    merged.push(child);
  }
  return merged;
}

function mergeTeam(
  before: TeamNode,
  after: TeamNode,
  nodes: Map<string, NodeDiffMeta>,
  edges: Map<string, EdgeDiffMeta>,
): TeamNode {
  const owns = diffOwns(after.id, before.properties.owns, after.properties.owns, edges);
  const mergedChildren = mergeChildren(before.children, after.children, nodes, edges);
  const scalarChanges = commonChanges(before, after);

  const changes: NodeDiffMeta["changes"] = { ...(scalarChanges ?? {}) };
  const changed = owns.anyChanged || Boolean(scalarChanges);
  nodes.set(after.id, {
    state: changed ? "changed" : "unchanged",
    changes: Object.keys(changes).length > 0 ? changes : undefined,
  });

  return {
    ...after,
    properties: { ...after.properties, owns: owns.merged },
    children: mergedChildren,
  };
}

/** Key of a top-level team across the two sides: its organization and id, or its id alone. */
function teamKey(slice: OrgViewSlice, team: TeamNode): string {
  return nodePathRefId(slice.teamPaths?.get(team) ?? [team.id]);
}

/**
 * The before-side team each after-side top-level team is compared with: the one
 * at its own path (#4149), else one of its id that no team is at the path of,
 * so a team still compares with itself when it moved to another organization or
 * its organization was renamed.
 */
function pairTopLevelTeams(before: OrgViewSlice, after: OrgViewSlice): Map<TeamNode, TeamNode> {
  const left = new Set(before.teams);
  const pairs = new Map<TeamNode, TeamNode>();
  const pair = (matches: (prev: TeamNode, team: TeamNode) => boolean): void => {
    for (const team of after.teams) {
      if (pairs.has(team)) continue;
      const prev = [...left].find((t) => matches(t, team));
      if (!prev) continue;
      pairs.set(team, prev);
      left.delete(prev);
    }
  };
  pair((prev, team) => teamKey(before, prev) === teamKey(after, team));
  pair((prev, team) => prev.id === team.id);
  return pairs;
}

/**
 * The path that reaches, on each side, the team `path` names on the other. They
 * differ only when the team's organization does (see {@link pairTopLevelTeams});
 * a side that has no such team gets the root path.
 */
function orgDiffPaths(
  before: OrganizationBlock[],
  after: OrganizationBlock[],
  path: ViewPath,
): { before: ViewPath; after: ViewPath } {
  // Only a match that read `path[0]` as the organization counts (it has one team
  // fewer than `path` has segments): a side without that organization may still
  // have a team of its id.
  const find = (organizations: OrganizationBlock[]): ResolvedTeamChain | null => {
    const found = resolveTeamChain(organizations, path);
    return found && found.teams.length < path.length ? found : null;
  };
  const inBefore = find(before);
  const inAfter = find(after);
  if (!inBefore === !inAfter) return { before: path, after: path };

  const beforeRoot = extractOrgView(before, []);
  const afterRoot = extractOrgView(after, []);
  const pairs = [...pairTopLevelTeams(beforeRoot, afterRoot)];
  const [topId, ...rest] = (inAfter ?? inBefore)!.path.slice(1);
  const orgId = (inAfter ?? inBefore)!.path[0];
  const named = nodePathRefId([orgId, topId]);
  if (inAfter) {
    const prev = pairs.find(([team]) => teamKey(afterRoot, team) === named)?.[1];
    const base = prev && beforeRoot.teamPaths?.get(prev);
    return { before: base ? [...base, ...rest] : [], after: path };
  }
  const next = pairs.find(([, prev]) => teamKey(beforeRoot, prev) === named)?.[0];
  const base = next && afterRoot.teamPaths?.get(next);
  return { before: path, after: base ? [...base, ...rest] : [] };
}

function mergeTopLevelTeams(
  before: OrgViewSlice,
  after: OrgViewSlice,
): Required<Omit<DiffedOrgView, "beforeFocusedPath">> {
  const pairs = pairTopLevelTeams(before, after);
  const nodes: DiffedOrgView["nodes"] = new Map();
  const edges: DiffedOrgView["edges"] = new Map();
  const byTeam = new Map<TeamNode, Pick<DiffedOrgView, "nodes" | "edges">>();
  const teamPaths = new Map<TeamNode, string[]>();

  const add = (
    side: OrgViewSlice,
    team: TeamNode,
    merge: (own: Pick<DiffedOrgView, "nodes" | "edges">) => TeamNode,
  ): void => {
    const own = { nodes: new Map(), edges: new Map() };
    const merged = merge(own);
    byTeam.set(merged, own);
    const path = side.teamPaths?.get(team);
    if (path) teamPaths.set(merged, path);
    for (const [id, meta] of own.nodes) nodes.set(id, meta);
    for (const [key, meta] of own.edges) edges.set(key, meta);
  };

  for (const team of after.teams) {
    add(after, team, (own) => {
      const prev = pairs.get(team);
      if (prev) return mergeTeam(prev, team, own.nodes, own.edges);
      setDescriptiveStateForTeam(team, "added", own.nodes, own.edges);
      return team;
    });
  }
  const paired = new Set(pairs.values());
  for (const team of before.teams) {
    if (paired.has(team)) continue;
    add(before, team, (own) => {
      setDescriptiveStateForTeam(team, "removed", own.nodes, own.edges);
      return team;
    });
  }
  const teams = [...byTeam.keys()];
  return {
    slice: { teams, focusedTeam: null, ancestorChain: [], teamPaths },
    nodes,
    edges,
    byTeam,
  };
}

/** The paths of a drilled level's child teams, all below the focused team's own path. */
function childTeamPaths(
  teams: readonly TeamNode[],
  ...sides: OrgViewSlice[]
): OrgViewSlice["teamPaths"] {
  const paths = new Map<TeamNode, string[]>();
  for (const team of teams) {
    for (const side of sides) {
      const own = side.teams.find((t) => t.id === team.id);
      const path = own && side.teamPaths?.get(own);
      if (path && !paths.has(team)) paths.set(team, path);
    }
  }
  return paths;
}

/**
 * Produce a union OrgViewSlice of two org view slices plus per-element diff state.
 *
 * The merged slice contains every team / member / owns relationship from either
 * side so the existing org renderer can lay out a single tree in which unchanged
 * elements have stable positions while added / removed elements appear in context.
 *
 * When both sides have `focusedTeam` with the same id, their children are merged.
 * When only one side has a focused team (e.g. the team was added or removed between
 * the two snapshots) the present side is used as the focus and the other is treated
 * as fully added / removed.
 */
export function diffOrgViewSlices(before: OrgViewSlice, after: OrgViewSlice): DiffedOrgView {
  if (before.focusedTeam === null && after.focusedTeam === null) {
    return mergeTopLevelTeams(before, after);
  }

  const nodes = new Map<string, NodeDiffMeta>();
  const edges = new Map<string, EdgeDiffMeta>();

  if (before.focusedTeam && after.focusedTeam && before.focusedTeam.id === after.focusedTeam.id) {
    const mergedFocused = mergeTeam(before.focusedTeam, after.focusedTeam, nodes, edges);
    const teams = mergedFocused.children.filter((c): c is TeamNode => c.kind === "team");
    return {
      slice: {
        teams,
        focusedTeam: mergedFocused,
        focusedPath: after.focusedPath,
        ancestorChain: after.ancestorChain,
        teamPaths: childTeamPaths(teams, after, before),
      },
      nodes,
      edges,
      beforeFocusedPath: before.focusedPath,
    };
  }

  // Fallback: one side has a focused team the other doesn't.
  const focused = after.focusedTeam ?? before.focusedTeam;
  if (focused === null) {
    // Shouldn't happen given the checks above, but be defensive.
    return {
      slice: { teams: after.teams, focusedTeam: null, ancestorChain: after.ancestorChain },
      nodes,
      edges,
    };
  }
  const state: "added" | "removed" = after.focusedTeam ? "added" : "removed";
  setDescriptiveStateForTeam(focused, state, nodes, edges);
  return {
    slice: {
      teams: focused.children.filter((c): c is TeamNode => c.kind === "team"),
      focusedTeam: focused,
      focusedPath: (after.focusedTeam ? after : before).focusedPath,
      ancestorChain: (after.focusedTeam ? after : before).ancestorChain,
      teamPaths: (after.focusedTeam ? after : before).teamPaths,
    },
    nodes,
    edges,
  };
}

/** The org view both sides of a diff draw at `path`, merged by {@link diffOrgViewSlices}. */
export function diffOrgViews(
  before: OrganizationBlock[],
  after: OrganizationBlock[],
  path: ViewPath,
): DiffedOrgView {
  const paths = orgDiffPaths(before, after, path);
  return diffOrgViewSlices(
    extractOrgView(before, paths.before),
    extractOrgView(after, paths.after),
  );
}
