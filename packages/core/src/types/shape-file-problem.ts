import type { PictureProblem } from "../shapes/svg-picture.js";

/** Why the picture a `shape: url()` names is not drawn, other than that it is not there. */
export type ShapeFileProblem = PictureProblem | "remote" | "absolute-path";
