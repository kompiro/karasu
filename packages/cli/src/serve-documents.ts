import { documentLinksOf, Parser } from "@karasu-tools/core";

/**
 * Where the app mirrors the served directory: a path is resolved here as it is there.
 * The `?` keeps a link from writing the name (`SERVE_ROOT` in the app's `ServeModeApp`).
 */
const MIRROR_ROOT = "/serve?/";

/** What one model links to, relative to the served directory, and whether it parsed. */
function readLinks(path: string, content: string): { links: string[]; valid: boolean } {
  try {
    const { value, diagnostics } = Parser.parse(content, MIRROR_ROOT + path);
    const links = documentLinksOf(value)
      .filter(({ document }) => document.path.startsWith(MIRROR_ROOT))
      .map(({ document }) => document.path.slice(MIRROR_ROOT.length));
    return { links, valid: !diagnostics.some((d) => d.severity === "error") };
  } catch {
    // The parser gives up on blocks nested thousands deep. That costs only this model's links.
    return { links: [], valid: false };
  }
}

/**
 * The documents that the models of a served directory link to, whether or not they are
 * there (#4480). The rest of its `.md` files have nothing to do with a model, and neither
 * their text nor their names leave the server.
 */
export class DocumentLinks {
  /** By model, what it linked to when it last parsed without an error. */
  private lastValid = new Map<string, readonly string[]>();

  /**
   * The paths, relative to the directory and as the links spell them. A model that is
   * half edited keeps the documents of its last valid text, as the preview keeps its
   * last valid diagram.
   */
  of(files: readonly { path: string; content: string }[]): Set<string> {
    const linked = new Set<string>();
    for (const { path, content } of files) {
      if (!path.endsWith(".krs")) continue;
      const { links, valid } = readLinks(path, content);
      if (valid) this.lastValid.set(path, links);
      for (const link of links) linked.add(link);
      for (const link of this.lastValid.get(path) ?? []) linked.add(link);
    }
    return linked;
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
