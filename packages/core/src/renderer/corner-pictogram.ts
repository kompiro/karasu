import {
  getIconDef,
  PICTOGRAM_OFFSET,
  PICTOGRAM_SIZE,
  pictogramGroup,
  type SvgIconDef,
} from "../shapes/shape-registry.js";
import type { ResolvedNodeStyle } from "../types/style.js";
import type { DisplayMode, LayoutNode } from "./layout-types.js";
import { shapeNameOf } from "./node-style.js";
import { el } from "./svg-builder.js";

/**
 * The card an author's SVG file is drawn on: the slots of the built-in card designs, so
 * that an icon-mode card with a file's icon writes its text where its neighbours do.
 */
export const PICTURE_CARD: SvgIconDef = {
  name: "picture",
  body: "",
  viewBoxWidth: 160,
  viewBoxHeight: 100,
  labelSlot: { x: 30, y: 19, textAnchor: "start" },
  descriptionSlot: { x: 8, y: 44, textAnchor: "start" },
};

const pictureOf = (shape: ResolvedNodeStyle["shape"]): string | undefined =>
  typeof shape === "string" ? undefined : shape.picture;

/** The icon `shape` is drawn with, or `undefined` for one that is no icon. */
export function iconDefOf(shape: ResolvedNodeStyle["shape"]): SvgIconDef | undefined {
  return pictureOf(shape) === undefined ? getIconDef(shapeNameOf(shape)) : PICTURE_CARD;
}

/**
 * The drawing in the card's top-left corner, when it is all a card draws of its icon.
 *
 * An icon that declares text slots is a card design: its 160×100 body has its own label /
 * description layout. Icon mode uses the body and its slots whole, at one size on every
 * card (see `iconBodyBox`). Shape mode measures the card from the node's text instead, so
 * only the pictogram is taken: it is placed in the card's padding corner at native size
 * and the text is drawn by the stack every other shape uses (#2803).
 *
 * An author's SVG file is drawn here in both modes, as an image and never as elements
 * of the diagram (#4501).
 */
export function cornerPictogramOf(
  node: LayoutNode,
  style: ResolvedNodeStyle,
  displayMode: DisplayMode | undefined,
): string | undefined {
  const x = node.x + PICTOGRAM_OFFSET.x;
  const y = node.y + PICTOGRAM_OFFSET.y;
  const picture = pictureOf(style.shape);
  if (picture !== undefined) {
    return el("image", {
      x,
      y,
      width: PICTOGRAM_SIZE,
      height: PICTOGRAM_SIZE,
      preserveAspectRatio: "xMidYMid meet",
      href: picture,
    });
  }
  if (typeof style.shape === "string" || displayMode === "icon") return undefined;
  const icon = iconDefOf(style.shape);
  return icon?.labelSlot ? pictogramGroup(icon, style.color, x, y) : undefined;
}

/**
 * A drawing of this renderer without the SVG files of its author, for a host that turns
 * it into pixels itself: how long a picture takes to draw has no bound that its size
 * shows, and anyone can send one. The card and its text stay.
 */
export function withoutPictures(svg: string): string {
  // Neither text nor an attribute can hold a `<`: both are escaped.
  return svg.replace(/<image\b[^>]*>/g, "");
}
