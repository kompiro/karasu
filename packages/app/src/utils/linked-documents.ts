import type { LinkEntry } from "@karasu-tools/core";

export interface ReadableDocument {
  path: string;
  /** The link's label, or the file's path in the project. */
  title: string;
}

/** The path a reader knows the file by: two folders can write one `link` text for two files. */
const pathInProject = (path: string) => path.replace(/^\/projects\/[^/]+\//, "");

/** The documents among `links` that the host said it can open, in the order written. */
export function readableDocumentsOf(
  links: readonly Pick<LinkEntry, "label" | "document">[] = [],
): ReadableDocument[] {
  return links.flatMap(({ document, label }) =>
    document?.status === "found"
      ? [{ path: document.path, title: label || pathInProject(document.path) }]
      : [],
  );
}

/** What a document that does not open is shown as: its name and its path as written. */
export function closedDocumentText({ url, label }: Pick<LinkEntry, "url" | "label">): string {
  return `📖 ${label ? `${label} (${url})` : url}`;
}
