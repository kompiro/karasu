import type { ResolvedNodeStyle, ResolvedStyles } from "../types/style.js";
import type { ContainerRect, LayoutNode } from "./layout-types.js";
import { getShapeContentInset, type ShapeInsets } from "../shapes/shape-registry.js";
import type { LaneInset } from "./corner-lane.js";
import { nodeStyleKey } from "../resolver/style-resolver.js";
import { nodePathRefId } from "../parser/node-path.js";
import { freeCardKey } from "../view/ghost-key.js";

export const ZERO_INSETS: ShapeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The id of the node a card stands for. `LayoutNode.id` is what the canvas knows
 * the card by, a key where another card has the node's id (#4383); the path is
 * the node's own, so its last segment is the id.
 */
export function cardNodeId(node: Pick<LayoutNode, "id" | "path">): string {
  return node.path?.at(-1) ?? node.id;
}

/** What the drawn edges call a card in place of its id, where another one has that id too. */
export function cardKey(node: Pick<LayoutNode, "id" | "path" | "key">): string | undefined {
  const key = node.key ?? node.id;
  return key === cardNodeId(node) ? undefined : key;
}

/**
 * Gives a key to each card whose id an earlier one of `cards` has: the nodes of two systems
 * may share an id (#4411). The earlier card keeps its id as its key, unless the edges
 * call the frame of an expanded service by it (#4096).
 */
export function keyCardsOfOneId(
  cards: ReadonlyMap<string, LayoutNode>,
  expandedFrames: Iterable<ContainerRect>,
): void {
  const seen = new Set([...expandedFrames].flatMap((frame) => frame.nodeId ?? []));
  const taken = new Set([...seen, ...[...cards.values()].map((node) => node.id)]);
  for (const node of cards.values()) {
    if (seen.has(node.id)) node.key = freeCardKey(node.path?.slice(0, -1) ?? [], node.id, taken);
    seen.add(node.id);
  }
}

/** Registry name of a resolved shape (a builtin keyword or an icon URL). */
export function shapeNameOf(shape: ResolvedNodeStyle["shape"]): string {
  return typeof shape === "string" ? shape : shape.url;
}

/**
 * The per-node style fallback chain, shared by renderFromLayout and the
 * measurement-time shapeForNode hook so the two can never resolve different
 * styles (#2412 review). `layoutId` is the deploy `containerId::unitId`
 * carrier — resolved styles are keyed by the bare unit id (#735 / #1666).
 *
 * `path` is the card's `LayoutNode.path`, or the `sourcePath` of a ghost. It is looked up first, so two nodes
 * that share an id are each drawn with their own style rather than with the
 * one the bare entry holds (#2934). A card without one (a deploy unit) and a
 * path the style pass did not record (a stub) fall through to the
 * id-keyed chain.
 */
export function resolveNodeStyle(
  styles: ResolvedStyles,
  id: string,
  annotations: readonly string[] | undefined,
  layoutId?: string,
  path?: readonly string[],
): ResolvedNodeStyle {
  return (
    (path !== undefined ? styles.nodesByPath.get(nodePathRefId(path)) : undefined) ??
    styles.nodes.get(nodeStyleKey(id, annotations)) ??
    styles.nodes.get(id) ??
    (layoutId !== undefined ? styles.nodes.get(layoutId) : undefined) ??
    styles.defaultNodeStyle
  );
}

/**
 * The two insets the corner lane needs (#2420). Content insets are what the
 * shape registry exposes today, and they are the conservative choice: the lane
 * lands inside the shape's drawn body on every registered shape, where the
 * bounding box would hang the ⓘ over the empty strip beside a card's medallion or a
 * hexagon's cut corner. Slice C's `portFrame` may offer a tighter outline.
 */
export function laneInsetOf(
  style: ResolvedNodeStyle,
  node: LayoutNode,
  applyShapeInsets: boolean,
): LaneInset {
  // Gated on `applyShapeInsets` for the same reason the text is: when the
  // layout measured a card with flat padding, the drawing has to use flat
  // padding too, or the lane drops to a content top the text does not observe
  // and lands on the first line.
  const insets = applyShapeInsets ? shapeInsetsOf(style, node.width, node.height) : ZERO_INSETS;
  return { top: insets.top, right: insets.right };
}

/** Content insets for a node's resolved shape, or zeros (box, external icons). */
export function shapeInsetsOf(
  style: ResolvedNodeStyle,
  width: number,
  height: number,
): ShapeInsets {
  return getShapeContentInset(shapeNameOf(style.shape))?.(width, height) ?? ZERO_INSETS;
}
