/**
 * Card measurement and construction for the layout pipelines (#2512): the
 * owner-chip resolver, the LayoutNode constructor, and measureNode with its
 * explicit MeasureContext. Everything here is pure — the context replaced the
 * former module-level set/reset state.
 */
import type { KrsNode, LinkEntry } from "../types/ast.js";
import type { FoldedCard } from "./folded-relations.js";
import { OWNABLE_KIND_SET } from "../types/ast.js";
import { displayGroupId, teamPathOf } from "../types/group-key.js";
import type { ViewSlice } from "../view/view-slice.js";
import { webLinkCount } from "./corner-buttons.js";
import { wrapToWidth } from "./svg-builder.js";
import { getShapeContentInset, getShapePortFrame } from "../shapes/shape-registry.js";
import { summarizeDescription } from "./description-summary.js";
import {
  CHAR_WIDTH,
  NODE_PADDING_X,
  NODE_PADDING_Y,
  estimateTextWidth,
  teamChipText,
  LINE_HEIGHT,
  DESCRIPTION_FONT_RATIO,
  DESC_MAX_CONTENT_WIDTH,
  DESC_MAX_LINES,
  metaChipWidth,
} from "./rendering-constants.js";
import type {
  LayoutNode,
  LayoutNodeProperties,
  DisplayMode,
  LayoutOptions,
  Rect,
} from "./layout-types.js";

export const ICON_CARD_WIDTH = 160;
const ICON_CARD_HEIGHT_WITH_DESC = 100;
const ICON_CARD_HEIGHT_NO_DESC = 56;

/**
 * A card's resolved owner: the team `id` the `data-team-button` navigates by,
 * and the `label` the chip shows (the id when the team declared no label).
 */
interface CardOwner {
  id: string;
  /** The team's full path, organization first; absent when the index holds bare ids. */
  path?: readonly string[];
  label: string;
}

/**
 * Resolves a node's owner, or `undefined` when its kind carries no owner chip.
 * Takes the lookup id separately from the kind because the lookup key is the
 * node's **full path** (`nodePathRefId`, #2548) — `ownerIndex` is path-keyed —
 * while the kind gate reads the node itself. Callers bind the canvas scope
 * (`canvasOwnerOf` / `frameOwnerOf` in layout.ts); ghost placers pass the
 * encoded path of the node they place.
 */
export type OwnerResolver = (kind: string, id: string) => CardOwner | undefined;

/**
 * The single kind gate for the owner chip (Issue #2157). Every kind a team can
 * `owns` ({@link OWNABLE_KIND_SET}) shows one — before this, three inline
 * `service | domain` checks silently dropped a `client`'s owner even though
 * `ownerIndex` had it and the `Group by: team` frame used it.
 */
export function makeOwnerResolver(
  ownerIndex?: Map<string, string>,
  teamLabels?: ReadonlyMap<string, string>,
): OwnerResolver {
  return (kind, id) => {
    if (!OWNABLE_KIND_SET.has(kind)) return undefined;
    const key = ownerIndex?.get(id);
    if (key === undefined) return undefined;
    const teamId = displayGroupId(key);
    return { id: teamId, path: teamPathOf(key), label: teamLabels?.get(key) ?? teamId };
  };
}

/**
 * What measureNode needs beyond the node itself: the display mode, the
 * style-fed shape lookup, and the effective-annotation resolver. An explicit
 * parameter (this used to be module-level set/reset state), so `layout()` is
 * reentrant and a forgotten reset cannot recur.
 *
 * measureNode's shape lookup must use the same annotation set renderFromLayout
 * resolves styles with, or a node whose shape comes from an annotation
 * selector measures as a box and renders as a hexagon (found in the #2412
 * review's migration-coexistence trace). That is why layoutInner builds this
 * once — after inheritance is built — and hands the *same* object to
 * layoutMultipleSystems, which resolves both its measurement and its
 * `LayoutNode.annotations` through this one context (#2515).
 */
