/** Placement of the org tree: every team card, and the member grid of each expanded team. */

import type { TeamNode, MemberNode } from "../types/ast.js";
import type { ResolvedStyles } from "../types/style.js";
import { teamKey } from "../types/group-key.js";
import { nodePathRefId } from "../parser/node-path.js";

// ---------------------------------------------------------------------------
// Layout constants
// ---------------------------------------------------------------------------

export const TEAM_W = 180;
export const TEAM_H = 64;
export const MEMBER_W = 140;
export const MEMBER_H = 52;
const H_GAP = 60; // horizontal gap between parent and children
export const V_GAP = 16; // vertical gap between sibling nodes
export const MEMBER_COL_GAP = 12;
export const MEMBER_ROW_GAP = 10;
const MEMBERS_PER_ROW = 3;
export const CANVAS_PADDING = 32;

// ---------------------------------------------------------------------------
// Layout types
// ---------------------------------------------------------------------------

export interface TreeNode {
  team: TeamNode;
  /** Organization first; tells two teams of one id apart (#4237). */
  path: readonly string[];
  x: number;
  y: number;
  /** Vertical span of this subtree (including children and member grid if expanded) */
  subtreeHeight: number;
  children: TreeNode[];
  /** Member grid node if team is expanded and has members */
  memberGrid: MemberGridNode | null;
}

export interface MemberGridNode {
  x: number;
  y: number;
  width: number;
  height: number;
  members: MemberNode[];
  /** Resolved column count for this team's member grid. */
  cols: number;
}

/** Whether the set names this team, by its `teamKey` or by its bare id. */
export function isTeamExpanded(expanded: ReadonlySet<string>, path: readonly string[]): boolean {
  return expanded.has(teamKey(path)) || expanded.has(path[path.length - 1]);
}

// ---------------------------------------------------------------------------
// Subtree height calculation
// ---------------------------------------------------------------------------

/**
 * Resolve the member-grid column count for a team. The org member grid is
 * already a bounded grid (default {@link MEMBERS_PER_ROW}), so unlike the
 * logical / deploy views it does not auto-balance — the span-of-control "one
 * wide row" symptom cannot occur here. Authors can still override the column
 * count with `grid-columns` on the team (e.g. to widen a flat roster).
 */
function memberCols(
  team: TeamNode,
  path: readonly string[],
  styles: ResolvedStyles | undefined,
): number {
  const own = styles?.orgLayoutHintsByPath.get(nodePathRefId(path));
  const hint = (own ?? styles?.layoutHints.get(team.id))?.gridColumns;
  return hint !== undefined && hint > 0 ? hint : MEMBERS_PER_ROW;
}

function memberGridHeight(count: number, cols: number): number {
  const rows = Math.ceil(count / cols);
  return rows * MEMBER_H + Math.max(0, rows - 1) * MEMBER_ROW_GAP;
}

function memberGridWidth(count: number, cols: number): number {
  const c = Math.min(count, cols);
  return c * MEMBER_W + Math.max(0, c - 1) * MEMBER_COL_GAP;
}

function calcSubtreeHeight(
  team: TeamNode,
  path: readonly string[],
  expandedIds: ReadonlySet<string>,
  styles?: ResolvedStyles,
): number {
  const subTeams = team.children.filter((c): c is TeamNode => c.kind === "team");
  const members = team.children.filter((c): c is MemberNode => c.kind === "member");

  const isExpanded = isTeamExpanded(expandedIds, path);

  let childrenBlockHeight = 0;

  if (subTeams.length > 0) {
    childrenBlockHeight = subTeams.reduce((sum, st, i) => {
      return (
        sum +
        calcSubtreeHeight(st, [...path, st.id], expandedIds, styles) +
        (i < subTeams.length - 1 ? V_GAP : 0)
      );
    }, 0);
  }

  if (isExpanded && members.length > 0) {
    const mh = memberGridHeight(members.length, memberCols(team, path, styles));
    if (subTeams.length > 0) {
      childrenBlockHeight += V_GAP + mh;
    } else {
      childrenBlockHeight = mh;
    }
  }

  return Math.max(TEAM_H, childrenBlockHeight);
}

// ---------------------------------------------------------------------------
// Tree layout — assign (x, y) to each node
// ---------------------------------------------------------------------------

export function layoutTree(
  team: TeamNode,
  path: readonly string[],
  x: number,
  topY: number,
  expandedIds: ReadonlySet<string>,
  styles?: ResolvedStyles,
): TreeNode {
  const subtreeHeight = calcSubtreeHeight(team, path, expandedIds, styles);
  const teamY = topY + (subtreeHeight - TEAM_H) / 2;

  const subTeams = team.children.filter((c): c is TeamNode => c.kind === "team");
  const members = team.children.filter((c): c is MemberNode => c.kind === "member");
  const isExpanded = isTeamExpanded(expandedIds, path);

  const childX = x + TEAM_W + H_GAP;
  const children: TreeNode[] = [];
  let memberGrid: MemberGridNode | null = null;

  let curY = topY;

  for (let i = 0; i < subTeams.length; i++) {
    const child = layoutTree(
      subTeams[i],
      [...path, subTeams[i].id],
      childX,
      curY,
      expandedIds,
      styles,
    );
    children.push(child);
    curY += child.subtreeHeight + (i < subTeams.length - 1 ? V_GAP : 0);
  }

  if (isExpanded && members.length > 0) {
    const cols = memberCols(team, path, styles);
    const mh = memberGridHeight(members.length, cols);
    const mw = memberGridWidth(members.length, cols);
    const gridY = subTeams.length > 0 ? curY + V_GAP : topY + (subtreeHeight - mh) / 2;
    memberGrid = { x: childX, y: gridY, width: mw, height: mh, members, cols };
  }

  return { team, path, x, y: teamY, subtreeHeight, children, memberGrid };
}

// ---------------------------------------------------------------------------
// Bounding box of entire tree
// ---------------------------------------------------------------------------

export function treeBounds(nodes: TreeNode[]): { width: number; height: number } {
  let maxX = 0;
  let maxY = 0;

  function walk(node: TreeNode) {
    maxX = Math.max(maxX, node.x + TEAM_W);
    maxY = Math.max(maxY, node.y + TEAM_H);
    if (node.memberGrid) {
      maxX = Math.max(maxX, node.memberGrid.x + node.memberGrid.width);
      maxY = Math.max(maxY, node.memberGrid.y + node.memberGrid.height);
    }
    for (const child of node.children) walk(child);
  }

  for (const root of nodes) walk(root);
  return { width: maxX, height: maxY };
}
