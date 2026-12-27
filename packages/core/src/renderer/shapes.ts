import type { ResolvedNodeStyle } from "../types/style.js";
import { el } from "./svg-builder.js";
import { NODE_PADDING_Y } from "./rendering-constants.js";
import {
  registerShape,
  getShape,
  type ShapeContext,
  type ShapeRenderFn,
  type ShapeContentInsetFn,
  type ShapePortFrameFn,
  clearRegistry,
} from "../shapes/shape-registry.js";
// The built-in icon set registers itself on import, so any surface that can
// draw a shape can also draw `url("<built-in>")` (#2802, TPL-2802).
import { registerBuiltinIcons } from "../shapes/builtin-icons.js";

// ---------------------------------------------------------------------------
// Built-in shape definitions
// ---------------------------------------------------------------------------

const box: ShapeRenderFn = (ctx) =>
  el("rect", {
    x: ctx.x,
    y: ctx.y,
    width: ctx.width,
    height: ctx.height,
    rx: ctx.borderRadius,
    ry: ctx.borderRadius,
    fill: ctx.fill,
    stroke: ctx.stroke,
    "stroke-width": ctx.strokeWidth,
    "stroke-dasharray": ctx.strokeDasharray || undefined,
  });

/** Medallion radius of a medallion card's pictogram at full size. */
const MEDALLION_R = 13;

/** Corner radius of a medallion card's `rect`. */
const MEDALLION_CARD_RADIUS = 8;

/**
 * Medallion radius for a given card height: full size from ~72px up. Scaled
 * down on short cards (the 56px icon-mode card): a fixed 13px radius put the
 * pictogram exactly on the box-centred label baseline there (#2412 review).
 */
function medallionRadius(h: number): number {
  return Math.min(MEDALLION_R, h * 0.18);
}

/**
 * Marks what is drawn inside a medallion. The compare-mode CSS strokes every
 * path and circle of a changed card, and a 2.5px stroke would fill a drawing
 * this small, so it leaves these out (`diff-style.ts` and the app's `diff.css`).
 */
const PICTOGRAM_ATTR = "data-pictogram";

/** Two decimals are enough for a 26px drawing, and keep float noise out of the SVG. */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * What a medallion holds, drawn around its centre (`cx`, `cy`). `s` is the
 * medallion's scale: multiply every length by it, and keep the drawing inside
 * a circle of radius {@link MEDALLION_R} so it needs no clipPath.
 */
type PictogramFn = (cx: number, cy: number, s: number, color: string) => string[];

/**
 * #2366 proposal G: a rounded card with a fixed-size medallion straddling the
 * top edge. A silhouette scaled to the node's W×H loses its proportions on any
 * node wide enough for a real label (the user became a "tent with a dot", the
 * cloud a flat blob), so the pictogram keeps its aspect at every width instead.
 * `user`, `cylinder`, `queue` and `cloud` are all drawn this way (#4376).
 *
 * The medallion stays inside the bounding box (its top touches y). The content
 * inset and the port frame below mirror this geometry and are shared the same
 * way: change the three together (TPL-2385).
 */
function medallionCard(pictogram: PictogramFn): ShapeRenderFn {
  return (ctx) => {
    const { x, y, width: w, height: h, fill, stroke, strokeWidth: sw, strokeDasharray: dash } = ctx;
    const cx = x + w / 2;
    const medR = medallionRadius(h);
    const medCy = y + medR; // the card's top border runs through the medallion's equator

    const card = el("rect", {
      x,
      y: medCy,
      width: w,
      height: h - medR,
      rx: MEDALLION_CARD_RADIUS,
      ry: MEDALLION_CARD_RADIUS,
      fill,
      stroke,
      "stroke-width": sw,
      "stroke-dasharray": dash || undefined,
    });

    const medallion = el("circle", {
      cx,
      cy: medCy,
      r: medR,
      fill,
      stroke,
      "stroke-width": sw,
      "stroke-dasharray": dash || undefined,
    });

    // Pictograms are drawn in the node's text color, which is already chosen
    // to read on the card's fill.
    return [card, medallion, ...pictogram(cx, medCy, medR / MEDALLION_R, ctx.color)].join("\n");
  };
}

/** Head + shoulders. */
const person: PictogramFn = (cx, cy, s, color) => [
  el("circle", { cx, cy: cy - 3.5 * s, r: 3.4 * s, fill: color, [PICTOGRAM_ATTR]: "" }),
  el("path", {
    d: `M${cx - 6 * s} ${cy + 8.5 * s} a${6 * s} ${6.5 * s} 0 0 1 ${12 * s} 0 Z`,
    fill: color,
    [PICTOGRAM_ATTR]: "",
  }),
];