export interface MeasureContext {
  /** `undefined` is the meaningful "shape mode" default — name it explicitly. */
  displayMode: DisplayMode | undefined;
  /** `undefined` when the caller has no resolved styles (drawio export, bare-layout tests). */
  shapeForNode: LayoutOptions["shapeForNode"];
  /** `undefined` for the same callers: without resolved styles no chip is drawn. */
  chipZoneFor?: LayoutOptions["chipZoneFor"];
  borderWidthFor?: LayoutOptions["borderWidthFor"];
  /**
   * Required, not optional: a context missing the resolver would silently
   * measure with raw annotations while renderFromLayout resolves styles with
   * inherited ones — the #2412 class this type exists to make
   * unrepresentable.
   */
  effectiveAnnotations: (n: KrsNode) => string[];
  /**
   * The label the card draws (a promoted resource's `resourceLabelMap` entry
   * before its own label). Required for the same reason: a card measured by
   * its id but drawn with a longer label overflows its box (#3794).
   */
  drawnLabel: (n: KrsNode) => string;
  /** What the table of an entity links to; set for an entity view. */
  tableLinksOf?: (n: KrsNode) => readonly LinkEntry[] | undefined;
}

/** What the cards of `slice` read from it. */
export function cardLookupsOf({
  resourceLabelMap,
  mappedTables,
}: ViewSlice): Pick<MeasureContext, "drawnLabel" | "tableLinksOf"> {
  return {
    drawnLabel: (n) => resourceLabelMap.get(n.id) ?? n.label ?? n.id,
    tableLinksOf: (n) => mappedTables?.get(n)?.links,
  };
}

/**
 * Build a {@link LayoutNode} from a KrsNode plus its placement. The derived
 * fields (tags, description summary, link count, …) are uniform across every
 * card the layout mints; what varies per call site — the display label,
 * annotation resolution, owner chip, ghost muting, ghost-row sub-label, and
 * the layout key (qualified ids for ghost-system services) — comes in through
 * `key` and `opts`. Every card gets the same shape: `ghost` is always present
 * (false unless the site marks the card ghost) and `subLabel` is simply
 * undefined outside the ghost rows. Consumers read both by truthiness, so the
 * old literals' key-presence differences carried no meaning.
 */
export function makeLayoutNode(
  node: FoldedCard,
  key: string,
  opts: {
    label: string;
    annotations: string[];
    owner?: CardOwner;
    x: number;
    y: number;
    width: number;
    height: number;
    subLabel?: string;
    ghost?: boolean;
    /** The ghost band side (#2823); set only on a band card. */
    ghostBand?: "above" | "below";
    /** Full path of the node (see `LayoutNode.path`); omitted for ghosts and stubs. */
    path?: readonly string[];
    /** See `LayoutNode.sourcePath`. */
    sourcePath?: readonly string[];
    /** See `LayoutNode.tableLinks`. */
    tableLinks?: readonly LinkEntry[];
  },
): LayoutNode {
  return {
    kind: node.kind,
    tags: node.tags,
    id: key,
    path: opts.path,
    ...(opts.sourcePath !== undefined ? { sourcePath: opts.sourcePath } : {}),
    label: opts.label,
    annotations: opts.annotations,
    subLabel: opts.subLabel,
    properties: extractLayoutProperties(node, opts.owner),
    descriptionSummary: node.properties.description
      ? summarizeDescription(node.properties.description)
      : undefined,
    linkCount: webLinkCount(node.properties.links),
    tableLinks: opts.tableLinks,
    hasChildren: node.children.length > 0,
    hasDescription: !!node.properties.description,
    x: opts.x,
    y: opts.y,
    width: opts.width,
    height: opts.height,
    ghost: opts.ghost ?? false,
    ...(node.folded ? { folded: node.folded } : {}),
    ...(opts.ghostBand !== undefined ? { ghostBand: opts.ghostBand } : {}),
  };
}

const INFO_BUTTON_WIDTH = 24;

