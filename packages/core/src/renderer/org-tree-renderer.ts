/**
 * Org Tree View renderer — left-right tree layout with Bezier connectors.
 *
 * Each top-level team is a root node. Sub-teams appear as children to the right.
 * When a team is "expanded", its members appear as a grid leaf node further to
 * the right (3 columns by default; overridable per team with `grid-columns`).
 * Multiple teams can be expanded simultaneously.
 *
 * For SVG export, pass forExport:true to render all teams fully expanded.
 */

import type { OrganizationBlock, MemberNode } from "../types/ast.js";
import type { ResolvedStyles, ResolvedEdgeStyle } from "../types/style.js";
import { el, escapeXml, diffStateAttr } from "./svg-builder.js";
import { ownsEdgeKey } from "../diff/org-view-diff.js";
import { nodePathRefId } from "../parser/node-path.js";
import { type DiagramPalette, type DiagramTheme, resolvePalette } from "./palette.js";
import { badgeChildren } from "./badge.js";
import { nodePathAttr, orgNodeStyle } from "./org-card.js";
import {
  CANVAS_PADDING,
  isTeamExpanded,
  layoutTree,
  MEMBER_COL_GAP,
  MEMBER_H,
  MEMBER_ROW_GAP,
  MEMBER_W,
  TEAM_H,
  TEAM_W,
  treeBounds,
  V_GAP,
  type MemberGridNode,
  type TreeNode,
} from "./org-tree-layout.js";
import { forEachTeam, teamKey } from "../types/group-key.js";
import { DEFAULT_EMPTY_STATE_LABELS, type EmptyStateLabels } from "./empty-state-labels.js";

// ---------------------------------------------------------------------------
// SVG rendering helpers
// ---------------------------------------------------------------------------

// Org-tree chrome defaults are theme-driven (see renderer/palette.ts).
// `treeDefaults(palette)` maps each card role onto a palette field so the
// whole tree follows the active theme.
const FONT = "system-ui, sans-serif";
const DEFAULT_EDGE_WIDTH = 1.5;

interface OrgTreeDefaults {
  teamFill: string;
  teamStroke: string;
  memberFill: string;
  memberStroke: string;
  textColor: string;
  subTextColor: string;
  edgeStroke: string;
  badgeFallback: string;
}

function treeDefaults(palette: DiagramPalette): OrgTreeDefaults {
  return {
    teamFill: palette.surfaceBg,
    teamStroke: palette.mutedBorder,
    memberFill: palette.canvasBg,
    memberStroke: palette.border,
    textColor: palette.textPrimary,
    subTextColor: palette.textSubtle,
    edgeStroke: palette.mutedBorder,
    badgeFallback: palette.badgeFallback,
  };
}

// ---------------------------------------------------------------------------
// Style resolution helpers
// ---------------------------------------------------------------------------

function resolveEdgeStyle(styles: ResolvedStyles | undefined): ResolvedEdgeStyle | null {
  return styles ? styles.defaultEdgeStyle : null;
}

function renderTreeTeamCard(
  node: TreeNode,
  isExpanded: boolean,
  styles: ResolvedStyles | undefined,
  diffState: string | undefined,
  defaults: OrgTreeDefaults,
): string {
  const { team, path, x, y } = node;
  const label = escapeXml(team.label ?? team.id);
  const members = team.children.filter((c): c is MemberNode => c.kind === "member");
  const memberCount = members.length;
  const countLabel = memberCount > 0 ? `${memberCount} member${memberCount !== 1 ? "s" : ""}` : "";

  const s = styles ? orgNodeStyle(styles, team.id, path) : null;
  const fill = s?.backgroundColor ?? defaults.teamFill;
  const stroke = s?.borderColor ?? defaults.teamStroke;
  const strokeWidth = s?.borderWidth ?? 1.5;
  const rx = s?.borderRadius ?? 8;
  const textColor = s?.color ?? defaults.textColor;
  const fontFamily = s?.fontFamily ?? FONT;
  const fontSize = s?.fontSize ?? 13;
  const fontWeight = s?.fontWeight ?? "bold";

  const parts: string[] = [
    el("rect", {
      width: TEAM_W,
      height: TEAM_H,
      fill,
      stroke,
      "stroke-width": strokeWidth,
      rx,
    }),
    el(
      "text",
      {
        x: TEAM_W / 2,
        y: memberCount > 0 ? 24 : 36,
        "text-anchor": "middle",
        fill: textColor,
        "font-family": fontFamily,
        "font-size": fontSize,
        "font-weight": fontWeight,
      },
      label,
    ),
  ];

  // Migration / deprecation badge (top-right), driven by the team's annotations
  // resolved into the team style — mirrors the system-diagram node badge (#1583).
  const badgeParts = badgeChildren(s ?? {}, TEAM_W - 12, 12, defaults.badgeFallback, true);
  if (badgeParts.length > 0) {
    parts.push(el("g", { "data-node-badge": escapeXml(team.id) }, ...badgeParts));
  }

  if (countLabel) {
    // Show expand/collapse indicator
    const indicator = isExpanded ? "▴" : "▾";
    parts.push(
      el(
        "text",
        {
          x: TEAM_W / 2,
          y: 44,
          "text-anchor": "middle",
          fill: defaults.subTextColor,
          "font-family": fontFamily,
          "font-size": 11,
        },
        `${countLabel} ${indicator}`,
      ),
    );
  }

  return el(
    "g",
    {
      transform: `translate(${x},${y})`,
      "data-team-id": escapeXml(team.id),
      "data-node-id": escapeXml(team.id),
      ...nodePathAttr(path),
      ...diffStateAttr(diffState),
      style: memberCount > 0 ? "cursor: pointer" : undefined,
    },
    ...parts,
  );
}

