// How large a card of the main canvas is, read from its markup.

import type { Box } from "./focus-types.js";

const num = (el: Element, name: string): number => Number(el.getAttribute(name) ?? 0);

/** The numbers in a `points` or path `d` attribute, in order. */
const numbersIn = (value: string | null): number[] =>
  (value ?? "").match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];

/** A growing bounding box. */
class Bounds {
  minX = Infinity;
  minY = Infinity;
  maxX = -Infinity;
  maxY = -Infinity;

  add(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.minX = Math.min(this.minX, x);
    this.minY = Math.min(this.minY, y);
    this.maxX = Math.max(this.maxX, x);
    this.maxY = Math.max(this.maxY, y);
  }

  get box(): Box | null {
    if (this.minX > this.maxX) return null;
    return {
      x: this.minX,
      y: this.minY,
      width: this.maxX - this.minX,
      height: this.maxY - this.minY,
    };
  }
}

/**
 * Adds a path's extent: every point it passes through, every control point
 * (a curve stays inside its control polygon), and for an arc the box of the
 * radii around its chord's midpoint, which holds the bulge of the pictograms
 * core draws (a drum's base, a cloud's lobes). Generous rather than exact: an
 * over-estimate only adds space around a card.
 */
function addPath(bounds: Bounds, d: string, dx: number, dy: number): void {
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  for (const [, command, args] of d.matchAll(
    /([MLHVCSQTAZmlhvcsqtaz])([^MLHVCSQTAZmlhvcsqtaz]*)/g,
  )) {
    const n = numbersIn(args);
    const rel = command === command.toLowerCase();
    const at = (px: number, py: number) => bounds.add(px + dx, py + dy);
    switch (command.toUpperCase()) {
      case "M":
      case "L":
      case "T":
        for (let i = 0; i + 1 < n.length; i += 2) {
          x = rel ? x + n[i] : n[i];
          y = rel ? y + n[i + 1] : n[i + 1];
          if (command.toUpperCase() === "M" && i === 0) [startX, startY] = [x, y];
          at(x, y);
        }
        break;
      case "H":
        for (const v of n) at((x = rel ? x + v : v), y);
        break;
      case "V":
        for (const v of n) at(x, (y = rel ? y + v : v));
        break;
      case "C":
      case "S":
      case "Q": {
        const size = command.toUpperCase() === "C" ? 6 : 4;
        for (let i = 0; i + size - 1 < n.length; i += size) {
          for (let j = 0; j < size; j += 2)
            at(rel ? x + n[i + j] : n[i + j], rel ? y + n[i + j + 1] : n[i + j + 1]);
          x = rel ? x + n[i + size - 2] : n[i + size - 2];
          y = rel ? y + n[i + size - 1] : n[i + size - 1];
        }
        break;
      }
      case "A":
        for (let i = 0; i + 6 < n.length; i += 7) {
          const [rx, ry] = [Math.abs(n[i]), Math.abs(n[i + 1])];
          const ex = rel ? x + n[i + 5] : n[i + 5];
          const ey = rel ? y + n[i + 6] : n[i + 6];
          const mx = (x + ex) / 2;
          const my = (y + ey) / 2;
          at(mx - Math.min(rx, Math.abs(ex - x) / 2 || rx), my - ry);
          at(mx + Math.min(rx, Math.abs(ex - x) / 2 || rx), my + ry);
          at((x = ex), (y = ey));
        }
        break;
      case "Z":
        [x, y] = [startX, startY];
        break;
    }
  }
}

/** `translate(a b)` / `translate(a, b)` / `translate(a)`; any other transform reads as none. */
function translation(el: Element): [number, number] {
  const m = /translate\(\s*(-?[\d.]+)(?:[\s,]+(-?[\d.]+))?\s*\)/.exec(
    el.getAttribute("transform") ?? "",
  );
  return m ? [Number(m[1]), Number(m[2] ?? 0)] : [0, 0];
}

/**
 * The extent of a card, from its own geometry: the frame whatever its shape
 * (a `<rect>`, with a medallion `<circle>` above it on a store, a hexagon's
 * `<polygon>`, an icon whatever the icon draws), and any caption written under it. Read from
 * attributes, not `getBBox()`: a parsed document is never laid out, so its
 * boxes are all zero.
 */
export function cardBox(g: Element): Box | null {
  const bounds = new Bounds();
  const visit = (el: Element, dx: number, dy: number) => {
    const at = (x: number, y: number) => bounds.add(x + dx, y + dy);
    switch (el.localName) {
      case "rect":
      case "image":
      case "use":
      case "svg":
        at(num(el, "x"), num(el, "y"));
        at(num(el, "x") + num(el, "width"), num(el, "y") + num(el, "height"));
        return;
      case "circle":
        at(num(el, "cx") - num(el, "r"), num(el, "cy") - num(el, "r"));
        at(num(el, "cx") + num(el, "r"), num(el, "cy") + num(el, "r"));
        return;
      case "ellipse":
        at(num(el, "cx") - num(el, "rx"), num(el, "cy") - num(el, "ry"));
        at(num(el, "cx") + num(el, "rx"), num(el, "cy") + num(el, "ry"));
        return;
      case "line":
        at(num(el, "x1"), num(el, "y1"));
        at(num(el, "x2"), num(el, "y2"));
        return;
      case "polygon":
      case "polyline": {
        const n = numbersIn(el.getAttribute("points"));
        for (let i = 0; i + 1 < n.length; i += 2) at(n[i], n[i + 1]);
        return;
      }
      case "path":
        addPath(bounds, el.getAttribute("d") ?? "", dx, dy);
        return;
      case "text": {
        // A caption under the frame (a deploy unit's name) belongs to the
        // card. Its baseline is enough to reserve the room below the frame.
        const y = num(el, "y");
        at(num(el, "x"), y + 4);
        return;
      }
      case "g": {
        const [tx, ty] = translation(el);
        for (const child of el.children) visit(child, dx + tx, dy + ty);
        return;
      }
    }
  };
  // The card's own group first: a `translate` on it moves everything it draws.
  visit(g, 0, 0);
  return bounds.box;
}

/** The extent of `part` of a card, in the same coordinates as {@link cardBox} of the card. */
export function boxInCard(part: Element, card: Element): Box | null {
  const box = cardBox(part);
  if (!box) return null;
  let { x, y } = box;
  for (let at = part.parentElement; at && at !== card.parentElement; at = at.parentElement) {
    const [dx, dy] = translation(at);
    x += dx;
    y += dy;
  }
  return { ...box, x, y };
}
