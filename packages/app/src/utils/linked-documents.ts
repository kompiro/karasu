import { isSafeLinkUrl, type LinkEntry } from "@karasu-tools/core";
import { displayPath } from "./diagnostic-location.js";

export interface ReadableDocument {
  path: string;
  /** The link's label, or the file's path: two folders can write one `link` text for two files. */
  title: string;
}

/** Whether a `LinkList` has a row for the link: a disallowed scheme has none (#1525). */
export function isShownLink({ url, document }: Pick<LinkEntry, "url" | "document">): boolean {
  return document !== undefined || isSafeLinkUrl(url);
}

/** The documents among `links` that the host said it can open, in the order written. */
export function readableDocumentsOf(
  links: readonly Pick<LinkEntry, "label" | "document">[] = [],
  displayRoot: string | null = null,
): ReadableDocument[] {
  return links.flatMap(({ document, label }) =>
    document?.status === "found"
      ? [{ path: document.path, title: label || displayPath(document.path, displayRoot) }]
      : [],
  );
}

/** What a document that does not open is shown as: its name and its path as written. */
export function closedDocumentText({ url, label }: Pick<LinkEntry, "url" | "label">): string {
  return `📖 ${label ? `${label} (${url})` : url}`;
}
