import { pictureOfSvg, type PictureProblem, type PictureResult } from "../shapes/svg-picture.js";
import { classifyUrlArgument } from "../style/url-argument.js";
import { StyleParser } from "../parser/style-parser.js";
import type { StyleRule, StyleSheet, ValueNode } from "../types/style.js";
import { resolvePath } from "./path-utils.js";
import type { FileSystemProvider } from "./types.js";

type UrlNode = Extract<ValueNode, { kind: "function" }>;

/** The `shape: url()` of `rule` that names an SVG file, and the path as it is written. */
function shapeFileOf({ valueNodes }: StyleRule): { node: UrlNode; path: string } | undefined {
  const node = valueNodes?.shape;
  if (node?.kind !== "function" || node.name !== "url") return undefined;
  const argument = classifyUrlArgument(node.argRaw);
  return argument.kind === "file" ? { node, path: argument.path } : undefined;
}

/**
 * The SVG files that the `shape`s of a sheet name, there or not (#4501). Each path is
 * relative to the sheet that writes it, and comes back resolved against `sheetPath`: with
 * a relative `sheetPath`, one that leads above its root starts with `..`.
 */
export function shapeFilesOf(sheet: StyleSheet, sheetPath: string): string[] {
  const written = sheet.rules.flatMap((rule) => shapeFileOf(rule)?.path ?? []);
  return [...new Set(written.map((path) => resolvePath(sheetPath, path)))];
}

/** Reads each SVG file of `sheet` once. By path as written; one that is not found is absent. */
async function readPictures(
  sheet: StyleSheet,
  sheetPath: string,
  fs: Pick<FileSystemProvider, "readFile">,
): Promise<Map<string, PictureResult>> {
  const paths = new Set(sheet.rules.flatMap((rule) => shapeFileOf(rule)?.path ?? []));
  const files = new Map<string, Promise<PictureResult | undefined>>();
  const pictures = new Map<string, PictureResult>();
  for (const path of paths) {
    const file = resolvePath(sheetPath, path);
    const reading =
      files.get(file) ??
      // One that is not found is reported at the declaration.
      fs.readFile(file).then(pictureOfSvg, () => undefined);
    files.set(file, reading);
  }
  for (const path of paths) {
    const picture = await files.get(resolvePath(sheetPath, path));
    if (picture) pictures.set(path, picture);
  }
  return pictures;
}

/** The sheet of the file at `path`, and what its text has wrong. */
export function parseStyleFile(source: string, path: string): ReturnType<typeof StyleParser.parse> {
  // Passed twice on purpose: the first is the sheet id the cascade orders
  // by, the second the document its diagnostics' `loc` index into (#2715).
  return StyleParser.parse(source, path, path);
}

/**
 * `sheet`, from {@link parseStyleFile}, with the SVG files its `shape`s name in place of their paths, as data URIs. From
 * here on it needs no file, wherever its rules go. A file that cannot be drawn keeps its
 * path, and the reason is on the sheet.
 */
export async function withShapePictures(
  sheet: StyleSheet,
  fs: Pick<FileSystemProvider, "readFile">,
): Promise<StyleSheet> {
  const pictures = await readPictures(sheet, sheet.sheetId ?? "", fs);
  if (pictures.size === 0) return sheet;
  const unusableShapeFiles = new Map<string, PictureProblem>();
  const rules = sheet.rules.map((rule) => {
    const named = shapeFileOf(rule);
    const picture = named && pictures.get(named.path);
    if (!picture) return rule;
    if ("problem" in picture) {
      unusableShapeFiles.set(named.path, picture.problem);
      return rule;
    }
    return {
      ...rule,
      properties: { ...rule.properties, shape: `url("${picture.dataUri}")` },
      valueNodes: { ...rule.valueNodes, shape: { ...named.node, argRaw: picture.dataUri } },
    };
  });
  return { ...sheet, rules, unusableShapeFiles };
}

/**
 * {@link withShapePictures} for the text of a sheet, for a surface that hands core one text
 * without files. Everything but the paths stays as it is written.
 */
export async function inlineShapeFiles(
  source: string,
  sheetPath: string,
  fs: Pick<FileSystemProvider, "readFile">,
): Promise<string> {
  const sheet = StyleParser.parse(source).value;
  const pictures = await readPictures(sheet, sheetPath, fs);
  // By offset: the selectors of one rule share its declaration.
  const edits = new Map<number, { end: number; text: string }>();
  for (const rule of sheet.rules) {
    const named = shapeFileOf(rule);
    const picture = named && pictures.get(named.path);
    if (!picture || "problem" in picture) continue;
    const { start, end } = named.node.loc;
    edits.set(start.offset, { end: end.offset, text: `url("${picture.dataUri}")` });
  }
  let result = "";
  let at = 0;
  for (const [start, { end, text }] of [...edits].sort(([a], [b]) => a - b)) {
    result += source.slice(at, start) + text;
    at = end;
  }
  return result + source.slice(at);
}
