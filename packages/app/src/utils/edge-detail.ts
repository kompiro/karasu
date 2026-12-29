import type { SingleEdgeDetail } from "../components/EdgeDetailPanel.js";

/** What the detail panel shows of an edge, from the `data-edge-*` attributes of its element. */
export function readEdgeDetail(edge: Element): SingleEdgeDetail {
  const rawLinks = edge.getAttribute("data-edge-links");
  let links: SingleEdgeDetail["links"] = [];
  if (rawLinks) {
    try {
      links = JSON.parse(rawLinks) as SingleEdgeDetail["links"];
    } catch {
      // malformed JSON: show the rest of the edge rather than nothing
    }
  }
  return {
    from: edge.getAttribute("data-edge-from") ?? "",
    to: edge.getAttribute("data-edge-to") ?? "",
    kind: edge.getAttribute("data-edge-kind") === "async" ? "async" : "sync",
    label: edge.getAttribute("data-edge-label") ?? undefined,
    description: edge.getAttribute("data-edge-description") ?? undefined,
    links,
  };
}
