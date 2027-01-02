/**
 * How large the focus canvas is drawn (#3181). The layout never depends on the
 * pane (`build.ts`); only the scale the drawing is shown at does, and all of
 * its arithmetic is here.
 */

import type { Size } from "../../utils/pane-transform.js";

/** The room there is for a drawing: the panel at its largest, less its border and its bar. */
export interface Room extends Size {
  /** What a scrollbar takes from the side it is on. 0 for one that lies over the content. */
  scrollbar: number;
}

/** The scales the reader's zoom moves between. */
export interface ScaleRange {
  min: number;
  max: number;
}

/** The smallest scale the canvas opens at: a 12 px label is drawn at 9 px, the size of a card's badges. */
const MIN_OPENING_SCALE = 0.75;
const MAX_SCALE = 2;
/** One press of a zoom button. */
const STEP = 1.25;
/** Of a wheel event: how fast it zooms, and the most one notch counts for. A pinch sends many small ones. */
const WHEEL_RATE = 0.01;
const WHEEL_NOTCH = 25;

/** Rounded down, so a drawing fitted to the room is never a fraction of a pixel wider than it. */
const roundDown = (scale: number) => Math.floor(scale * 1e4) / 1e4;

/** Whether the drawing at `scale` is taller than the room, so that the panel scrolls down. */
function isTall(drawing: Size, room: Room, scale: number): boolean {
  if (!(room.height > 0)) return false;
  const wide = drawing.width * scale > room.width;
  return drawing.height * scale + (wide ? room.scrollbar : 0) > room.height;
}

/**
 * The scale the canvas opens at: the drawing's own size, or as much smaller as
 * its width asks for, down to {@link MIN_OPENING_SCALE}. The height does not
 * count: a node with many neighbours is tall, and its text has to stay readable.
 */
export function openingScale(drawing: Size, room: Room | null): number {
  if (!room || !(room.width > 0) || !(drawing.width > 0)) return 1;
  const fit = (width: number) =>
    roundDown(Math.min(1, Math.max(MIN_OPENING_SCALE, width / drawing.width)));
  const scale = fit(room.width);
  return isTall(drawing, room, scale) ? fit(room.width - room.scrollbar) : scale;
}

/** From the whole drawing in view, both ways, to twice its own size. */
export function scaleRange(drawing: Size, room: Room | null): ScaleRange {
  if (!room || !(room.width > 0) || !(room.height > 0)) return { min: 1, max: MAX_SCALE };
  const whole = Math.min(1, room.width / drawing.width, room.height / drawing.height);
  return { min: roundDown(whole), max: MAX_SCALE };
}

/**
 * `scale` changed to `next`, inside `range`. A scale that is already past an
 * end, which a resized pane or an edit can leave behind, does not jump back to
 * it on a step the other way: it stays.
 */
function within(scale: number, next: number, { min, max }: ScaleRange): number {
  return next < scale ? Math.min(scale, Math.max(min, next)) : Math.max(scale, Math.min(max, next));
}

/** One press of a zoom button. It stops at the drawing's own size on its way past it. */
export function stepScale(scale: number, direction: "in" | "out", range: ScaleRange): number {
  const next = direction === "in" ? scale * STEP : scale / STEP;
  const crossesOne = (scale < 1 && next > 1) || (scale > 1 && next < 1);
  return within(scale, crossesOne ? 1 : next, range);
}

/** One wheel event, by its `deltaY` in pixels. */
export function wheelScale(scale: number, deltaY: number, range: ScaleRange): number {
  const delta = Math.max(-WHEEL_NOTCH, Math.min(WHEEL_NOTCH, deltaY));
  return within(scale, scale * Math.exp(-delta * WHEEL_RATE), range);
}
