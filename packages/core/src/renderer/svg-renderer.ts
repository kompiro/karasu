import type { EdgeDirection, ResolvedNodeStyle, ResolvedStyles } from "../types/style.js";
import type { ViewSlice } from "../view/view-slice.js";
import { layout } from "./layout.js";
import { CATEGORY_STUB_TAG } from "./category-collapse.js";
import type { DisplayMode, LayoutNode, LayoutResult, Rect } from "./layout-types.js";
import { renderArrowMarkers } from "./arrow-markers.js";
import { renderPictureDefs } from "./corner-pictogram.js";
import { edgeLineKeyOf, lineStylesOf } from "./edge-line-key.js";
import { containerStyleOf, renderBandFrame, renderContainer } from "./container-frame.js";
import { buildLegendFooter, el, escapeXml, svgRoot } from "./svg-builder.js";
import { GHOST_OPACITY } from "./rendering-constants.js";
import { cardControlNames } from "./card-control.js";
import { DEFAULT_EMPTY_STATE_LABELS, type EmptyStateLabels } from "./empty-state-labels.js";
import type { LegendViewScope } from "../types/ast.js";
import { type DiagramPalette, resolvePalette } from "./palette.js";
import { nodePathRefId } from "../parser/node-path.js";
import type { RenderOptions } from "./render-options.js";
import { drawnLabelBoxesOf, renderEdgeLayer, withheldLabelsOf } from "./edge-layer.js";
import { assignChipZones, chipZoneOf, renderNode } from "./node-card.js";
import { cardNodeId, resolveNodeStyle, shapeNameOf } from "./node-style.js";
import {
  renderCategoryControls,
  renderCategoryStub,
  renderExpandControls,
  renderFoldedCard,
  renderGroupControls,
} from "./canvas-controls.js";

/**
 * Sanitizes a node ID for use in a URL fragment (e.g. href="#krs-view-X").
 * Letters, combining marks and digits of every script stay, as do `-` and `_`;
 * every other character becomes `_`. So two Japanese ids of one length keep
 * different anchors (#4138). Nothing changes for an ASCII id.
 */
export function sanitizeId(id: string): string {
  return id.replace(/[^\p{L}\p{M}\p{N}_-]/gu, "_");
}

/**
 * Canonical deep-link anchor id for a drillable structural element / view level.
 *
 * Both surfaces that address such an element by URL fragment route through this
 * one function so the grammar can't drift (TPL-219 / TPL-1827):
 *   - the static drill-down SVG (`<g id="…">` + `:target` CSS, this package)
 *   - the SPA history hash for the drillable system/org views (`buildHash` in
 *     `packages/app`, `#krs-…`) — parity-tested
 *
 * Shape: `krs-<viewPrefix>-<sanitizeId(nodeId)>`. `nodeId` is the author-given
 * `id` (never a label — TPL-2167) or the literal `"root"` for a view's
 * top level. `sanitizeId` is idempotent, so passing an already-sanitized
 * segment is safe.
 *
 * Not every fragment is an element anchor: the SPA's single-level whole-view
 * tabs (deploy/matrix) use a bare `#krs-<view>` token and org Tree View is a
 * mode (`#krs-org-tree`); those are intentionally outside this grammar. Full
 * contract: `docs/spec/permalink.md`.
 */
export function anchorId(viewPrefix: string, nodeId: string): string {
  return `krs-${viewPrefix}-${sanitizeId(nodeId)}`;
}

/** The `<id>` of a team's anchor: `<organization>.<team>`, each id sanitized. */
export function orgAnchorSegment(organizationId: string, teamId: string): string {
  return `${sanitizeId(organizationId)}.${sanitizeId(teamId)}`;
}

/**
 * The anchor of a team: `krs-org-<organization>.<team>` (#4241). A team id is
 * unique within one organization only, so the anchor names both. The `.` is
 * never part of a sanitized id, so it separates the two whatever they hold, and
 * no `anchorId("org", …)` equals an anchor of this form.
 *
 * `krs-org-<team>` (`anchorId("org", teamId)`) is still read on both surfaces,
 * for links made before. The app writes a team's own link that way only when
 * this anchor is shared and opens the top level.
 */
