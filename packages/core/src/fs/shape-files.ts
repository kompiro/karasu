import { classifyUrlArgument } from "../style/url-argument.js";
import type { StyleSheet } from "../types/style.js";
import { resolvePath } from "./path-utils.js";

/**
 * The SVG files that the `shape`s of a sheet name, there or not (#4501). Each path is
 * relative to the sheet that writes it, and comes back resolved against `sheetPath`: with
 * a relative `sheetPath`, one that leads above its root starts with `..`.
 */
export function shapeFilesOf(sheet: StyleSheet, sheetPath: string): string[] {
  const found = new Set<string>();
  for (const { valueNodes } of sheet.rules) {
    const shape = valueNodes?.shape;
    if (shape?.kind !== "function" || shape.name !== "url") continue;
    const argument = classifyUrlArgument(shape.argRaw);
    if (argument.kind === "file") found.add(resolvePath(sheetPath, argument.path));
  }
  return [...found];
}
