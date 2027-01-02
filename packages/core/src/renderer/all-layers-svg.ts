import { withSharedPictures } from "./corner-pictogram.js";
import type { KrsFile, TeamNode, HierarchyNode, Diagnostic } from "../types/ast.js";
import { resolveFacetOverlay } from "./facet-overlay.js";
import type { StyleSheet } from "../types/style.js";
import type { Warning } from "../types/warnings.js";
import type { DisplayMode } from "./layout-types.js";
import { createViewExtractor } from "../view/view-extract.js";
import type { ViewSlice } from "../view/view-slice.js";
import { withUnassignedSystem } from "../view/unassigned-system.js";
import { extractOrgView, type OrgViewSlice } from "../view/org-view-extract.js";
import { render, legendScopeForLogicalSlice } from "./svg-renderer.js";
import type { RenderOptions } from "./render-options.js";
import { buildGroupLabelIndex, buildTeamLabelIndex, declaredGroupOrderOf } from "./group-labels.js";
import { renderOrgView } from "./org-renderer.js";
import { escapeXml } from "./svg-builder.js";
import { pageStyles, resolveStyles } from "../resolver/style-resolver.js";
import { collectLegendUsage } from "../legend/usage.js";
import { getBuiltinStyleSheet, type AnnotationBadgeLabels } from "../builtins/default-style.js";
import { withDisplayModeSheet } from "../builtins/display-mode-sheets.js";
import { StyleParser, unplacedStyleDiagnostics } from "../parser/style-parser.js";
import { DEFAULT_EMPTY_STATE_LABELS, type EmptyStateLabels } from "./empty-state-labels.js";
import { type DiagramTheme, resolvePalette } from "./palette.js";
import "../renderer/shapes.js"; // ensure built-in shapes are registered
import { physicalTargetsOf } from "../spec/infra-index.js";