function extractLayoutProperties(node: KrsNode, owner?: CardOwner): LayoutNodeProperties {
  const props: LayoutNodeProperties = {
    description: node.properties.description,
    links: node.properties.links,
  };
  if (node.kind === "user") props.role = node.properties.role;
  if (owner) {
    props.team = owner.id;
    props.teamPath = owner.path;
    props.teamLabel = owner.label;
  }
  if (node.kind === "client" && node.properties.resources.length > 0) {
    props.resources = node.properties.resources;
  }
  if (node.kind === "client" && node.properties.capabilities.length > 0) {
    props.capabilities = node.properties.capabilities;
  }
  return props;
}

export function measureNode(
  node: KrsNode,
  owner: CardOwner | undefined,
  ctx: MeasureContext,
  /**
   * The card's full path (`LayoutNode.path`), so the shape it is measured for
   * is the one it is drawn with when two nodes share its id (#2934), or a
   * ghost's `sourcePath`.
   */
  path?: readonly string[],
): { width: number; height: number } {
  if (ctx.displayMode === "icon") {
    return {
      width: ICON_CARD_WIDTH,
      height: node.properties.description ? ICON_CARD_HEIGHT_WITH_DESC : ICON_CARD_HEIGHT_NO_DESC,
    };
  }

  const labelWidth = estimateTextWidth(ctx.drawnLabel(node), CHAR_WIDTH);
  // Measure the summary the renderer draws (descriptionSummary), not the raw
  // markdown: a long or markdown-heavy description otherwise widens the card
  // and reserves wrap lines for text that is never rendered (review of #2399).
  const description = node.properties.description
    ? summarizeDescription(node.properties.description)
    : undefined;
  const role = node.kind === "user" ? node.properties.role : undefined;
  const resources = node.kind === "client" ? node.properties.resources : [];
  const capabilities = node.kind === "client" ? node.properties.capabilities : [];

  // Description may widen the box up to DESC_MAX_CONTENT_WIDTH so short
  // descriptions render whole; longer ones wrap into up to DESC_MAX_LINES
  // lines before truncating (#2366 proposal C).
  const descWidth = description
    ? Math.min(
        estimateTextWidth(description, CHAR_WIDTH * DESCRIPTION_FONT_RATIO),
        DESC_MAX_CONTENT_WIDTH,
      )
    : 0;
  const roleWidth = role ? estimateTextWidth(role, CHAR_WIDTH * DESCRIPTION_FONT_RATIO) : 0;

  // Meta row: link count icon + team chip
  const hasMetaRow = webLinkCount(node.properties.links) > 0 || !!owner;
  let metaWidth = 0;
  if (hasMetaRow) {
    if (webLinkCount(node.properties.links) > 0)
      metaWidth += metaChipWidth(String(webLinkCount(node.properties.links)));
    if (owner) {
      if (metaWidth > 0) metaWidth += CHAR_WIDTH; // spacing
      metaWidth += metaChipWidth(teamChipText(owner.label));
    }
  }

  // Info button adds width for nodes with children and description
  const infoButtonExtra = node.children.length > 0 && description ? INFO_BUTTON_WIDTH : 0;

  // Resource badge (client-only): "📦 ×N" — one line regardless of count.
  const hasResourceBadge = resources.length > 0;
  const resourceBadgeWidth = hasResourceBadge ? metaChipWidth(`×${resources.length}`) : 0;

  // Capability badge (client-only): "🔐 ×N" — same single-line pattern as resource.
  const hasCapabilityBadge = capabilities.length > 0;
  const capabilityBadgeWidth = hasCapabilityBadge ? metaChipWidth(`×${capabilities.length}`) : 0;

  let width =
    Math.max(
      labelWidth,
      descWidth,
      roleWidth,
      metaWidth,
      resourceBadgeWidth,
      capabilityBadgeWidth,
      80,
    ) +
    NODE_PADDING_X * 2 +
    infoButtonExtra;
  let height = NODE_PADDING_Y * 2 + LINE_HEIGHT;
  if (description) {
    // Same wrap the renderer performs (renderDefaultText), so the reserved
    // height always matches the drawn line count.
    const descLines = wrapToWidth(
      description,
      width - NODE_PADDING_X * 2,
      CHAR_WIDTH * DESCRIPTION_FONT_RATIO,
      DESC_MAX_LINES,
    ).length;
    height += LINE_HEIGHT * descLines;
  }
  if (role) height += LINE_HEIGHT;
  if (hasResourceBadge) height += LINE_HEIGHT;
  if (hasCapabilityBadge) height += LINE_HEIGHT;
  if (hasMetaRow) height += LINE_HEIGHT;

  // Shape-inset surplus (#2366 proposal F): grow the card where the shape's
  // own insets exceed the base padding, so the renderer's inset-aware content
  // box keeps the usable width the content was measured for. Fixed-point
  // because proportional insets depend on the final size; run to sub-pixel
  // convergence — a coarse cutoff left the drawn wrap width ~2px under the
  // measured one, enough to flip a description's line count (#2412 review).
  // Without a shapeForNode hook the card keeps padding-only clearance
  // (pre-F behavior), and renderFromLayout is told not to apply insets.
  const annotations = ctx.effectiveAnnotations(node);
  const shapeName = ctx.shapeForNode?.(node.id, annotations, path);
  const insetFn = shapeName ? getShapeContentInset(shapeName) : undefined;
  if (insetFn) {
    const contentW = width - NODE_PADDING_X * 2;
    const contentH = height - NODE_PADDING_Y * 2;
    for (let i = 0; i < 25; i++) {
      const ins = insetFn(width, height);
      const wantW =
        contentW + Math.max(NODE_PADDING_X, ins.left) + Math.max(NODE_PADDING_X, ins.right);
      // Insets are content-safe boundaries (breathing room baked in by the
      // shape), so both axes clamp per side to max(padding, inset) and the
      // renderer centres the stack on the same clearance box.
      const wantH =
        contentH + Math.max(NODE_PADDING_Y, ins.top) + Math.max(NODE_PADDING_Y, ins.bottom);
      if (wantW <= width + 0.25 && wantH <= height + 0.25) break;
      width = Math.max(width, wantW);
      height = Math.max(height, wantH);
    }
    const stroke = ctx.borderWidthFor?.(node.id, annotations, path) ?? 0;
    width = widthClearOfBulge(shapeName!, width, height, stroke / 2, (w) =>
      ctx.chipZoneFor?.(
        makeLayoutNode(node, node.id, {
          label: ctx.drawnLabel(node),
          annotations,
          owner,
          path,
          tableLinks: ctx.tableLinksOf?.(node),
          x: 0,
          y: 0,
          width: w,
          height,
        }),
      ),
    );
  }

  return { width, height };
}