export function orgAnchorId(organizationId: string, teamId: string): string {
  return `krs-org-${orgAnchorSegment(organizationId, teamId)}`;
}

/**
 * Derives the legend render scope for a logical-view slice (Issue #1513).
 *
 * - The root view (`slice.systems` populated — the system list) is scope
 *   `system`.
 * - Drill-down levels take the scope named after their root node's kind:
 *   `service` / `domain`.
 * - Other drill roots (a system frame, a usecase, …) have no scope keyword
 *   in the legend vocabulary — `undefined` suppresses the footer there.
 */
export function legendScopeForLogicalSlice(slice: ViewSlice): LegendViewScope | undefined {
  if (slice.systems.length > 0) return "system";
  const kind = slice.containerNode?.kind;
  if (kind === "service") return "service";
  if (kind === "domain") return "domain";
  return undefined;
}

export function render(
  viewSlice: ViewSlice,
  styles: ResolvedStyles,
  serviceIdsWithDeploy?: Set<string>,
  ownerIndex?: Map<string, string>,
  displayMode?: DisplayMode,
  /**
   * Card → anchor of the level it drills to. Keyed by `cardLinkKey` (node-card.ts) for a
   * card with a node path, by bare id otherwise (#2933).
   */
  childLevelLinks?: Map<string, string>,
  options?: RenderOptions,
): string {
  const edgeDirections = new Map<string, EdgeDirection>();
  // Empty without a hint. With one, an `auto` is in it too: it answers for its own edge
  // before the entry of the pair does.
  if ([...styles.edges.values()].some((edgeStyle) => edgeStyle.direction !== "auto")) {
    for (const [key, edgeStyle] of styles.edges) edgeDirections.set(key, edgeStyle.direction);
  }
  // Resolved-shape lookup for measureNode's inset-aware sizing (#2366 F) —
  // the same resolveNodeStyle chain renderFromLayout draws with.
  const shapeForNode = (
    id: string,
    annotations: readonly string[],
    path?: readonly string[],
  ): string | undefined =>
    shapeNameOf(resolveNodeStyle(styles, id, annotations, undefined, path).shape);
  // The corner lane the ports must keep clear of (#2422). Resolved here
  // because the lane's width comes from the badge style; layout only knows
  // where the card ended up.
  const palette = resolvePalette(options?.theme);
  const chipZoneFor = (node: LayoutNode): Rect | undefined =>
    // The layout is about to apply the shape insets it was given the hook for,
    // so the lane is measured the way `renderNode` will draw it.
    chipZoneOf(
      node,
      cardNodeId(node),
      styles,
      palette,
      displayMode !== "icon",
      serviceIdsWithDeploy,
    );
  const edgeLineKey = edgeLineKeyOf(styles, options?.edgeDiffState);
  const layoutResult = layout(viewSlice, {
    ownerIndex,
    shapeForNode,
    borderWidthFor: (id, annotations, path) =>
      resolveNodeStyle(styles, id, annotations, undefined, path).borderWidth,
    chipZoneFor,
    edgeLineKey,
    withheldLabels: (result) => withheldLabelsOf(result, styles, palette),
    canvasLabelBoxes: (result) => drawnLabelBoxesOf(result, styles, palette),
    teamLabels: options?.teamLabels,
    boundaryMembership: options?.boundaryMembership,
    scopedBoundaryMembership: options?.scopedBoundaryMembership,
    declaredGroupOrder: options?.declaredGroupOrder,
    groupLabels: options?.groupLabels,
    displayMode,
    layoutHints: styles.layoutHints,
    layoutHintsByPath: styles.layoutHintsByPath,
    edgeDirections,
    collapsedCategories: options?.collapsedCategories,
    groupBy: options?.groupBy,
    storeDomains: options?.storeDomains,
    collapsedGroups: options?.collapsedGroups,
    collapsedGhostFrames: options?.collapsedGhostFrames,
    edgeDiffState: options?.edgeDiffState,
    // Diff state reaches the layout so a removed node cannot be claimed by a
    // band-less boundary (#2176); it must stay in the frame ADR-1886 returns it to.
    nodeDiffState: options?.nodeDiffState,
    nodeDiffMetaByPath: options?.nodeDiffMetaByPath,
    // Layout needs the membership only to re-derive it onto collapse stubs; it
    // never influences placement, which is what keeps the overlay orthogonal to
    // the Group-by axis (#2174).
    facetMembership: options?.facetOverlay?.membership,
    facetMembershipByPath: options?.facetOverlay?.membershipByPath,
    facetOrder: options?.facetOverlay?.entries.map((e) => e.id),
  });
  const sink = options?.diagnosticSink;
  if (sink) {
    for (const { nodeId, boundaryId } of layoutResult.degradedMemberships ?? []) {
      // The drill-down and all-layers bundles render every level into one
      // artifact through this same call, and a membership can degrade on more
      // than one of them. The fact is the same fact, so state it once.
      const already = sink.some(
        (d) =>
          d.code === "boundary-membership-not-drawn" &&
          d.params.nodeId === nodeId &&
          d.params.boundaryId === boundaryId,
      );
      if (already) continue;
      sink.push({
        severity: "info",
        code: "boundary-membership-not-drawn",
        params: { nodeId, boundaryId },
      });
    }
  }
  const title =
    layoutResult.containers.length === 0 && viewSlice.containerNode
      ? (viewSlice.containerNode.label ?? viewSlice.containerNode.id)
      : undefined;
  return renderFromLayout(
    layoutResult,
    styles,
    title,
    serviceIdsWithDeploy,
    displayMode,
    childLevelLinks,
    // Expansion controls only make sense on the root, where view extraction actually
    // derives expansion (#1921), in every system frame (#4096). Drill-down levels have
    // an empty `systems` list.
    { ...options, expandable: viewSlice.systems.length > 0 },
  );
}