function buildOrgPlaceholderSvg(labels?: EmptyStateLabels, theme?: DiagramTheme): string {
  const text = escapeXml(labels?.orgPlaceholder ?? DEFAULT_EMPTY_STATE_LABELS.orgPlaceholder);
  const palette = resolvePalette(theme);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><text x="100" y="50" text-anchor="middle" fill="${palette.emptyStateText}" font-family="sans-serif">${text}</text></svg>`;
}

/**
 * Builds the system-side "no diagram" placeholder SVG.
 * `fluid: true` emits `width="100%" height="100%"` for callers that embed the
 * SVG in a layout container (drill-down, bundled all-views); the default emits
 * fixed `200×100` for the standalone all-layers export.
 */
export function buildNoDiagramSvg(
  labels?: EmptyStateLabels,
  fluid = false,
  theme?: DiagramTheme,
): string {
  const text = escapeXml(labels?.systemNoDiagram ?? DEFAULT_EMPTY_STATE_LABELS.systemNoDiagram);
  const dims = fluid ? `width="100%" height="100%"` : `width="200" height="100"`;
  const palette = resolvePalette(theme);
  return `<svg xmlns="http://www.w3.org/2000/svg" ${dims} viewBox="0 0 200 100"><text x="100" y="50" text-anchor="middle" fill="${palette.emptyStateText}" font-family="sans-serif">${text}</text></svg>`;
}

// ─── Shared helpers (also used by drill-down-svg.ts) ─────────────────────────

interface SvgParts {
  viewBox: string;
  innerContent: string;
  width: number;
  height: number;
}

/**
 * Extracts the inner SVG content and viewBox dimensions from a rendered SVG string.
 */
export function extractSvgParts(svg: string): SvgParts {
  const openTagMatch = svg.match(/^<svg([^>]*)>/s);
  if (!openTagMatch) return { viewBox: "0 0 200 100", innerContent: svg, width: 200, height: 100 };

  const attrs = openTagMatch[1];
  const viewBoxMatch = attrs.match(/viewBox="([^"]+)"/);
  const viewBox = viewBoxMatch ? viewBoxMatch[1] : "0 0 200 100";

  const [, , rawW, rawH] = viewBox.split(" ").map(Number);
  const width = isFinite(rawW) ? rawW : 200;
  const height = isFinite(rawH) ? rawH : 100;

  const innerContent = svg.slice(openTagMatch[0].length, svg.lastIndexOf("</svg>"));
  return { viewBox, innerContent, width, height };
}

export interface SvgResult {
  svg: string;
  diagnostics: Diagnostic[];
}

/**
 * Result of the bundled all-views builders. Extends {@link SvgResult} with the
 * resolver `warnings` so the all-views path matches `compileProject()`'s shape
 * and surfaces model-level facts (domain dispersal, unassigned nodes, …) that
 * do not depend on which view is rendered. See Issue #1438.
 */
export interface AllViewsSvgResult extends SvgResult {
  warnings: Warning[];
}

export function buildStyles(
  displayMode: DisplayMode | undefined,
  styleSource?: string,
  theme?: DiagramTheme,
  badgeLabels?: AnnotationBadgeLabels,
  /**
   * Sheets the caller already parsed — a project's `@import`ed `.krs.style`
   * files, from the ImportResolver (#3097). They sit between the builtin
   * sheet and `styleSource`, so a source handed in as a string still wins.
   */
  importedSheets: readonly StyleSheet[] = [],
): { sheets: StyleSheet[]; modelSheets: StyleSheet[]; diagnostics: Diagnostic[] } {
  // Sheets for conflict analysis and value validation:
  // [builtin(theme), ...userSheets]. The icon theme is left out of these, as
  // the per-view compile leaves it out, so it raises no style-conflict or
  // value warnings of its own.
  const modelSheets: StyleSheet[] = [getBuiltinStyleSheet(theme, badgeLabels), ...importedSheets];
  const diagnostics: Diagnostic[] = [];
  if (styleSource) {
    const styleResult = StyleParser.parse(styleSource);
    modelSheets.push(styleResult.value);
    diagnostics.push(...unplacedStyleDiagnostics(styleResult.diagnostics));
  }
  // The mode's sheet goes last so it takes highest priority for `shape`.
  const sheets = withDisplayModeSheet(modelSheets, displayMode);
  return { sheets, modelSheets, diagnostics };
}

/** One child of a drawn level, with the full path its own level is extracted from. */
export interface DrillChild {
  node: HierarchyNode;
  path: string[];
  /**
   * Label of the scope the child sits in when that is not the drawn level: the
   * owning system of a child on the multi-system root (#2933), or the owning
   * organization of a top-level team (#4149).
   */
  scopeLabel?: string;
}

export interface DrillDownCallbacks<S> {
  getSlice(path: string[]): S;
  hasContent(slice: S): boolean;
  getChildren(slice: S, path: string[]): DrillChild[];
  render(slice: S, childLevelLinks?: Map<string, string>): string;
  /** Key of `childLevelLinks` for a child's card. Absent: the bare id. */
  linkKey?(child: DrillChild): string;
}

/**
 * Children of a system-view level, each with the full path that reaches it.
 *
 * The root slice lists every system (one or many) and draws each one's
 * children, so a child's path has to start with its own system: a bare
 * `["Api"]` resolves to the first system that owns an `Api`, and a second
 * system's `Api` would be extracted as the first one's (#2933). Below the root,
 * a child extends the drilled path.
 */
export function systemDrillChildren(slice: ViewSlice, path: string[]): DrillChild[] {
  if (path.length === 0) {
    return slice.systems.flatMap((s) =>
      s.children.map((c) => ({ node: c, path: [s.id, c.id], scopeLabel: s.label ?? s.id })),
    );
  }
  return slice.childNodes.map((c) => ({ node: c, path: [...path, c.id] }));
}

/**
 * Whether the system view has a node to draw, asked of its root slice. The
 * slice's `childNodes` are the first system's alone, so a model whose first
 * system is empty is asked through every system (#4354).
 */
export function systemViewHasNodes(root: ViewSlice): boolean {
  return root.childNodes.length > 0 || root.systems.some((s) => s.children.length > 0);
}

/**
 * Child teams of an org-view level, each with the full path that reaches it,
 * organization first: two organizations can each have a team of one id, and a
 * bare `["Web"]` would extract the second one as the first (#4149).
 */
export function orgDrillChildren(slice: OrgViewSlice, path: string[]): DrillChild[] {
  const teams =
    slice.focusedTeam !== null
      ? slice.focusedTeam.children.filter((c): c is TeamNode => c.kind === "team")
      : slice.teams;
  return teams.map((t) => ({ node: t, path: slice.teamPaths?.get(t) ?? [...path, t.id] }));
}

/** Legend plumbing shared by every multi-level render path (Issue #1513). */
export type LegendRenderOptions = Pick<RenderOptions, "legends" | "styleSheets" | "legendUsage">;

/**
 * Builds the legend slice of the render options once per multi-level build.
 * Every builder spreads this into its render calls so a render path cannot
 * accidentally lose the legend wiring (TPL-219), and the model walk
 * in `collectLegendUsage` runs once per build instead of once per pane.
 * The per-level `viewScope` stays at the call site.
 */
export function buildLegendRenderOptions(
  krsFile: KrsFile,
  sheets: StyleSheet[],
): LegendRenderOptions {
  return {
    legends: krsFile.legends,
    styleSheets: sheets,
    legendUsage: collectLegendUsage(krsFile),
  };
}

// ─── All Layers SVG (all levels stacked vertically) ──────────────────────────

const ALL_LAYERS_PADDING = 16;
const ALL_LAYERS_SECTION_HEADER_HEIGHT = 20;
const ALL_LAYERS_GAP = 24;
const ALL_LAYERS_LABEL_OFFSET = 14;

interface AllLayersLevel {
  pathLabels: string[];
  viewBox: string;
  width: number;
  height: number;
  innerContent: string;
}

function assembleAllLayersSvg(levels: AllLayersLevel[], theme?: DiagramTheme): string {
  const palette = resolvePalette(theme);
  const maxWidth = Math.max(...levels.map((l) => l.width)) + ALL_LAYERS_PADDING * 2;

  let yOffset = ALL_LAYERS_PADDING;
  const parts: string[] = [];

  for (let i = 0; i < levels.length; i++) {
    const level = levels[i];
    const sectionLabel = level.pathLabels.join(" › ");

    if (i > 0) {
      const sepY = yOffset - ALL_LAYERS_GAP / 2;
      parts.push(
        `<line x1="0" y1="${sepY}" x2="${maxWidth}" y2="${sepY}" stroke="${palette.surfaceBg}" stroke-width="1"/>`,
      );
    }

    parts.push(
      `<text x="${ALL_LAYERS_PADDING}" y="${yOffset + ALL_LAYERS_LABEL_OFFSET}" fill="${palette.textMuted}" font-family="sans-serif" font-size="11px" font-weight="600" letter-spacing="0.05em">${escapeXml(sectionLabel)}</text>`,
    );
    yOffset += ALL_LAYERS_SECTION_HEADER_HEIGHT;

    parts.push(
      `<svg x="${ALL_LAYERS_PADDING}" y="${yOffset}" width="${level.width}" height="${level.height}" viewBox="${level.viewBox}">${level.innerContent}</svg>`,
    );
    yOffset += level.height + ALL_LAYERS_GAP;
  }

  yOffset += ALL_LAYERS_PADDING;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${maxWidth} ${yOffset}" width="${maxWidth}" height="${yOffset}" style="background:${palette.canvasBg}">${withSharedPictures(parts.join(""))}</svg>`;
}

