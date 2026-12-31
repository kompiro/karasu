import { documentLinksOf, Parser } from "@karasu-tools/core";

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
export function linkedDocuments(files: readonly { path: string; content: string }[]): Set<string> {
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

/** One model the parser gives up on (blocks nested thousands deep) costs only its own links. */
function linksOf(path: string, content: string): ReturnType<typeof documentLinksOf> {
  try {
    return documentLinksOf(Parser.parse(content, MIRROR_ROOT + path).value);
  } catch {
    return [];
  }
}

/**
 * The files of `paths` that `linked` names: the path a link spells, and the path on disk.
 * The two can differ in Unicode normalization alone, which macOS takes for one name.
 */
export function linkedFiles(
  linked: ReadonlySet<string>,
  paths: readonly string[],
): Map<string, string> {
  const onDisk = new Set(paths);
  const byName = new Map(paths.map((path) => [path.normalize(), path]));
  const found = new Map<string, string>();
  for (const link of [...linked].sort()) {
    const path = onDisk.has(link) ? link : byName.get(link.normalize());
    if (path !== undefined) found.set(link, path);
  }
  return found;
}
