import { documentLinksOf, Parser } from "@karasu-tools/core";

/** Where the app mirrors the served directory: a path is resolved here as it is there. */
const MIRROR_ROOT = "/serve/";

/**
 * The documents that the models of a served directory link to, relative to it, whether
 * or not they are there (#4480). The rest of its `.md` files have nothing to do with a
 * model, and neither their text nor their names leave the server.
 */
export function linkedDocuments(files: readonly { path: string; content: string }[]): Set<string> {
  const linked = new Set<string>();
  for (const { path, content } of files) {
    if (!path.endsWith(".krs")) continue;
    for (const { document } of documentLinksOf(Parser.parse(content, MIRROR_ROOT + path).value)) {
      if (document.path.startsWith(MIRROR_ROOT)) {
        linked.add(document.path.slice(MIRROR_ROOT.length));
      }
    }
  }
  return linked;
}