/** Least distance between the corner lane and the outside of a medallion's stroke. */
const BULGE_CLEARANCE = 1;

/**
 * The width at which the corner lane stops short of the medallion on the top
 * edge (#4376). The lane is packed from the right corner and hangs below the
 * border, so on a narrow card a long chip reaches the circle. A px of card
 * moves the two half a px apart, and may lengthen an elided chip label, hence
 * the loop.
 */
function widthClearOfBulge(
  shapeName: string,
  width: number,
  height: number,
  /** How far the medallion's stroke reaches past its radius. */
  halfStroke: number,
  laneAt: (width: number) => Rect | undefined,
): number {
  const frameFn = getShapePortFrame(shapeName);
  for (let i = 0; i < 25; i++) {
    const bulge = frameFn?.(width, height).top.bulge;
    const lane = bulge && laneAt(width);
    if (!lane || lane.width <= 0) return width;
    // The lane's left end is a half circle: a chip's pill or a round button.
    const r = lane.height / 2;
    const reach = bulge.r + halfStroke + r + BULGE_CLEARANCE;
    const dy = lane.y + r - bulge.r;
    if (dy >= reach) return width;
    const short = width * bulge.at + Math.sqrt(reach * reach - dy * dy) - (lane.x + r);
    if (short <= 0.25) return width;
    width = Math.ceil(width + short * 2);
  }
  return width;
}
