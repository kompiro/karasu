import type { Diagnostic, KrsFile, KrsNode, LinkEntry } from "../types/ast.js";
import type { DocumentStatus, LinkedDocument } from "../types/common.js";
import { topLevelHomes } from "./merge-identity.js";
import type { FileSystemProvider } from "./types.js";

type DocumentLink = LinkEntry & { document: LinkedDocument };

/** Every `link` of `file` that names a document, on a node, an edge or a facet. */
export function documentLinksOf(file: KrsFile): DocumentLink[] {
  const found = new Set<DocumentLink>();
  const collect = (links: readonly LinkEntry[] = []): void => {
    for (const link of links) if (link.document) found.add(link as DocumentLink);
  };
  const walk = (node: KrsNode): void => {
    collect(node.properties.links);
    for (const edge of node.edges) collect(edge.links);
    for (const child of node.children) walk(child);
  };
  for (const roots of topLevelHomes(file).values()) for (const root of roots) walk(root);
  for (const facet of file.facets) collect(facet.properties.links);
  return [...found];
}

/**
 * Asks the host about each document the model links to, and records the answer on the
 * link: the card, the panels and the pane read it from there, so that none of them
 * offers a document the host would refuse. A host that cannot tell leaves the links
 * as they are.
 */
export async function checkLinkedDocuments(
  file: KrsFile,
  entryPath: string,
  fs: FileSystemProvider,
): Promise<Diagnostic[]> {
  if (!fs.documentStatus) return [];
  const links = documentLinksOf(file);
  const answers = new Map<string, Promise<DocumentStatus | undefined>>();
  for (const { document } of links) {
    if (!answers.has(document.path)) {
      answers.set(document.path, fs.documentStatus(document.path, entryPath));
    }
  }
  const diagnostics: Diagnostic[] = [];
  for (const link of links) {
    const status = await answers.get(link.document.path);
    if (status === undefined) continue;
    link.document.status = status;
    if (status === "found") continue;
    diagnostics.push({
      severity: "warning",
      code: "link-file-not-found",
      params: { url: link.url, reason: status },
      loc: link.loc,
    });
  }
  return diagnostics;
}
