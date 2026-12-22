import type { Point } from "./edge-geometry.js";

/** A label the renderer's pass could not seat, at its default anchor, with its box size (#3036). */
export interface WithheldLabel {
  anchor: Point;
  width: number;
  height: number;
}