function collectAllLayersLevelsGeneric<S>(
  callbacks: DrillDownCallbacks<S>,
  path: string[],
  pathLabels: string[],
  levels: AllLayersLevel[],
): void {
  const slice = callbacks.getSlice(path);
  if (!callbacks.hasContent(slice)) return;

  const svg = callbacks.render(slice);
  const { viewBox, innerContent, width, height } = extractSvgParts(svg);

  levels.push({ pathLabels, viewBox, width, height, innerContent });

  // Every band is visible at once and none is addressed by an anchor, so a
  // same-id node is drawn at its own path and not deduplicated (#2933).
  const children = callbacks.getChildren(slice, path);
  for (const child of children) {
    const label = child.node.label ?? child.node.id;
    collectAllLayersLevelsGeneric(
      callbacks,
      child.path,
      child.scopeLabel !== undefined ? [child.scopeLabel, label] : [...pathLabels, label],
      levels,
    );
  }
}

/**
 * Builds a single SVG with all drill-down levels stacked vertically.
 * All levels are visible simultaneously — no interaction required.
 */
export function buildAllLayersSvg(
  krsFile: KrsFile,
  styleSource?: string,
  displayMode?: DisplayMode,
  emptyStateLabels?: EmptyStateLabels,
  theme?: DiagramTheme,
  badgeLabels?: AnnotationBadgeLabels,
  groupBy?: "team" | "boundary",
  /**
   * Facet ids selected for the overlay (#2174). Same shape as `groupBy`: viewer
   * state threaded to every render surface so a static bundle shows what the app
   * shows (TPL-219).
   */
  selectedFacets?: readonly string[],
  /** The project's `@import`ed sheets, as {@link buildAllViewsSvg} takes them (#4564). */
  importedSheets?: readonly StyleSheet[],
): SvgResult {
  const effectiveSystems = withUnassignedSystem(krsFile);
  // One extractor per build: the model is fixed for the whole walk (#2759).
  const extract = createViewExtractor(effectiveSystems, [], [], physicalTargetsOf(krsFile));
  const rootSlice = extract([]);
  if (!systemViewHasNodes(rootSlice)) {
    return {
      svg: buildNoDiagramSvg(emptyStateLabels, false, theme),
      diagnostics: [],
    };
  }

  const { sheets, diagnostics } = buildStyles(
    displayMode,
    styleSource,
    theme,
    badgeLabels,
    importedSheets,
  );
  const { stylesOf } = pageStyles(effectiveSystems, sheets, krsFile.nodePathRanking, diagnostics);
  const rootNode = effectiveSystems[0];
  const rootLabel = rootNode.label ?? rootNode.id;
  const ownerIndex = krsFile.ownerTeamKeys ?? new Map();
  const teamLabels = buildTeamLabelIndex(krsFile);
  const groupLabels = buildGroupLabelIndex(krsFile, groupBy);
  const facetOverlay = resolveFacetOverlay(krsFile, selectedFacets);
  const legendOptions = buildLegendRenderOptions(krsFile, sheets);

  const levels: AllLayersLevel[] = [];
  collectAllLayersLevelsGeneric(
    {
      getSlice: extract,
      hasContent: (slice) => slice.childNodes.length > 0 || slice.systems.length > 0,
      getChildren: systemDrillChildren,
      // Each stacked band carries the legends for its own depth scope
      // (Issue #1513): top band = system / unscoped, service bands =
      // `legend service`, domain bands = `legend domain`.
      render: (slice, links) =>
        render(slice, stylesOf(slice), undefined, ownerIndex, displayMode, links, {
          theme,
          ...legendOptions,
          viewScope: legendScopeForLogicalSlice(slice),
          // Group-by frames resolve per band, against the nodes drawn at that
          // level (#1983). Collapse stays off by design so the export reveals
          // the full structure, grouped.
          groupBy,
          // Resolved once outside the loop: the overlay is model-wide, so every
          // level of the bundle paints from the same selection (TPL-219).
          facetOverlay,
          boundaryMembership: krsFile.boundaryMembership,
          scopedBoundaryMembership: krsFile.scopedBoundaryMembership,
          declaredGroupOrder: declaredGroupOrderOf(krsFile, groupBy),
          groupLabels,
          teamLabels,
          // Every level of the bundle reports into one list; `render` dedupes,
          // so a membership degraded on several levels is stated once (#2179).
          diagnosticSink: diagnostics,
        }),
    },
    [],
    [rootLabel],
    levels,
  );

  return { svg: assembleAllLayersSvg(levels, theme), diagnostics };
}