/** An upright drum: the lid, a gap, and the body under it. */
const drum: PictogramFn = (cx, cy, s, color) => {
  const at = (dx: number, dy: number): string => `${round2(cx + dx * s)} ${round2(cy + dy * s)}`;
  const r = `${round2(6 * s)} ${round2(2.4 * s)}`;
  return [
    el("ellipse", {
      cx: round2(cx),
      cy: round2(cy - 5.4 * s),
      rx: round2(6 * s),
      ry: round2(2.4 * s),
      fill: color,
      [PICTOGRAM_ATTR]: "",
    }),
    el("path", {
      d: `M${at(-6, -3.6)} A${r} 0 0 0 ${at(6, -3.6)} L${at(6, 5.4)} A${r} 0 0 1 ${at(-6, 5.4)} Z`,
      fill: color,
      [PICTOGRAM_ATTR]: "",
    }),
  ];
};

/** The drum on its side: the open end on the right, the pipe to its left. */
const pipe: PictogramFn = (cx, cy, s, color) => {
  const at = (dx: number, dy: number): string => `${round2(cx + dx * s)} ${round2(cy + dy * s)}`;
  const r = `${round2(2.4 * s)} ${round2(5 * s)}`;
  return [
    el("ellipse", {
      cx: round2(cx + 6.4 * s),
      cy: round2(cy),
      rx: round2(2.4 * s),
      ry: round2(5 * s),
      fill: color,
      [PICTOGRAM_ATTR]: "",
    }),
    el("path", {
      d: `M${at(4.6, -5)} A${r} 0 0 0 ${at(4.6, 5)} L${at(-6.4, 5)} A${r} 0 0 1 ${at(-6.4, -5)} Z`,
      fill: color,
      [PICTOGRAM_ATTR]: "",
    }),
  ];
};

/** The outline of `icons/cloud.svg`, at 0.8 of its size. */
const cloudlet: PictogramFn = (cx, cy, s, color) => {
  const at = (dx: number, dy: number): string => `${round2(cx + dx * s)} ${round2(cy + dy * s)}`;
  const arc = (r: number, dx: number, dy: number): string =>
    `A${round2(r * s)} ${round2(r * s)} 0 0 1 ${at(dx, dy)}`;
  return [
    el("path", {
      d: `M${at(4.8, 5.6)} L${at(-4, 5.6)} ${arc(4, -4.4, -2.4)} ${arc(5.2, 5.6, -1.6)} ${arc(3.2, 4.8, 5.6)} Z`,
      fill: color,
      [PICTOGRAM_ATTR]: "",
    }),
  ];
};

const user = medallionCard(person);
const cylinder = medallionCard(drum);
const queue = medallionCard(pipe);
const cloud = medallionCard(cloudlet);

// Insets are CONTENT-SAFE boundaries: text may sit flush against them, so a
// shape bakes any breathing room it wants into the value. A medallion card adds
// a full padding below the medallion so its interior top gap matches the
// bottom one; measurement and rendering both clamp per side to
// max(NODE_PADDING, inset).
const medallionInset: ShapeContentInsetFn = (_w, h) => ({
  top: medallionRadius(h) + NODE_PADDING_Y,
  right: 0,
  bottom: 0,
  left: 0,
});

const hexagon: ShapeRenderFn = (ctx) => {
  const { x, y, width: w, height: h, fill, stroke, strokeWidth: sw, strokeDasharray: dash } = ctx;
  const inset = w * 0.2;
  const points = [
    `${x + inset},${y}`,
    `${x + w - inset},${y}`,
    `${x + w},${y + h / 2}`,
    `${x + w - inset},${y + h}`,
    `${x + inset},${y + h}`,
    `${x},${y + h / 2}`,
  ].join(" ");

  return el("polygon", {
    points,
    fill,
    stroke,
    "stroke-width": sw,
    "stroke-dasharray": dash || undefined,
  });
};

// ---------------------------------------------------------------------------
// Content insets (#2366 proposal F) — each mirrors its render function's
// geometry so text never touches the drawn outline. Zero-inset shapes (box)
// simply do not register one.
// ---------------------------------------------------------------------------

const hexagonInset: ShapeContentInsetFn = (w) => ({
  top: 0,
  right: w * 0.2,
  bottom: 0,
  left: w * 0.2,
});

// ---------------------------------------------------------------------------
// Port frames (#2422) — where an edge may attach, and how far in the outline
// sits there. Each mirrors its render function above, the way the content
// insets do. `box` declares none: its outline *is* the bounding box.
// ---------------------------------------------------------------------------

/**
 * Room for half an arrowhead (8 × the default 1.5px stroke, halved) between
 * the medallion and a port beside it, so the medallion does not cover the head.
 */