/** What a layout with nothing on it is drawn as: one line of text. */
function renderEmptyCanvas(palette: DiagramPalette, labels?: EmptyStateLabels): string {
  return el(
    "svg",
    {
      xmlns: "http://www.w3.org/2000/svg",
      width: "100%",
      height: "100%",
      viewBox: "0 0 200 100",
    },
    el(
      "text",
      {
        x: 100,
        y: 50,
        "text-anchor": "middle",
        fill: palette.emptyStateText,
        "font-family": "sans-serif",
      },
      escapeXml(labels?.systemNoNodes ?? DEFAULT_EMPTY_STATE_LABELS.systemNoNodes),
    ),
  );
}

export function renderFromLayout(
  layoutResult: LayoutResult,
  styles: ResolvedStyles,
  title?: string,
  serviceIdsWithDeploy?: Set<string>,
  displayMode?: DisplayMode,
  childLevelLinks?: Map<string, string>,
  options?: RenderOptions,
): string {
  const palette = resolvePalette(options?.theme);
  if (layoutResult.nodes.size === 0 && layoutResult.containers.length === 0) {
    return renderEmptyCanvas(palette, options?.emptyLabels);
  }

  assignChipZones(layoutResult, styles, palette, serviceIdsWithDeploy);

  const padding = 40;
  const width = layoutResult.width + padding;
  const height = layoutResult.height + padding;

  const parts: string[] = [];

  // Defs: arrow markers
  const arrowMarkers = renderArrowMarkers(lineStylesOf(styles, layoutResult.edges));
  parts.push(el("defs", {}, ...arrowMarkers));

  // Background
  parts.push(el("rect", { width, height, fill: palette.canvasBg, rx: 0 }));

  // Title label (when no containers — e.g., system-level view)
  if (title) {
    parts.push(
      el(
        "text",
        {
          x: padding / 2,
          y: padding / 2 + 4,
          fill: palette.textMuted,
          "font-size": "14px",
          "font-family": "sans-serif",
          "font-weight": "bold",
        },
        escapeXml(title),
      ),
    );
  }

  // Ghost ancestor containers (outermost first)
  for (const container of layoutResult.containers) {
    if (container.ghost) {
      parts.push(renderContainer(container, containerStyleOf(styles, container, palette), true));
    }
  }

  // Ghost band frames (#2823): their own branch, not a node's style.
  for (const container of layoutResult.containers) {
    if (container.ghostBand !== undefined) {
      const base = styles.defaultNodeStyle;
      parts.push(renderBandFrame(container, palette, base.fontFamily, base.borderRadius));
    }
  }

  // Focused container
  for (const container of layoutResult.containers) {
    if (!container.ghost && container.ghostBand === undefined) {
      const containerStyle = containerStyleOf(styles, container, palette);
      const diffState = options?.containerDiffState?.get(container.id);
      parts.push(
        renderContainer(
          container,
          containerStyle,
          false,
          diffState,
          palette,
          styles.boundaryFrames,
          styles.teamFrames,
        ),
      );
    }
  }

  const overlay = options?.facetOverlay;
  // A collapse stub is asked for first, by its id: it has a path like any card on
  // the canvas, but no node declared anything there, so only the folded map knows
  // its facets (#4356, TPL-1886). A card that knows its path is ringed by what that
  // node declared (#2934), and so is the end of an edge on the frame of the page's
  // service (#4345); the bare union would ring every node sharing the id. What has
  // no path reads the bare map.
  const facetsFor = (
    nodeId: string,
    layoutId: string,
    path?: readonly string[],
  ): readonly string[] =>
    layoutResult.foldedFacetMembership?.get(nodeId) ??
    (path !== undefined
      ? overlay?.membershipByPath.get(nodePathRefId(path))
      : (overlay?.membership.get(nodeId) ?? overlay?.membership.get(layoutId))) ??
    [];

  parts.push(...renderEdgeLayer(layoutResult, styles, palette, facetsFor, overlay, options));

  // Nodes (ghost users first, then normal children). As with edges, a ghost
  // node that is diff-tagged (added / removed / changed) gets promoted to the
  // normal group so the diff colors are not flattened by the wrapper opacity.
  const ghostNodeParts: string[] = [];
  const normalNodeParts: string[] = [];
  const shapes = new Set<ResolvedNodeStyle["shape"]>();
  // The deploy layout encodes per-container instances as `containerId::unitId`
  // (the map `nodeId`), but resolved styles are keyed by the bare unit id —
  // `layoutNode.id`, the original AST id (Issue #735 / #1666).
  // So the lookups below fall back to `layoutNode.id`, which lets deploy units
  // pick up their resolved style — notably the Icon Mode `shape: url(...)`,
  // without which they hit `defaultNodeStyle` and never render an icon. For
  // system-view nodes `layoutNode.id === nodeId`, so the fallback is a no-op, except
  // for a domain card with a key (#4383), which is looked up by its path.
  // Diff state is per card, so it is looked up by `nodeId` first: the bare id
  // may be another card's key, that of the same unit drawn unclassified (#4355).
  // The element id — `data-node-id` and every per-node lookup keyed by it — is
  // the Map key only where the layout says the key is the identity (deploy,
  // `nodeIdentity: "key"`). Otherwise it is the node's own bare id: the
  // multi-system root keys its Map by (system, id) so two same-named nodes both
  // survive the merge, while the id space the app, the outline and the
  // permalinks read stays the bare id (#2917).
  const elementIdOf = (mapKey: string, layoutNode: LayoutNode): string =>
    layoutResult.nodeIdentity === "key" ? mapKey : cardNodeId(layoutNode);
  for (const [mapKey, layoutNode] of layoutResult.nodes) {
    const nodeId = elementIdOf(mapKey, layoutNode);
    const paintPath = layoutNode.path ?? layoutNode.sourcePath;
    const nodeStyle = resolveNodeStyle(
      styles,
      nodeId,
      layoutNode.annotations,
      layoutNode.id,
      paintPath,
    );
    const byPath =
      layoutNode.path !== undefined && options?.nodeDiffMetaByPath !== undefined
        ? options.nodeDiffMetaByPath
        : undefined;
    const diffMeta = byPath
      ? byPath.get(nodePathRefId(layoutNode.path!))
      : (options?.nodeDiffMeta?.get(nodeId) ?? options?.nodeDiffMeta?.get(layoutNode.id));
    const diffState = byPath
      ? diffMeta?.state
      : (diffMeta?.state ??
        options?.nodeDiffState?.get(nodeId) ??
        options?.nodeDiffState?.get(layoutNode.id));
    const rendered = layoutNode.tags?.includes(CATEGORY_STUB_TAG)
      ? renderCategoryStub(
          layoutNode,
          palette,
          facetsFor(nodeId, layoutNode.id, paintPath),
          overlay !== undefined,
          overlay?.colorOf,
        )
      : renderNode(
          layoutNode,
          nodeStyle,
          nodeId,
          palette,
          serviceIdsWithDeploy,
          displayMode,
          childLevelLinks,
          diffState,
          diffMeta,
          facetsFor(nodeId, layoutNode.id, paintPath),
          overlay !== undefined,
          overlay?.colorOf,
          styles.boundaryFrames,
          layoutResult.shapeInsetsApplied ?? false,
          cardControlNames(options?.nodeControls, options?.emptyLabels),
        );
    // A folded card says a domain's name as its frame did, which is not dimmed either.
    const isDimmedGhost =
      layoutNode.ghost &&
      !layoutNode.folded &&
      (diffState === undefined || diffState === "unchanged");
    if (isDimmedGhost) {
      ghostNodeParts.push(rendered);
    } else {
      normalNodeParts.push(renderFoldedCard(layoutNode, rendered, palette, options));
    }
    shapes.add(nodeStyle.shape);
  }
  parts.push(...renderPictureDefs(shapes));
  if (ghostNodeParts.length > 0) {
    parts.push(el("g", { class: "ghost-nodes", opacity: GHOST_OPACITY }, ...ghostNodeParts));
  }
  parts.push(el("g", { class: "nodes" }, ...normalNodeParts));

  // Collapsible-category controls: a ⊖ button + hover-revealed extent frame for
  // each open `external` / `infra` group on the system view (Issue #1821).
  // Interactive chrome only — omitted from static outputs (export / render / CLI).
  if (options?.interactive) {
    const categoryControls = renderCategoryControls(layoutResult, palette, options.emptyLabels);
    if (categoryControls) parts.push(categoryControls);
    const groupControls = renderGroupControls(layoutResult, palette, options);
    if (groupControls) parts.push(groupControls);
    // In-place expansion is orthogonal to Group by and targets the ungrouped root
    // (view extraction only derives expansion there, #1921), so the ⊕/⊖ controls
    // only appear there. `render()` sets `expandable` from the slice.
    if (!options?.groupBy && options?.expandable) {
      const expandControls = renderExpandControls(layoutResult, palette, options.emptyLabels);
      if (expandControls) parts.push(expandControls);
    }
  }

  // Legend footer (Issue #887) — rendered as a band below the diagram so
  // it survives panning and is preserved by single-file SVG exports.
  // The footer's height extends the outer viewBox; positioning is handled
  // via a translate at y=height of the diagram body.
  let totalHeight = height;
  // The overlay contributes its own colour key, so the band is drawn whenever
  // *either* an authored legend applies or facets are selected — a reader
  // looking at coloured rings must be able to find out what they mean, even in a
  // model that declares no `legend` at all (#2174).
  const facetLegendBlock =
    overlay && overlay.entries.length > 0
      ? {
          title: options?.facetLegendTitle ?? "Facets",
          rows: overlay.entries.map((e) => ({ color: e.color, label: e.label })),
        }
      : undefined;
  const hasAuthoredLegend =
    !!options?.legends && options.legends.length > 0 && !!options?.viewScope;
  if (hasAuthoredLegend || facetLegendBlock) {
    const footer = buildLegendFooter(
      options?.legends ?? [],
      options?.viewScope ?? "system",
      options?.styleSheets ?? [],
      width,
      palette,
      options?.legendUsage,
      facetLegendBlock,
    );
    if (footer) {
      parts.push(el("g", { transform: `translate(0,${height})` }, footer.svg));
      totalHeight = height + footer.height;
    }
  }

  return svgRoot(width, totalHeight, ...parts);
}