function renderTreeMemberCard(
  member: MemberNode,
  path: readonly string[],
  x: number,
  y: number,
  styles: ResolvedStyles | undefined,
  diffState: string | undefined,
  defaults: OrgTreeDefaults,
): string {
  const label = escapeXml(member.label ?? member.id);
  const details = [member.properties.slack, member.properties.github].filter(Boolean).join(" · ");

  const s = styles ? orgNodeStyle(styles, member.id, path) : null;
  const fill = s?.backgroundColor ?? defaults.memberFill;
  const stroke = s?.borderColor ?? defaults.memberStroke;
  const strokeWidth = s?.borderWidth ?? 1;
  const rx = s?.borderRadius ?? 6;
  const textColor = s?.color ?? defaults.textColor;
  const fontFamily = s?.fontFamily ?? FONT;
  const fontSize = s?.fontSize ?? 12;

  const parts: string[] = [
    el("rect", {
      width: MEMBER_W,
      height: MEMBER_H,
      fill,
      stroke,
      "stroke-width": strokeWidth,
      rx,
    }),
    el(
      "text",
      {
        x: MEMBER_W / 2,
        y: details ? 20 : 30,
        "text-anchor": "middle",
        fill: textColor,
        "font-family": fontFamily,
        "font-size": fontSize,
        "font-weight": s?.fontWeight ?? "normal",
      },
      label,
    ),
  ];

  if (details) {
    parts.push(
      el(
        "text",
        {
          x: MEMBER_W / 2,
          y: 38,
          "text-anchor": "middle",
          fill: defaults.subTextColor,
          "font-family": fontFamily,
          "font-size": 10,
        },
        escapeXml(details),
      ),
    );
  }

  return el(
    "g",
    {
      transform: `translate(${x},${y})`,
      "data-node-id": escapeXml(member.id),
      ...nodePathAttr(path),
      ...diffStateAttr(diffState),
    },
    ...parts,
  );
}

function renderMemberGrid(
  team: TreeNode,
  grid: MemberGridNode,
  styles: ResolvedStyles | undefined,
  options: RenderOrgTreeOptions,
  defaults: OrgTreeDefaults,
): string {
  const cards = grid.members.map((member, i) => {
    const col = i % grid.cols;
    const row = Math.floor(i / grid.cols);
    const mx = grid.x + col * (MEMBER_W + MEMBER_COL_GAP);
    const my = grid.y + row * (MEMBER_H + MEMBER_ROW_GAP);
    return renderTreeMemberCard(
      member,
      [...team.path, member.id],
      mx,
      my,
      styles,
      options.nodeDiffState?.get(member.id),
      defaults,
    );
  });
  return cards.join("");
}

function bezierConnector(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  styles: ResolvedStyles | undefined,
  defaults: OrgTreeDefaults,
): string {
  const e = resolveEdgeStyle(styles);
  const midX = (x1 + x2) / 2;
  return el("path", {
    d: `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`,
    fill: "none",
    stroke: e?.color ?? defaults.edgeStroke,
    "stroke-width": e?.strokeWidth ?? DEFAULT_EDGE_WIDTH,
  });
}

// ---------------------------------------------------------------------------
// Recursive SVG generation
// ---------------------------------------------------------------------------

