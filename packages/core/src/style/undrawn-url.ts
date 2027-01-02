import type { Diagnostic } from "../types/ast.js";
import type { ShapeFileProblem } from "../types/shape-file-problem.js";
import type { StyleSheet } from "../types/style.js";
import { hasShape } from "../shapes/shape-registry.js";
import { pictureOfDataUri } from "../shapes/svg-picture.js";
import { classifyUrlArgument } from "./url-argument.js";

/** The options of `validateStyleValues`: what it cannot tell from the sheet alone. */
export interface ValidateStyleValuesOptions {
  /**
   * Whether a `url("<name>")` argument names a registered shape. Defaults to
   * the process-wide shape registry (`hasShape`), which core fills with its
   * built-in icons on import; injectable so tests need not touch that
   * registry, and so an embedder that registers its own icons *after*
   * validating can still answer for them.
   */
  isRegisteredShape?: (name: string) => boolean;
  /**
   * Whether the sheet is about to be drawn, so that the SVG files it names have been read
   * (#4501). A surface that only checks the spelling leaves it off, and a path to an
   * `.svg` raises nothing there.
   */
  shapeFilesRead?: boolean;
}

const DATA_SHOWN = 40;

/**
 * Why a well-formed `url()` of `sheet` is drawn as a `box`, or `undefined` when it is not.
 * `argument` is what stands inside the parens, quotes stripped by the parser: exactly what
 * the style resolver looks up (`shapeOfUrl`), so this fires when the renderer falls back.
 */
export function undrawnUrl(
  argument: string,
  property: string,
  sheet: StyleSheet,
  { isRegisteredShape = hasShape, shapeFilesRead = false }: ValidateStyleValuesOptions,
): Diagnostic | undefined {
  const unusable = (reason: ShapeFileProblem, source = argument): Diagnostic => ({
    severity: "warning",
    code: "style-shape-file-unusable",
    params: { property, source, reason },
  });
  const named = classifyUrlArgument(argument);
  switch (named.kind) {
    case "name":
      return isRegisteredShape(argument)
        ? undefined
        : { severity: "warning", code: "style-unknown-icon", params: { property, name: argument } };
    case "remote":
      return isRegisteredShape(argument) ? undefined : unusable("remote");
    case "absolute-file":
      return unusable("absolute-path");
    case "data": {
      const picture = pictureOfDataUri(argument);
      if ("dataUri" in picture) return undefined;
      const source = argument.length > DATA_SHOWN ? `${argument.slice(0, DATA_SHOWN)}…` : argument;
      return unusable(picture.problem, source);
    }
    case "file": {
      if (!shapeFilesRead) return undefined;
      const problem = sheet.unusableShapeFiles?.get(argument);
      if (problem) return unusable(problem);
      return {
        severity: "warning",
        code: "style-shape-file-not-found",
        params: { property, path: argument },
      };
    }
  }
}
