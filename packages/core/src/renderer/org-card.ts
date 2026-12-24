import type { DiffStateMaps } from "../diff/diff-state-maps.js";
import type { LegendUsage } from "../legend/usage.js";
import { nodePathRefId } from "../parser/node-path.js";
import type { LegendBlock, MemberNode, TeamNode } from "../types/ast.js";
import type { ResolvedNodeStyle, ResolvedStyles, StyleSheet } from "../types/style.js";
import type { OrgViewSlice } from "../view/org-view-extract.js";
import type { EmptyStateLabels } from "./empty-state-labels.js";
import type { DiagramTheme } from "./palette.js";

export interface RenderOrgOptions {
  /** Diff state per team / member id. */
  nodeDiffState?: Map<string, string>;
  /** Diff state per `ownsEdgeKey(teamId, serviceId)`. */
  edgeDiffState?: Map<string, string>;
  /**
   * The two maps above for one top-level team card, where another
   * organization's team can have the same id (#4149). Read before them.
   */
  teamDiffState?: ReadonlyMap<TeamNode, DiffStateMaps>;
  /** Localized empty-state labels. English fallback when omitted. */
  emptyLabels?: EmptyStateLabels;
  /** Legend blocks (Issue #887). Filtered by scope === "org" or unset. */
  legends?: LegendBlock[];
  /** Resolved style sheets for legend `ref` color resolution. */
  styleSheets?: StyleSheet[];
  /** Tag/annotation/id/kind usage for legend fallback resolution (Issue #999). */
  legendUsage?: LegendUsage;
  /** Diagram theme. Drives the chrome palette. Defaults to `"dark"`. */
  theme?: DiagramTheme;
}

/** The path of a team's card, by which a click drills into this team and not a same-id one (#4149). */
export function nodePathAttr(path: readonly string[] | undefined): Record<string, string> {
  return path ? { "data-node-path": nodePathRefId(path) } : {};
}

/** The anchor a team's card links to; the key is `linkKey` of the org drill-down. */
export function childLevelLink(
  team: TeamNode,
  slice: OrgViewSlice,
  childLevelLinks: Map<string, string> | undefined,
): string | undefined {
  const path = slice.teamPaths?.get(team);
  return childLevelLinks?.get(path ? nodePathRefId(path) : team.id);
}

/** The full path of a card's team or member, or `undefined` on a slice built by hand. */
export function orgCardPath(
  node: TeamNode | MemberNode,
  slice: OrgViewSlice,
): readonly string[] | undefined {
  if (node.kind === "team") return slice.teamPaths?.get(node);
  return slice.focusedPath && [...slice.focusedPath, node.id];
}

/** A team's or member's own style; the bare id answers only where the path does not (#4237). */
export function orgNodeStyle(
  styles: ResolvedStyles,
  id: string,
  path: readonly string[] | undefined,
): ResolvedNodeStyle {
  return (
    (path && styles.orgNodesByPath.get(nodePathRefId(path))) ??
    styles.nodes.get(id) ??
    styles.defaultNodeStyle
  );
}

/** {@link orgNodeStyle} for the cards of one level. */
export function styleReader(
  slice: OrgViewSlice,
  styles: ResolvedStyles,
): (node: TeamNode | MemberNode) => ResolvedNodeStyle {
  return (node) => orgNodeStyle(styles, node.id, orgCardPath(node, slice));
}