// ─── Org All Layers SVG (all org levels stacked vertically) ──────────────────

/**
 * Builds a single SVG with all org drill-down levels stacked vertically.
 * All levels are visible simultaneously — no interaction required.
 */
export function buildAllLayersSvgOrg(
  krsFile: KrsFile,
  styleSource?: string,
  displayMode?: DisplayMode,
  emptyStateLabels?: EmptyStateLabels,
  theme?: DiagramTheme,
  badgeLabels?: AnnotationBadgeLabels,
  /** The project's `@import`ed sheets, as {@link buildAllViewsSvg} takes them (#4564). */
  importedSheets?: readonly StyleSheet[],
): SvgResult {
  const organizations = krsFile.organizations;
  const topLevelTeams = organizations.flatMap((o) => o.teams);
  if (topLevelTeams.length === 0) {
    return {
      svg: buildOrgPlaceholderSvg(emptyStateLabels, theme),
      diagnostics: [],
    };
  }

  const { sheets, diagnostics } = buildStyles(
    displayMode,
    styleSource,
    theme,
    badgeLabels,
    importedSheets,
  );
  const styles = resolveStyles(krsFile.systems, sheets, [], organizations);
  const rootLabel = organizations[0].label ?? organizations[0].id;
  // Names the organization in a top-level team's band, where two can share an id (#4149).
  const labelOf = (orgId: string): string =>
    organizations.find((o) => o.id === orgId)?.label ?? orgId;
  const legendOptions = buildLegendRenderOptions(krsFile, sheets);

  const levels: AllLayersLevel[] = [];
  collectAllLayersLevelsGeneric(
    {
      getSlice: (path) => extractOrgView(organizations, path),
      hasContent: (slice) => slice.focusedTeam !== null || slice.teams.length > 0,
      getChildren: (slice, path) =>
        orgDrillChildren(slice, path).map((child) =>
          path.length === 0 ? { ...child, scopeLabel: labelOf(child.path[0]) } : child,
        ),
      render: (slice, links) =>
        renderOrgView(slice, styles, displayMode, links, { theme, ...legendOptions }),
    },
    [],
    [rootLabel],
    levels,
  );

  if (levels.length === 0) {
    return {
      svg: buildOrgPlaceholderSvg(emptyStateLabels, theme),
      diagnostics,
    };
  }

  return { svg: assembleAllLayersSvg(levels, theme), diagnostics };
}