const MEDALLION_PORT_GAP = 6;

const medallionPortFrame: ShapePortFrameFn = (w, h) => {
  const medR = medallionRadius(h);
  const at = (px: number): number => (w > 0 ? px / w : 0);
  // The outline along the top is the card's border, a medallion radius below
  // the box, and over the middle of it the medallion itself, whose crown
  // touches the box. An edge that comes straight down on the centre ends on the
  // crown and stays straight. Between the crown and the card's border the
  // circle falls away too steeply to carry an arrowhead, so no port sits there.
  const crown = medR / 2;
  const beside = medR + MEDALLION_PORT_GAP;
  const topDepth = (along: number): number => {
    const dx = (along - 0.5) * w;
    return Math.abs(dx) <= crown + 1e-6 ? medR - Math.sqrt(medR * medR - dx * dx) : medR;
  };
  // The straight part of each side: inside the rounded corners on both axes,
  // and below the top border vertically. The card is rounded on all four
  // corners, so every side gives the same allowance: a port declared flush to
  // a corner sits in the notch the arc leaves, outside the fill.
  const cornerY = h > 0 ? MEDALLION_CARD_RADIUS / h : 0;
  const cornerX = at(MEDALLION_CARD_RADIUS);
  const sideSpan = { from: (h > 0 ? medR / h : 0) + cornerY, to: 1 - cornerY };
  // A card too narrow for a port beside the medallion offers only the crown.
  const hasShoulders = cornerX < 0.5 - at(beside);
  const crownSpan = { from: 0.5 - at(crown), to: 0.5 + at(crown) };
  return {
    top: {
      spans: hasShoulders
        ? [
            { from: cornerX, to: 0.5 - at(beside) },
            crownSpan,
            { from: 0.5 + at(beside), to: 1 - cornerX },
          ]
        : [crownSpan],
      depth: topDepth,
      bulge: { at: 0.5, r: medR },
    },
    right: { spans: [sideSpan], depth: 0 },
    bottom: { spans: [{ from: cornerX, to: 1 - cornerX }], depth: 0 },
    left: { spans: [sideSpan], depth: 0 },
  };
};

const hexagonPortFrame: ShapePortFrameFn = () => ({
  // Flat spans only: the slanted corners are cut away.
  top: { spans: [{ from: 0.2, to: 0.8 }], depth: 0 },
  bottom: { spans: [{ from: 0.2, to: 0.8 }], depth: 0 },
  // Left and right are single vertices, so every edge on that side meets there.
  right: { spans: [{ from: 0.5, to: 0.5 }], depth: 0 },
  left: { spans: [{ from: 0.5, to: 0.5 }], depth: 0 },
});

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerBuiltinShapes(): void {
  registerShape("box", box);
  registerShape("user", user, medallionInset, medallionPortFrame);
  registerShape("cylinder", cylinder, medallionInset, medallionPortFrame);
  registerShape("queue", queue, medallionInset, medallionPortFrame);
  registerShape("hexagon", hexagon, hexagonInset, hexagonPortFrame);
  registerShape("cloud", cloud, medallionInset, medallionPortFrame);
}

// Auto-register on import
registerBuiltinShapes();

/**
 * The registry as core ships it: cleared, then filled with everything core
 * registers on import.
 *
 * Tests that need a known registry call this rather than `clearRegistry()`
 * plus a subset. Core fills the registry from two places — the geometric
 * shapes here and the built-in icons in `shapes/builtin-icons.ts` — and a
 * reset that restored only one of them would leave the test looking at a
 * registry no host ever has, which is the very dependency TPL-2802 forbids
 * (#2802). Use bare `clearRegistry()` only when the point of the test is an
 * *empty* registry.
 */
export function resetRegistryToBuiltins(): void {
  clearRegistry();
  registerBuiltinShapes();
  registerBuiltinIcons();
}

// ---------------------------------------------------------------------------
// Public render entry point (used by svg-renderer)
// ---------------------------------------------------------------------------

export function renderShape(
  x: number,
  y: number,
  width: number,
  height: number,
  style: ResolvedNodeStyle,
): string {
  const shapeName = typeof style.shape === "string" ? style.shape : style.shape.url;
  const render = getShape(shapeName) ?? getShape("box")!;

  const ctx: ShapeContext = {
    x,
    y,
    width,
    height,
    fill: style.backgroundColor,
    stroke: style.borderColor,
    strokeWidth: style.borderWidth,
    strokeDasharray:
      style.borderStyle === "dashed" ? "8 4" : style.borderStyle === "dotted" ? "2 2" : "",
    borderRadius: style.borderRadius,
    color: style.color,
  };

  return render(ctx);
}
