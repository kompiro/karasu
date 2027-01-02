import type { ShapeFileProblem } from "./shape-file-problem.js";

/** The params of the codes `validateStyleValues` reports, a part of `DiagnosticParamsByCode`. */
export interface StyleValueDiagnosticParams {
  "style-invalid-enum-value": { property: string; value: string; allowed: string[] };
  "style-invalid-hex-color": { property: string; value: string };
  "style-missing-length-unit": { property: string; value: string; allowedUnits: string[] };
  "style-invalid-length-unit": {
    property: string;
    value: string;
    unit: string;
    allowedUnits: string[];
  };
  "style-out-of-range": { property: string; value: number; min?: number; max?: number };
  "style-unknown-property": { property: string };
  /**
   * `shape: url("<name>")` names no registered icon (#2802). A warning, not
   * an error: the renderer still draws the node, on a `box`. `name` is the
   * `url()` argument as written, so a typo is visible in the message.
   */
  "style-unknown-icon": { property: string; name: string };
  /**
   * `shape: url("<path>.svg")` names a file that is not there, or that this surface has no
   * files to look in (#4501). `path` is as written. The node is drawn as a box.
   */
  "style-shape-file-not-found": { property: string; path: string };
  /** The picture a `shape: url()` names cannot be drawn, for `reason`. Drawn as a box. */
  "style-shape-file-unusable": { property: string; source: string; reason: ShapeFileProblem };
}
