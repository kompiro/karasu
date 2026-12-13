/**
 * The arithmetic of the preview pane's zoom and pan (#3883).
 *
 * The zoom layer is as large as the pane and CSS fits the diagram inside it, so
 * `scale(1)` is the fitted state and `scale` counts from there. What the reader
 * sees is `scale × shrink`, where `shrink` is how far the pane shrinks the
 * diagram to fit it. `x` and `y` move the layer's centre, in screen pixels.
 */
export interface PaneTransform {
  scale: number;
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** The fitted state: what a diagram opens in and "fit to screen" returns to. */
export const FITTED: PaneTransform = { scale: 1, x: 0, y: 0 };

const MIN_SCALE = 0.1;
/** The furthest a wheel zooms in, counted from the diagram's natural size. */
const MAX_NATURAL_SCALE = 5;
/** How far the pointer may move between press and release for it to be a click. */
const CLICK_THRESHOLD = 3;

/** How far `pane` shrinks a drawing of `diagram`'s size: 1 when it already fits. */
export function shrinkToFit(diagram: Size, pane: Size): number {
  if (!diagram.width || !diagram.height || !pane.width || !pane.height) return 1;
  return Math.min(1, pane.width / diagram.width, pane.height / diagram.height);
}

/**
 * One wheel step by `factor`, keeping the point `cursor` (measured from the
 * pane's centre) still. A diagram already past the limit, which a pane resized
 * under a zoom can leave behind, stays where it is instead of shrinking on a
 * step that zooms in.
 */
export function zoomAt(
  prev: PaneTransform,
  factor: number,
  cursor: Point,
  shrink: number,
): PaneTransform {
  const max = Math.max(MAX_NATURAL_SCALE / shrink, prev.scale);
  const scale = Math.max(MIN_SCALE, Math.min(max, prev.scale * factor));
  const k = scale / prev.scale;
  return {
    scale,
    x: cursor.x - (cursor.x - prev.x) * k,
    y: cursor.y - (cursor.y - prev.y) * k,
  };
}

/**
 * The transform for the same diagram redrawn from size `before` to `after` (a
 * collapse, a group-by, an edit). The fitted state stays fitted; a zoomed
 * diagram keeps its size against its natural size, since `scale` alone would
 * make it jump when the pane shrinks the new drawing by another amount. A
 * drawing the pan leaves wholly outside the pane goes back to fitted: the
 * reader would be looking at nothing.
 */
export function keepDrawnSize(
  prev: PaneTransform,
  before: Size,
  after: Size,
  pane: Size,
): PaneTransform {
  if (prev.scale === 1 && prev.x === 0 && prev.y === 0) return prev;
  const shrink = shrinkToFit(after, pane);
  const scale = Math.max(MIN_SCALE, (prev.scale * shrinkToFit(before, pane)) / shrink);
  const half = (shrink * scale) / 2;
  const outside =
    Math.abs(prev.x) >= pane.width / 2 + after.width * half ||
    Math.abs(prev.y) >= pane.height / 2 + after.height * half;
  return outside ? FITTED : { ...prev, scale };
}

/** Whether the pointer moved too far between press and release to be a click. */
export function movedPastClick(press: Point, release: Point): boolean {
  return (
    Math.abs(release.x - press.x) > CLICK_THRESHOLD ||
    Math.abs(release.y - press.y) > CLICK_THRESHOLD
  );
}
