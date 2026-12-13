import type { Diagnostic, KrsFile, KrsNode } from "../types/ast.js";
import type { ResolvedStyleWarning, StyleSheet } from "../types/style.js";
import type { Warning } from "../types/warnings.js";
import type { DisplayMode } from "./layout-types.js";
import { VIEW_TYPES, type ViewType } from "./bundle-views.js";
import { extractEntityView } from "../view/entity-relations.js";
import { createViewExtractor, physicalTargetsOf } from "../view/view-extract.js";
import type { ViewPath } from "../view/view-slice.js";
import { withUnassignedSystem, withoutUnassignedSegment } from "../view/unassigned-system.js";
import { nodePathRefId } from "../parser/node-path.js";
import { extractOrgView } from "../view/org-view-extract.js";
import { extractModelDeployView } from "../view/deploy-view-extract.js";
import { render, sanitizeId, anchorId, legendScopeForLogicalSlice } from "./svg-renderer.js";
import { cardLinkKey } from "./node-card.js";
import {
  buildGroupLabelIndex,
  buildTeamLabelIndex,
  declaredGroupOrderOf,
  type GroupLabelIndex,
} from "./group-labels.js";
import { renderOrgView } from "./org-renderer.js";
import { renderDeploy } from "./deploy-renderer.js";
import { escapeXml } from "./svg-builder.js";
import { resolveStyles, styleDerivedEdges } from "../resolver/style-resolver.js";
import { collectModelWarnings, resolvedStyleWarningToWarning } from "../resolver/model-warnings.js";
import {
  extractSvgParts,
  buildStyles,
  buildNoDiagramSvg,
  buildLegendRenderOptions,
  systemDrillChildren,
  orgDrillChildren,
  type LegendRenderOptions,
  type DrillChild,
  type DrillDownCallbacks,
  type SvgResult,
  type AllViewsSvgResult,
} from "./all-layers-svg.js";
import { DEFAULT_EMPTY_STATE_LABELS, type EmptyStateLabels } from "./empty-state-labels.js";
import type { AnnotationBadgeLabels } from "../builtins/default-style.js";
import { type DiagramPalette, type DiagramTheme, resolvePalette } from "./palette.js";
import { resolveFacetOverlay, type FacetOverlay } from "./facet-overlay.js";
import "../renderer/shapes.js"; // ensure built-in shapes are registered

function buildDrillDownCss(palette: DiagramPalette): string {
  return `
  .krs-view { display: none; }
  svg:not(:has(.krs-view:target)) .krs-root-level { display: block; }
  .krs-view:target { display: block; }
  .krs-back-button rect { fill: ${palette.border}; stroke: ${palette.textMuted}; stroke-width: 1; }
  .krs-back-button text { fill: ${palette.textPrimary}; font-family: sans-serif; font-size: 13px; }
  .krs-back-button { cursor: pointer; }
`.trim();
}

function renderBackButton(parentViewId: string, viewPrefix: string): string {
  return `<a href="#${anchorId(viewPrefix, parentViewId)}" tabindex="0"><g class="krs-back-button" transform="translate(20, 10)"><rect x="0" y="0" width="80" height="26" rx="4"/><text x="40" y="17" text-anchor="middle">&#x2190; Back</text></g></a>`;
}

// ─── Drill-down SVG (CSS :target navigation) ───────────────────────────────

interface BundledLevel {
  element: string;
  width: number;
  height: number;
}

/**
 * Walk the drill hierarchy from `path` and push one `<g id="krs-<view>-<id>">`
 * level per node that owns its anchor.
 *
 * A node that does not own its anchor (a same-id node that is not the
 * `nodePathIndex` winner, #2933) emits no level and no card link, but the walk
 * still descends into it: a uniquely named descendant has its own anchor and
 * gets its level. `parentViewId` is the nearest ancestor that emitted one, so
 * a back button never points at a level that shows another node.
 */
