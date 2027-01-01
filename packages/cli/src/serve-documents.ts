import { documentLinksOf, Parser, shapeFilesOf, StyleParser } from "@karasu-tools/core";

/**
 * Where the app mirrors the served directory: a path is resolved here as it is there.
 * The `?` keeps a link from writing the name (`SERVE_ROOT` in the app's `ServeModeApp`).
 */
const MIRROR_ROOT = "/serve?/";

/**
 * The documents that the models of a served directory link to, relative to it and as the
 * links spell them, whether or not they are there (#4480). The rest of its `.md` files
 * have nothing to do with a model, and neither their text nor their names leave the server.
 */
function linkedDocuments(files: readonly { path: string; content: string }[]): Set<string> {
  const linked = new Set<string>();
  for (const { path, content } of files) {
    if (!path.endsWith(".krs")) continue;
    for (const { document } of linksOf(path, content)) {
      if (document.path.startsWith(MIRROR_ROOT)) {
        linked.add(document.path.slice(MIRROR_ROOT.length));
      }
    }
  }
  return linked;
}

/**
 * The SVG files that the sheets of a served directory name as a `shape`, relative to it,
 * whether or not they are there (#4501). As with the documents, no other `.svg` leaves.
 */
function shapeFiles(files: readonly { path: string; content: string }[]): Set<string> {
  const named = new Set<string>();
  for (const { path, content } of files) {
    if (!path.endsWith(".krs.style")) continue;
    // `path` has no root in front, so what leads out of the directory starts with `..`.
    for (const file of shapeFilesOf(StyleParser.parse(content, path).value, path)) named.add(file);
  }
  return named;
}

/** Whether a name is of a file that is served only when a model or a sheet names it. */
export function isReferencedKind(name: string): boolean {
  return name.endsWith(".md") || /\.svg$/i.test(name);
}

/** Every file that the models and the sheets among `files` name, there or not. */
export function referencedFiles(files: readonly { path: string; content: string }[]): Set<string> {
  return new Set([...linkedDocuments(files), ...shapeFiles(files)]);
}

/** One model the parser gives up on (blocks nested thousands deep) costs only its own links. */
function linksOf(path: string, content: string): ReturnType<typeof documentLinksOf> {
  try {
    return documentLinksOf(Parser.parse(content, MIRROR_ROOT + path).value);
  } catch {
    return [];
  }
}

/**
 * The files of `paths` that `named` holds: the path as it is written, and the path on disk.
 * The two can differ in Unicode normalization alone, which macOS takes for one name.
 */
export function filesNamed(
  named: ReadonlySet<string>,
  paths: readonly string[],
): Map<string, string> {
  const onDisk = new Set(paths);
  const byName = new Map(paths.map((path) => [path.normalize(), path]));
  const found = new Map<string, string>();
  for (const name of [...named].sort()) {
    const path = onDisk.has(name) ? name : byName.get(name.normalize());
    if (path !== undefined) found.set(name, path);
  }
  return found;
}