function renderTreeNode(
  node: TreeNode,
  expandedIds: ReadonlySet<string>,
  elements: string[],
  styles: ResolvedStyles | undefined,
  options: RenderOrgTreeOptions,
  defaults: OrgTreeDefaults,
): void {
  const isExpanded = isTeamExpanded(expandedIds, node.path);

  // Connectors to sub-team children
  for (const child of node.children) {
    const x1 = node.x + TEAM_W;
    const y1 = node.y + TEAM_H / 2;
    const x2 = child.x;
    const y2 = child.y + TEAM_H / 2;
    elements.push(bezierConnector(x1, y1, x2, y2, styles, defaults));
  }

  // Connector to member grid
  if (node.memberGrid) {
    const x1 = node.x + TEAM_W;
    const y1 = node.y + TEAM_H / 2;
    const x2 = node.memberGrid.x;
    const y2 = node.memberGrid.y + node.memberGrid.height / 2;
    elements.push(bezierConnector(x1, y1, x2, y2, styles, defaults));
  }

  // Team card
  elements.push(
    renderTreeTeamCard(
      node,
      isExpanded,
      styles,
      options.nodeDiffState?.get(node.team.id),
      defaults,
    ),
  );

  // Owns-edge badges (invisible but carrying data-diff-state for diff mode).
  const ownsEdges = options.edgeDiffState;
  if (ownsEdges) {
    for (const ref of node.team.properties.owns) {
      // Diff keys carry the author-written notation, encoded injectively
      // (#2088, #2819).
      const serviceId = nodePathRefId(ref);
      const state = ownsEdges.get(ownsEdgeKey(node.team.id, serviceId));
      if (state) {
        elements.push(
          el("g", {
            "data-owned-service": serviceId,
            "data-team-id": escapeXml(node.team.id),
            "data-diff-state": state,
          }),
        );
      }
    }
  }

  // Member grid
  if (node.memberGrid) {
    elements.push(renderMemberGrid(node, node.memberGrid, styles, options, defaults));
  }

  // Recurse into sub-teams
  for (const child of node.children) {
    renderTreeNode(child, expandedIds, elements, styles, options, defaults);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Every team id, nested ones included. In an expanded set, one bare id opens each
 * team that has it, except an id spelled like a `teamKey` (see `namesTeam`).
 */
export function collectAllTeamIds(organizations: OrganizationBlock[]): string[] {
  const ids: string[] = [];
  forEachTeam(organizations, (team) => ids.push(team.id));
  return ids;
}

function everyTeamKey(organizations: OrganizationBlock[]): Set<string> {
  const keys = new Set<string>();
  forEachTeam(organizations, (_team, path) => keys.add(teamKey(path)));
  return keys;
}

export interface RenderOrgTreeOptions {
  /** When true, strip interactive data attributes (for static SVG export). */
  forExport?: boolean;
  /**
   * Resolved styles from .krs.style files.
   * When provided, team and member cards use the resolved node styles
   * (background-color, color, border-color, etc.) instead of hardcoded defaults.
   * The `team` and `member` selectors in .krs.style apply to tree view nodes.
   */
  styles?: ResolvedStyles;
  /** Diff state per team / member id — rendered as `data-diff-state` attributes. */
  nodeDiffState?: Map<string, string>;
  /** Diff state per `ownsEdgeKey(teamId, serviceId)` — rendered as invisible marker `<g>` elements. */
  edgeDiffState?: Map<string, string>;
  /** Diagram theme. Drives the chrome palette. Defaults to `"dark"`. */
  theme?: DiagramTheme;
  /** Locale-dependent empty-state labels, injected by the caller (docs/spec/i18n.md). */
  emptyStateLabels?: EmptyStateLabels;
}

/**
 * Render the full org hierarchy as a left-right tree SVG.
 *
 * @param organizations - Parsed organization blocks
 * @param expandedTeamIds - Teams whose members are shown, each by its `teamKey`; a bare
 *   team id stands for every team of that id
 * @param styles - Resolved node styles
 * @param options - Rendering options
 */
export function renderOrgTreeView(
  organizations: OrganizationBlock[],
  expandedTeamIds: ReadonlySet<string>,
  options: RenderOrgTreeOptions = {},
): string {
  const { styles } = options;
  const palette = resolvePalette(options.theme);
  const defaults = treeDefaults(palette);
  const allTopTeams = organizations.flatMap((org) =>
    org.teams.map((team) => ({ team, path: [org.id, team.id] })),
  );

  if (allTopTeams.length === 0) {
    return el(
      "svg",
      { xmlns: "http://www.w3.org/2000/svg", viewBox: "0 0 200 100", width: 200, height: 100 },
      el("rect", { width: 200, height: 100, fill: palette.canvasBg }),
      el(
        "text",
        {
          x: 100,
          y: 50,
          "text-anchor": "middle",
          fill: palette.emptyStateText,
          "font-family": FONT,
          "font-size": 13,
        },
        escapeXml(options.emptyStateLabels?.orgNoTeams ?? DEFAULT_EMPTY_STATE_LABELS.orgNoTeams),
      ),
    );
  }

  // For export, treat every team as expanded.
  const expandedIds = options.forExport ? everyTeamKey(organizations) : expandedTeamIds;

  // Layout each top-level team as an independent tree root, stacked vertically
  const roots: TreeNode[] = [];
  let curY = CANVAS_PADDING;
  allTopTeams.forEach(({ team, path }, i) => {
    const root = layoutTree(team, path, CANVAS_PADDING, curY, expandedIds, styles);
    roots.push(root);
    curY += root.subtreeHeight + (i < allTopTeams.length - 1 ? V_GAP * 3 : 0);
  });

  const totalWidth = treeBounds(roots).width + CANVAS_PADDING;
  const totalHeight = curY + CANVAS_PADDING;

  const elements: string[] = [
    el("rect", { width: totalWidth, height: totalHeight, fill: palette.canvasBg }),
  ];
  for (const root of roots) {
    renderTreeNode(root, expandedIds, elements, styles, options, defaults);
  }

  return el(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: `0 0 ${totalWidth} ${totalHeight}`,
      width: totalWidth,
      height: totalHeight,
    },
    ...elements,
  );
}