function collectDrillDownLevels<S>(
  callbacks: DrillDownCallbacks<S>,
  path: string[],
  viewId: string,
  parentViewId: string | null,
  emit: boolean,
  levels: BundledLevel[],
  viewPrefix: string,
): void {
  const slice = callbacks.getSlice(path);
  if (!callbacks.hasContent(slice)) return;

  const children = callbacks.getChildren(slice, path);
  // A child is drillable only if it actually emits a level. Having children is
  // necessary but not sufficient: a domain whose only children are entities
  // renders an empty usecase view (entities live in the separate
  // #krs-entity-<id> view), so `hasContent` is false and no #krs-system-<id>
  // level is emitted. Linking to it would dead-end and bounce back to root.
  const drillable = children.filter(
    (c) => c.node.children.length > 0 && callbacks.hasContent(callbacks.getSlice(c.path)),
  );
  const ownsAnchor = (c: DrillChild): boolean => callbacks.ownsAnchor?.(c.path) ?? true;

  if (emit) {
    // A card links only to its own level: a same-id card whose anchor names
    // another node's level stays unlinked rather than landing there (#2933).
    const childLevelLinks = new Map(
      drillable
        .filter(ownsAnchor)
        .map((c) => [callbacks.linkKey?.(c) ?? c.node.id, anchorId(viewPrefix, c.node.id)]),
    );

    const svg = callbacks.render(slice, childLevelLinks);
    const { viewBox, innerContent, width, height } = extractSvgParts(svg);

    const backButton = parentViewId !== null ? renderBackButton(parentViewId, viewPrefix) : "";
    // Paint the back button after (on top of) innerContent: innerContent carries
    // the opaque level canvas <rect>, and SVG paints in document order, so a
    // back button emitted first is buried and becomes invisible/unclickable
    // (#2044). It must come last to stay hit-testable.
    const innerSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="100%" height="100%">${innerContent}${backButton}</svg>`;
    const cssClass = parentViewId === null ? "krs-view krs-root-level" : "krs-view";
    const element = `<g id="${anchorId(viewPrefix, viewId)}" class="${cssClass}">${innerSvg}</g>`;
    levels.push({ element, width, height });
  }

  for (const child of drillable) {
    collectDrillDownLevels(
      callbacks,
      child.path,
      sanitizeId(child.node.id),
      emit ? viewId : parentViewId,
      ownsAnchor(child),
      levels,
      viewPrefix,
    );
  }
}

/**
 * Decides which node a system-view anchor names, by the index the SPA resolves
 * `#krs-system-<id>` / `#krs-entity-<id>` through (`nodePathIndex`, TPL-1583),
 * so the static bundle and the app land on the same node (TPL-1827, #2933).
 *
 * An id the index does not cover (not one of its kinds) is owned by the first
 * path the walk reaches it at, which is the level the bundle used to show.
 */
function systemAnchorOwner(nodePathIndex: ReadonlyMap<string, readonly string[]>) {
  const firstSeen = new Map<string, string>();
  return (path: readonly string[]): boolean => {
    const id = path[path.length - 1];
    const key = nodePathRefId(withoutUnassignedSegment(path));
    const winner = nodePathIndex.get(id);
    if (winner !== undefined) return nodePathRefId(winner) === key;
    const seen = firstSeen.get(id);
    if (seen === undefined) firstSeen.set(id, key);
    return (seen ?? key) === key;
  };
}

/**
 * Builds a single SVG with all drill-down levels navigable via CSS :target + :has().
 * No JavaScript required. Each level is hidden/shown by CSS based on the URL fragment.
 */
export function buildDrillDownSvg(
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
): SvgResult {
  const effectiveSystems = withUnassignedSystem(krsFile);
  // One extractor per build: the model is fixed for the whole walk (#2759).
  const extract = createViewExtractor(effectiveSystems, [], [], physicalTargetsOf(krsFile));
  const rootSlice = extract([]);
  if (rootSlice.childNodes.length === 0) {
    return {
      svg: buildNoDiagramSvg(emptyStateLabels, true, theme),
      diagnostics: [],
    };
  }

  const { sheets, diagnostics } = buildStyles(displayMode, styleSource, theme, badgeLabels);
  const styles = resolveStyles(
    effectiveSystems,
    sheets,
    [],
    undefined,
    undefined,
    undefined,
    krsFile.nodePathRanking,
  );
  const ownerIndex = krsFile.ownerIndex ?? new Map();
  const teamLabels = buildTeamLabelIndex(krsFile);
  const groupLabels = buildGroupLabelIndex(krsFile, groupBy);
  const facetOverlay = resolveFacetOverlay(krsFile, selectedFacets);
  const legendOptions = buildLegendRenderOptions(krsFile, sheets);

  const ownsAnchor = systemAnchorOwner(krsFile.nodePathIndex);
  const levels: BundledLevel[] = [];
  collectDrillDownLevels(
    {
      getSlice: (path) => styleDerivedEdges(extract(path), styles, sheets),
      hasContent: (slice) => slice.childNodes.length > 0 || slice.systems.length > 0,
      // At the multi-system root view we need every owning system's children
      // (real + synthesized "Unassigned" pseudo-system) so drill-down pages
      // are produced for each. For deeper levels slice.systems is empty and
      // we fall back to the container's direct children.
      getChildren: systemDrillChildren,
      ownsAnchor,
      linkKey: (child) => cardLinkKey(child.path),
      render: (slice, links) =>
        render(slice, styles, undefined, ownerIndex, displayMode, links, {
          theme,
          ...legendOptions,
          viewScope: legendScopeForLogicalSlice(slice),
          // Grouping resolves per level, against the nodes drawn there (#1983);
          // collapse off by design.
          groupBy,
          // The overlay is model-wide, so every level of the bundle paints from
          // the same selection (TPL-219).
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
    "root",
    null,
    true,
    levels,
    "system",
  );

  // Per-domain entity views (#krs-entity-<domainId>): the same levels the
  // all-views bundle emits, reachable in the standalone system drill-down
  // export too (the app's "-drilldown.svg"). They share the system levels'
  // CSS :target mechanism, stay hidden by default (class krs-view, not
  // krs-root-level), and each carries its own back button.
  const entityLevels = collectEntityLevels(
    effectiveSystems,
    sheets,
    ownerIndex,
    teamLabels,
    displayMode,
    theme,
    legendOptions,
    groupBy,
    facetOverlay,
    krsFile.boundaryMembership,
    krsFile.scopedBoundaryMembership,
    declaredGroupOrderOf(krsFile, groupBy),
    groupLabels,
    diagnostics,
    ownsAnchor,
    krsFile.nodePathRanking,
  );
  levels.push(...entityLevels);

  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><style>${buildDrillDownCss(resolvePalette(theme))}</style>${levels.map((l) => l.element).join("")}</svg>`,
    diagnostics,
  };
}

/**
 * Result of {@link renderEntityView}. Extends {@link SvgResult} with an explicit
 * `hasContent` flag so callers gate UI (e.g. the app's usecase/entity toggle) on
 * a structured signal rather than scanning the rendered SVG text — `false` means
 * the path did not resolve to a domain that owns entities and `svg` is the
 * empty-diagram placeholder.
 */
export interface EntityViewResult extends SvgResult {
  hasContent: boolean;
}

/**
 * Render the **live, single-level entity view** of the domain addressed by
 * `viewPath` — the interactive counterpart to the static `#krs-entity-<id>`
 * bundle level. Unlike {@link buildDrillDownSvg} it emits one plain `<svg>` (no
 * CSS `:target` levels, no back button); the app drives view state itself and
 * swaps this SVG in when the entity sub-mode is toggled on for a drilled
 * domain. Returns the empty-diagram placeholder (with `hasContent: false`) when
 * the path does not resolve to a domain that owns entities. Mirrors
 * {@link renderOrgTreeView}'s role for the org view.
 */
export function renderEntityView(
  krsFile: KrsFile,
  viewPath: ViewPath,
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
): EntityViewResult {
  const effectiveSystems = withUnassignedSystem(krsFile);
  const { sheets, diagnostics } = buildStyles(displayMode, styleSource, theme, badgeLabels);
  const styles = resolveStyles(
    effectiveSystems,
    sheets,
    [],
    undefined,
    undefined,
    undefined,
    krsFile.nodePathRanking,
  );
  const slice = styleDerivedEdges(extractEntityView(effectiveSystems, viewPath), styles, sheets);
  if (slice.childNodes.length === 0) {
    return {
      svg: buildNoDiagramSvg(emptyStateLabels, true, theme),
      diagnostics,
      hasContent: false,
    };
  }
  const ownerIndex = krsFile.ownerIndex ?? new Map();
  const legendOptions = buildLegendRenderOptions(krsFile, sheets);
  // Grouping resolves per view: entity members frame here, like any other
  // level (#1983). No `interactive` / `collapsedGroups` — frames only, the
  // collapse ⊖ control stays a system-view affordance (ADR-1821).
  const svg = render(slice, styles, undefined, ownerIndex, displayMode, new Map(), {
    theme,
    ...legendOptions,
    viewScope: legendScopeForLogicalSlice(slice),
    groupBy,
    facetOverlay: resolveFacetOverlay(krsFile, selectedFacets),
    boundaryMembership: krsFile.boundaryMembership,
    scopedBoundaryMembership: krsFile.scopedBoundaryMembership,
    declaredGroupOrder: declaredGroupOrderOf(krsFile, groupBy),
    groupLabels: buildGroupLabelIndex(krsFile, groupBy),
    teamLabels: buildTeamLabelIndex(krsFile),
    // This view frames boundaries too, so it reports a membership it could not
    // draw rather than showing the `◇` tab with nothing to explain it (#2179).
    diagnosticSink: diagnostics,
  });
  return { svg, diagnostics, hasContent: true };
}

// ─── Org Drill-down SVG (CSS :target navigation) ─────────────────────────────

/**
 * Builds a single SVG with all org drill-down levels navigable via CSS :target + :has().
 * No JavaScript required. Each level is hidden/shown by CSS based on the URL fragment.
 */
export function buildDrillDownSvgOrg(
  krsFile: KrsFile,
  styleSource?: string,
  displayMode?: DisplayMode,
  emptyStateLabels?: EmptyStateLabels,
  theme?: DiagramTheme,
  badgeLabels?: AnnotationBadgeLabels,
): SvgResult {
  const topLevelTeams = krsFile.organizations.flatMap((o) => o.teams);
  if (topLevelTeams.length === 0) {
    const text = escapeXml(
      emptyStateLabels?.orgPlaceholder ?? DEFAULT_EMPTY_STATE_LABELS.orgPlaceholder,
    );
    const palette = resolvePalette(theme);
    return {
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 200 100"><text x="100" y="50" text-anchor="middle" fill="${palette.emptyStateText}" font-family="sans-serif">${text}</text></svg>`,
      diagnostics: [],
    };
  }

  const { sheets, diagnostics } = buildStyles(displayMode, styleSource, theme, badgeLabels);
  const styles = resolveStyles(krsFile.systems, sheets, [], krsFile.organizations);
  const legendOptions = buildLegendRenderOptions(krsFile, sheets);

  const levels: BundledLevel[] = [];
  collectDrillDownLevels(
    {
      getSlice: (path) => extractOrgView(krsFile.organizations, path),
      hasContent: (slice) => slice.focusedTeam !== null || slice.teams.length > 0,
      getChildren: orgDrillChildren,
      // renderOrgView paints the legend footer on its top-level branch only,
      // so drilled team levels stay legend-free (org has no depth vocabulary).
      render: (slice, links) =>
        renderOrgView(slice, styles, displayMode, links, { theme, ...legendOptions }),
    },
    [],
    "root",
    null,
    true,
    levels,
    "org",
  );

  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><style>${buildDrillDownCss(resolvePalette(theme))}</style>${levels.map((l) => l.element).join("")}</svg>`,
    diagnostics,
  };
}

// ─── All Views Bundled SVG (tab navigation + per-view drill-down) ─────────────

const TAB_HEIGHT = 32;
const TAB_WIDTH = 100;

/**
 * Collect the per-domain **entity view** levels for the all-views bundle. Each
 * domain that owns entities gets one `<g id="krs-entity-<domainId>">` level (a
 * flat view, no further drill), reachable via the `#krs-entity-<domainId>`
 * fragment. Back navigation returns to the domain's usecase view
 * (`#krs-system-<domainId>`) when it exists; an entity-only domain has no
 * usecase level, so it falls back to the parent drill level (or the system
 * root) to avoid a dead back-link. The interactive toggle that links to these
 * levels lands with the app integration.
 */
function collectEntityLevels(
  effectiveSystems: KrsNode[],
  sheets: StyleSheet[],
  ownerIndex: Map<string, string>,
  teamLabels: ReadonlyMap<string, string>,
  displayMode: DisplayMode | undefined,
  theme: DiagramTheme | undefined,
  legendOptions: ReturnType<typeof buildLegendRenderOptions>,
  groupBy?: "team" | "boundary",
  /**
   * Already-resolved overlay (#2174). This helper has no `KrsFile` to resolve
   * against, and the caller has one anyway — resolving once and passing the
   * result keeps every level of a bundle on the same selection (TPL-219).
   */
  facetOverlay?: FacetOverlay,
  boundaryMembership?: Map<string, string[]>,
  scopedBoundaryMembership?: Map<string, Map<string, string[]>>,
  declaredGroupOrder?: readonly string[],
  groupLabels?: GroupLabelIndex,
  /** Caller's diagnostics list; the entity levels report into it (#2179). */
  diagnostics?: Diagnostic[],
  /**
   * The system levels' anchor owner (#2933): a same-id domain that is not the
   * one `#krs-entity-<id>` names emits no level, and a back button skips an
   * ancestor whose anchor names another node. Absent: every node owns its anchor.
   */
  ownsAnchor: (path: readonly string[]) => boolean = () => true,
  /** `KrsFile.nodePathRanking`, for the bare-id style entries (#2934). */
  nodePathRanking?: KrsFile["nodePathRanking"],
): BundledLevel[] {
  const levels: BundledLevel[] = [];
  const styles = resolveStyles(
    effectiveSystems,
    sheets,
    [],
    undefined,
    undefined,
    undefined,
    nodePathRanking,
  );

  // Enumerate every domain at any depth (domain under system / service, or a
  // nested sub-domain) with its full drill path, mirroring how the system view
  // recurses into any child that has children.
  const domainsWithPath: { domain: KrsNode; path: string[] }[] = [];
  const walk = (node: KrsNode, path: string[]): void => {
    const here = [...path, node.id];
    if (node.kind === "domain") domainsWithPath.push({ domain: node, path: here });
    for (const child of node.children) walk(child, here);
  };
  for (const system of effectiveSystems) {
    for (const child of system.children) walk(child, [system.id]);
  }

  for (const { domain, path } of domainsWithPath) {
    if (!ownsAnchor(path)) continue;
    const slice = styleDerivedEdges(extractEntityView(effectiveSystems, path), styles, sheets);
    if (slice.childNodes.length === 0) continue;
    const svg = render(slice, styles, undefined, ownerIndex, displayMode, new Map(), {
      theme,
      ...legendOptions,
      viewScope: legendScopeForLogicalSlice(slice),
      // Grouping resolves per level: entity members frame in their entity
      // view too (#1983); collapse off by design.
      groupBy,
      // The overlay is model-wide, so every level of the bundle paints from
      // the same selection (TPL-219).
      facetOverlay,
      boundaryMembership,
      scopedBoundaryMembership,
      declaredGroupOrder,
      groupLabels,
      teamLabels,
      // Every level of the bundle reports into one list; `render` dedupes,
      // so a membership degraded on several levels is stated once (#2179).
      diagnosticSink: diagnostics,
    });
    const { viewBox, innerContent } = extractSvgParts(svg);
    // Back target: the domain's usecase view when it exists (the domain has
    // non-entity children, so extractView emits a #krs-system-<domainId>
    // level), otherwise the nearest drill level above it that shows its own
    // node. This avoids a dead back-link for entity-only domains, and a link
    // to a same-id ancestor's level that shows another node (#2933).
    const hasUsecaseView = domain.children.some((c) => c.kind !== "entity");
    const backTarget = hasUsecaseView ? domain.id : nearestOwnedAncestor(path, ownsAnchor);
    const backButton = renderBackButton(backTarget, "system");
    // Back button last so it paints on top of the opaque level canvas rect (#2044).
    const innerSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="100%" height="100%">${innerContent}${backButton}</svg>`;
    levels.push({
      // Entity levels do not contribute to the shared canvas dimensions (they
      // are fragment-only in v1); they scale to fit the bundle viewBox.
      element: `<g id="${anchorId("entity", domain.id)}" class="krs-view">${innerSvg}</g>`,
      width: 0,
      height: 0,
    });
  }
  return levels;
}

/**
 * The id of the nearest ancestor of `path` whose level shows its own node, or
 * `"root"`. `path[0]` is the system, whose level is the root (#2933).
 */
function nearestOwnedAncestor(
  path: readonly string[],
  ownsAnchor: (path: readonly string[]) => boolean,
): string {
  for (let depth = path.length - 1; depth >= 2; depth--) {
    if (ownsAnchor(path.slice(0, depth))) return path[depth - 1];
  }
  return "root";
}

function renderTabBar(enabledViews: Set<ViewType>): string {
  const tabs = VIEW_TYPES.map(({ type, label }, i) => {
    const x = i * TAB_WIDTH;
    const disabled = !enabledViews.has(type);
    const cssClass = disabled
      ? `krs-tab krs-tab--${type} krs-tab--disabled`
      : `krs-tab krs-tab--${type}`;
    const inner = `<rect x="${x}" y="0" width="${TAB_WIDTH}" height="${TAB_HEIGHT}"/><text x="${x + TAB_WIDTH / 2}" y="${TAB_HEIGHT / 2 + 5}" text-anchor="middle">${escapeXml(label)}</text>`;
    if (disabled) {
      return `<g class="${cssClass}">${inner}</g>`;
    }
    return `<a href="#${anchorId(type, "root")}"><g class="${cssClass}">${inner}</g></a>`;
  });
  return `<g class="krs-tab-bar">${tabs.join("")}</g>`;
}

function buildAllViewsCss(palette: DiagramPalette): string {
  return `
  .krs-pane { display: none; }
  .krs-view { display: none; }
  svg:not(:has(.krs-view:target)) .krs-root-level { display: block; }
  .krs-view:target { display: block; }
  .krs-pane--system { display: block; }
  :has([id^="krs-deploy-"]:target) .krs-pane--system { display: none; }
  :has([id^="krs-deploy-"]:target) .krs-pane--deploy { display: block; }
  :has([id^="krs-org-"]:target) .krs-pane--system { display: none; }
  :has([id^="krs-org-"]:target) .krs-pane--org { display: block; }
  :has([id^="krs-system-"]:target) .krs-pane--system { display: block; }
  .krs-tab-bar rect { fill: ${palette.surfaceBg}; stroke: ${palette.border}; stroke-width: 1; }
  .krs-tab-bar text { fill: ${palette.textSubtle}; font-family: sans-serif; font-size: 12px; }
  .krs-tab--disabled rect { fill: ${palette.canvasBg}; }
  .krs-tab--disabled text { fill: ${palette.mutedBorder}; }
  .krs-tab:not(.krs-tab--disabled) { cursor: pointer; }
  .krs-tab:not(.krs-tab--disabled) rect { fill: ${palette.surfaceBg}; }
  .krs-tab:not(.krs-tab--disabled) text { fill: ${palette.textPrimary}; }
  :has([id^="krs-system-"]:target) .krs-tab--system rect,
  .krs-pane--system:not([style*="display: none"]) ~ * .krs-tab--system rect { fill: ${palette.border}; }
  :has([id^="krs-deploy-"]:target) .krs-tab--deploy rect { fill: ${palette.border}; }
  :has([id^="krs-org-"]:target) .krs-tab--org rect { fill: ${palette.border}; }
  .krs-back-button rect { fill: ${palette.border}; stroke: ${palette.textMuted}; stroke-width: 1; }
  .krs-back-button text { fill: ${palette.textPrimary}; font-family: sans-serif; font-size: 13px; }
  .krs-back-button { cursor: pointer; }
`.trim();
}

function collectDeployLevel(
  krsFile: KrsFile,
  sheets: StyleSheet[],
  legendOptions: LegendRenderOptions,
  displayMode?: DisplayMode,
  theme?: DiagramTheme,
  /** Caller's list; the deploy level's style-resolution warnings join it as one pass (#3097). */
  styleWarningPasses?: ResolvedStyleWarning[][],
): BundledLevel | null {
  const deployBlocks = krsFile.deploys;
  if (deployBlocks.length === 0) return null;

  // Orphan-wrap so `realizes` targets pointing at top-level (unassigned)
  // services/domains resolve to their declared labels.
  const deployView = extractModelDeployView(krsFile);
  if (deployView.containers.length === 0 && deployView.unclassifiedUnits.length === 0) return null;

  // The units this level draws, as the per-view compile resolves them: the
  // first deploy block's, not every block's (#3097).
  const deployUnits = [
    ...deployView.containers.flatMap((c) => c.units),
    ...deployView.unclassifiedUnits,
  ];
  const styles = resolveStyles(
    krsFile.systems,
    sheets,
    deployUnits,
    undefined,
    undefined,
    undefined,
    krsFile.nodePathRanking,
  );
  styleWarningPasses?.push(styles.warnings);
  const svg = renderDeploy(deployView, styles, displayMode, {
    theme,
    ...legendOptions,
    viewScope: "deploy",
  });
  const { viewBox, innerContent, width, height } = extractSvgParts(svg);

  const innerSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="100%" height="100%">${innerContent}</svg>`;
  const element = `<g id="${anchorId("deploy", "root")}" class="krs-view krs-root-level">${innerSvg}</g>`;
  return { element, width, height };
}

/**
 * Merge the style-resolution warnings of the bundle's per-view passes.
 *
 * The deploy and org passes resolve the system nodes again, so a system node's
 * finding arrives once per pass. A pass can also hold the same finding more
 * than once on its own — two nodes sharing an id — and the per-view compile
 * reports each. So a finding is kept as many times as the pass that holds it
 * most often, not deduplicated outright (#3097).
 */
function mergeStyleWarningPasses(passes: readonly ResolvedStyleWarning[][]): Warning[] {
  const merged = new Map<string, { warning: ResolvedStyleWarning; count: number }>();
  for (const pass of passes) {
    const counts = new Map<string, { warning: ResolvedStyleWarning; count: number }>();
    for (const warning of pass) {
      const key = JSON.stringify(warning);
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { warning, count: 1 });
    }
    for (const [key, entry] of counts) {
      if ((merged.get(key)?.count ?? 0) < entry.count) merged.set(key, entry);
    }
  }
  return [...merged.values()].flatMap(({ warning, count }) =>
    Array.from({ length: count }, () => resolvedStyleWarningToWarning(warning)),
  );
}

/**
 * Builds a single SVG bundling system, deploy, and org views with CSS-only tab navigation.
 * Each view supports drill-down via CSS :target + :has(). No JavaScript required.
 */
export function buildAllViewsSvg(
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
  /**
   * The project's `@import`ed `.krs.style` sheets, already parsed by the
   * ImportResolver. Without them a project bundle drew and validated against
   * the builtin sheet alone (#3097).
   */
  importedSheets?: readonly StyleSheet[],
): AllViewsSvgResult {
  const { sheets, modelSheets, diagnostics } = buildStyles(
    displayMode,
    styleSource,
    theme,
    badgeLabels,
    importedSheets,
  );
  // Resolver warnings are a model-level fact, independent of which view is
  // rendered — surface them on the all-views path too (Issue #1438), from the
  // same builder the per-view compile uses so the value validation of every
  // user sheet comes along (#3097, TPL-219).
  const warnings = collectModelWarnings(krsFile, modelSheets);
  // What each view's style resolution reports, as the per-view compile merges
  // it — one pass per view the bundle resolves.
  const styleWarningPasses: ResolvedStyleWarning[][] = [];
  const effectiveSystems = withUnassignedSystem(krsFile);

  // Collect system levels
  const legendOptions = buildLegendRenderOptions(krsFile, sheets);
  const groupLabels = buildGroupLabelIndex(krsFile, groupBy);
  const facetOverlay = resolveFacetOverlay(krsFile, selectedFacets);
  const teamLabels = buildTeamLabelIndex(krsFile);
  const systemLevels: BundledLevel[] = [];
  // Shared by the system levels and the entity levels: both anchor on a node
  // id and resolve the same way in the SPA (#2933).
  const ownsAnchor = systemAnchorOwner(krsFile.nodePathIndex);
  // One extractor per build: the model is fixed for the whole walk (#2759).
  const extract = createViewExtractor(effectiveSystems, [], [], physicalTargetsOf(krsFile));
  const systemRootSlice = extract([]);
  if (systemRootSlice.childNodes.length > 0) {
    const styles = resolveStyles(
      effectiveSystems,
      sheets,
      [],
      undefined,
      undefined,
      undefined,
      krsFile.nodePathRanking,
    );
    styleWarningPasses.push(styles.warnings);
    const ownerIndex = krsFile.ownerIndex ?? new Map();
    collectDrillDownLevels(
      {
        getSlice: (path) => styleDerivedEdges(extract(path), styles, sheets),
        hasContent: (slice) => slice.childNodes.length > 0 || slice.systems.length > 0,
        getChildren: systemDrillChildren,
        ownsAnchor,
        linkKey: (child) => cardLinkKey(child.path),
        render: (slice, links) =>
          render(slice, styles, undefined, ownerIndex, displayMode, links, {
            theme,
            ...legendOptions,
            viewScope: legendScopeForLogicalSlice(slice),
            // Grouping resolves per level, against the nodes drawn there (#1983);
            // collapse off by design.
            groupBy,
            // The overlay is model-wide, so every level of the bundle paints from
            // the same selection (TPL-219).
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
      "root",
      null,
      true,
      systemLevels,
      "system",
    );
  }

  // Collect per-domain entity views (hidden levels reachable via
  // #krs-entity-<domainId>; the interactive toggle lands with the app).
  const entityLevels = collectEntityLevels(
    effectiveSystems,
    sheets,
    krsFile.ownerIndex ?? new Map(),
    teamLabels,
    displayMode,
    theme,
    legendOptions,
    groupBy,
    facetOverlay,
    krsFile.boundaryMembership,
    krsFile.scopedBoundaryMembership,
    declaredGroupOrderOf(krsFile, groupBy),
    groupLabels,
    diagnostics,
    ownsAnchor,
    krsFile.nodePathRanking,
  );

  // Collect deploy level
  const deployLevel = collectDeployLevel(
    krsFile,
    sheets,
    legendOptions,
    displayMode,
    theme,
    styleWarningPasses,
  );

  // Collect org levels
  const orgLevels: BundledLevel[] = [];
  const topLevelTeams = krsFile.organizations?.flatMap((o) => o.teams) ?? [];
  if (topLevelTeams.length > 0) {
    const styles = resolveStyles(krsFile.systems, sheets, [], krsFile.organizations);
    styleWarningPasses.push(styles.warnings);
    collectDrillDownLevels(
      {
        getSlice: (path) => extractOrgView(krsFile.organizations, path),
        hasContent: (slice) => slice.focusedTeam !== null || slice.teams.length > 0,
        getChildren: orgDrillChildren,
        render: (slice, links) =>
          renderOrgView(slice, styles, displayMode, links, { theme, ...legendOptions }),
      },
      [],
      "root",
      null,
      true,
      orgLevels,
      "org",
    );
  }

  warnings.push(...mergeStyleWarningPasses(styleWarningPasses));

  // Determine which views have content
  const enabledViews = new Set<ViewType>();
  if (systemLevels.length > 0) enabledViews.add("system");
  if (deployLevel !== null) enabledViews.add("deploy");
  if (orgLevels.length > 0) enabledViews.add("org");

  if (enabledViews.size === 0) {
    return {
      svg: buildNoDiagramSvg(emptyStateLabels, true, theme),
      diagnostics,
      warnings,
    };
  }

  // Compute SVG dimensions from the reachable tab views only. Entity views are
  // fragment-only in v1 (no tab / toggle yet), so they must not inflate the
  // shared canvas and rescale the system/deploy/org views.
  const allLevels = [...systemLevels, ...(deployLevel ? [deployLevel] : []), ...orgLevels];
  const maxWidth = Math.max(...allLevels.map((l) => l.width));
  const maxHeight = Math.max(...allLevels.map((l) => l.height));
  const totalWidth = maxWidth;
  const totalHeight = TAB_HEIGHT + maxHeight;

  // Build panes
  // Entity views live inside the system pane — they are drilled from a domain
  // in the system view, so they share its pane visibility.
  const systemPaneLevels = [...systemLevels, ...entityLevels];
  const systemPane =
    systemPaneLevels.length > 0
      ? `<g class="krs-pane krs-pane--system" transform="translate(0, ${TAB_HEIGHT})">${systemPaneLevels.map((l) => l.element).join("")}</g>`
      : "";
  const deployPane = deployLevel
    ? `<g class="krs-pane krs-pane--deploy" transform="translate(0, ${TAB_HEIGHT})">${deployLevel.element}</g>`
    : "";
  const orgPane =
    orgLevels.length > 0
      ? `<g class="krs-pane krs-pane--org" transform="translate(0, ${TAB_HEIGHT})">${orgLevels.map((l) => l.element).join("")}</g>`
      : "";

  const tabBar = renderTabBar(enabledViews);
  const css = buildAllViewsCss(resolvePalette(theme));

  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}"><style>${css}</style>${tabBar}${systemPane}${deployPane}${orgPane}</svg>`,
    diagnostics,
    warnings,
  };
}

/**
 * Bundle pre-rendered single-level view SVGs into one tabbed SVG.
 *
 * Used by the diff bundled output (`buildAllViewsSvgDiffProject`) where each
 * view is a single root level (no drill-down). Each pane wraps the inner
 * content of the provided SVG into a `<g id="krs-<type>-root">`.
 *
 * Returns null if no panes are provided.
 */
export function bundleSingleLevelViews(
  panes: {
    system?: string;
    deploy?: string;
    org?: string;
  },
  theme?: DiagramTheme,
): string | null {
  const enabledViews = new Set<ViewType>();
  if (panes.system !== undefined) enabledViews.add("system");
  if (panes.deploy !== undefined) enabledViews.add("deploy");
  if (panes.org !== undefined) enabledViews.add("org");
  if (enabledViews.size === 0) return null;

  const wrap = (
    type: ViewType,
    svg: string,
  ): { element: string; width: number; height: number } => {
    const { viewBox, innerContent, width, height } = extractSvgParts(svg);
    const innerSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="100%" height="100%">${innerContent}</svg>`;
    const element = `<g class="krs-pane krs-pane--${type}" transform="translate(0, ${TAB_HEIGHT})"><g id="${anchorId(type, "root")}" class="krs-view krs-root-level">${innerSvg}</g></g>`;
    return { element, width, height };
  };

  const built: { type: ViewType; element: string; width: number; height: number }[] = [];
  if (panes.system !== undefined) built.push({ type: "system", ...wrap("system", panes.system) });
  if (panes.deploy !== undefined) built.push({ type: "deploy", ...wrap("deploy", panes.deploy) });
  if (panes.org !== undefined) built.push({ type: "org", ...wrap("org", panes.org) });

  const maxWidth = Math.max(...built.map((b) => b.width));
  const maxHeight = Math.max(...built.map((b) => b.height));
  const totalWidth = maxWidth;
  const totalHeight = TAB_HEIGHT + maxHeight;

  const tabBar = renderTabBar(enabledViews);
  const css = buildAllViewsCss(resolvePalette(theme));
  const panesXml = built.map((b) => b.element).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}"><style>${css}</style>${tabBar}${panesXml}</svg>`;
}
