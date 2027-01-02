import type { ControlAttributes } from "./card-control.js";
import type { LayoutEdge } from "./layout-types.js";
import { el } from "./svg-builder.js";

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

/**
 * What an edge stands for, on the group of its label: the domain edges of an aggregated
 * edge (ADR-463), or the relations of a line that ends on a folded card (#4539). A press
 * on that label opens them. `undefined` on an edge that stands for itself.
 */
export function edgeListAttributes(
  edge: Pick<LayoutEdge, "domainEdges" | "foldedRelations">,
): Record<string, string> | undefined {
  if (edge.domainEdges && edge.domainEdges.length > 0) {
    return { "data-domain-edges": JSON.stringify(edge.domainEdges) };
  }
  if (edge.foldedRelations && edge.foldedRelations.length > 0) {
    return { "data-folded-relations": JSON.stringify(edge.foldedRelations) };
  }
  return undefined;
}

/**
 * `label`, drawn with its middle at `at`, as the group that a press opens the list from.
 * As it is on an edge that stands for itself. `button` makes the group a button.
 */
export function listingLabel(
  edge: LayoutEdge,
  button: ControlAttributes,
  label: string,
  at: { x: number; y: number },
): string {
  const listed = edgeListAttributes(edge);
  if (!listed) return label;
  // A transparent hit rect widens the target beyond the text bounding box.
  const hitRect = el("rect", {
    class: "krs-edge__label-hit", // left unstroked in compare mode (#4173)
    x: at.x - 60,
    y: at.y - 20,
    width: 120,
    height: 18,
    fill: "transparent",
    "pointer-events": "all",
  });
  return el("g", { ...listed, ...button, style: "cursor:pointer" }, hitRect + "\n" + label);
}
