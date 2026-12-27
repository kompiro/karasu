import { iconViewBox, type SvgIconDef } from "../shapes/shape-registry.js";
import { ICON_CARD_WIDTH } from "./layout-measure.js";
import type { DisplayMode, LayoutNode, Rect } from "./layout-types.js";
import { floor4, round2 } from "./svg-number.js";

/**
 * The box an external icon's body is drawn into.
 *
 * In icon mode a card design (an icon with text slots) is drawn from the node's
 * top-left corner at one scale, the one that makes it {@link ICON_CARD_WIDTH}
 * wide, whatever the node's box is: a card without a description is 160×56 and a
 * deploy unit's card is measured from its text, and filling either distorted the
 * pictogram (#4358). Every built-in design is 160 wide, so its scale is 1. Its slots
 * follow the same box, so the pictogram and the label sit where they do on the
 * organization view's icon cards. The design may reach below a shorter card;
 * where its slots have to stay is in docs/spec/style.md. An icon with no slots
 * still fills the box.
 *
 * In shape mode the box is measured from the text, so filling it stretches the
 * drawing off-aspect — a 160×100 viewBox landed in a 286×84 card at
 * `scale(1.79, 0.84)` (#2696). There the body is fitted inside the box instead,
 * keeping its viewBox ratio, and the leftover space goes where the icon has
 * least to say about it (see below).
 *
 * The card frame stays on the full node box either way, so the outline edges
 * and chrome attach to is the one that is drawn (TPL-2385).
 */
export function iconBodyBox(
  node: LayoutNode,
  iconDef: SvgIconDef,
  displayMode: DisplayMode | undefined,
): Rect {
  const { width: vw, height: vh } = iconViewBox(iconDef);
  // A malformed viewBox (non-finite or degenerate) has no ratio to preserve.
  if (!(vw > 0) || !(vh > 0)) return node;
  if (displayMode === "icon") {
    if (!iconDef.labelSlot) return node;
    const height = (vh * ICON_CARD_WIDTH) / vw;
    return { x: node.x, y: node.y, width: ICON_CARD_WIDTH, height };
  }

  // One scale, floored to the precision the transform is emitted at, and both
  // sides derived from it: rounding each side on its own would put the two
  // axes on subtly different scales, which is the distortion being fixed here,
  // and rounding up would put the drawing outside the box it was fitted into.
  const scale = floor4(Math.min(node.width / vw, node.height / vh));
  const width = vw * scale;
  const height = vh * scale;
  // The body reaching here is a standalone drawing with no layout of its own to
  // line up against — a card design's body is not fitted at all in shape mode,
  // only its pictogram is drawn (see `renderNode`) — so it is centred.
  return {
    x: round2(node.x + (node.width - width) / 2),
    y: round2(node.y + (node.height - height) / 2),
    width,
    height,
  };
}
