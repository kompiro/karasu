import type { LayoutEdge } from "./layout-types.js";

/**
 * The property block's payload, read back by the app to open EdgeDetailPanel on a
 * left click (#2543). Emitted only when authored, so a file that writes no block
 * produces byte-identical SVG.
 *
 * `withDocuments` says that the panel can open the documents of the edge (#4479).
 * A static SVG leaves them out: it opens none, and their path would tell where the
 * project was on disk.
 */
export function edgeDetailAttributes(
  edge: LayoutEdge,
  withDocuments: boolean,
): Record<"data-edge-description" | "data-edge-links", string | undefined> {
  const links = edge.links?.map(({ url, label, document }) => ({
    url,
    label,
    ...(withDocuments ? { document } : {}),
  }));
  return {
    "data-edge-description": edge.description,
    "data-edge-links": links && links.length > 0 ? JSON.stringify(links) : undefined,
  };
}
