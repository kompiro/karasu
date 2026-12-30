import type { LinkEntry } from "@karasu-tools/core";

export interface ReadableDocument {
  path: string;
  /** The link's label, or the file's name. */
  title: string;
}

/** The documents among `links` that the host said it can open, in the order written. */
export function readableDocumentsOf(links: readonly LinkEntry[] = []): ReadableDocument[] {
  return links.flatMap(({ document, label }) =>
    document?.status === "found"
      ? [{ path: document.path, title: label || document.path.replace(/^.*\//, "") }]
      : [],
  );
}
