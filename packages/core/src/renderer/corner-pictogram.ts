import {
  getIconDef,
  PICTOGRAM_OFFSET,
  PICTOGRAM_SIZE,
  pictogramGroup,
  type SvgIconDef,
} from "../shapes/shape-registry.js";
import type { ResolvedNodeStyle, ShapePicture } from "../types/style.js";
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

const pictureOf = (shape: ResolvedNodeStyle["shape"]): ShapePicture | undefined =>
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
    return el("use", { href: `#${picture.id}`, x, y });
  }
  if (typeof style.shape === "string" || displayMode === "icon") return undefined;
  const icon = iconDefOf(style.shape);
  return icon?.labelSlot ? pictogramGroup(icon, style.color, x, y) : undefined;
}

/**
 * The pictures of `shapes`, each defined once however many cards show it: written on every
 * card, a 64 KiB file on a hundred cards makes a drawing of megabytes.
 */
export function renderPictureDefs(shapes: Iterable<ResolvedNodeStyle["shape"]>): string[] {
  const pictures = new Map<string, string>();
  for (const shape of shapes) {
    const picture = pictureOf(shape);
    if (picture) pictures.set(picture.id, picture.dataUri);
  }
  if (pictures.size === 0) return [];
  const images = [...pictures].map(([id, href]) =>
    el("image", {
      id,
      width: PICTOGRAM_SIZE,
      height: PICTOGRAM_SIZE,
      preserveAspectRatio: "xMidYMid meet",
      href,
    }),
  );
  return [el("defs", {}, ...images)];
}

/**
 * `content`, the drawings of several levels in one document, with each picture defined once
 * and before all of them: a level can be hidden, and every level that shows a picture
 * defines it.
 */
export function withSharedPictures(content: string): string {
  const pictures = new Set<string>();
  const levels = content.replace(
    /<defs>\s*(?:<image id="krs-picture-[^>]*>\s*)+<\/defs>/g,
    (defs) => {
      for (const picture of defs.match(/<image [^>]*>/g) ?? []) pictures.add(picture);
      return "";
    },
  );
  return pictures.size === 0 ? content : el("defs", {}, ...pictures) + levels;
}

/**
 * A drawing of this renderer without the SVG files of its author, for a host that turns
 * it into pixels itself: how long a picture takes to draw has no bound that its size
 * shows, and anyone can send one. The card and its text stay.
 */
export function withoutPictures(svg: string): string {
  // Neither text nor an attribute can hold a `<`: both are escaped.
  return svg.replace(/<(?:image id="|use href="#)krs-picture-[^>]*>/g, "");
}
