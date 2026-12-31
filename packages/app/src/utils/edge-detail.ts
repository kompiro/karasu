import type { DomainEdgeDetail, LinkEntry } from "@karasu-tools/core";
import { CARD_EDGE, edgeEndOf } from "../components/focus-canvas/edge-selectors.js";
import { isShownLink } from "./linked-documents.js";

/**
 * One authored edge, as read back from the SVG's `data-edge-*` attributes.
 * The aggregated `"N domain edges"` stub keeps its own shape (`DomainEdgeDetail[]`)
 * The two are different things the same panel presents (#2543).
 */
export interface SingleEdgeDetail {
  from: string;
  to: string;
  kind: "sync" | "async";
  label?: string;
  description?: string;
  links: Pick<LinkEntry, "url" | "label" | "document">[];
}

/** What a detail panel shows of an edge: what its author wrote, the domain edges folded into it, or both. */
export type EdgeDetails =
  | { edge: SingleEdgeDetail; domainEdges?: DomainEdgeDetail[] }
  | { edge?: undefined; domainEdges: DomainEdgeDetail[] };

/** Tells an edge between two cards from the others: its cards (`edgeEndOf`), its kind and its label. */
export interface EdgeLine {
  from: string;
  to: string;
  kind: "sync" | "async";
  label: string;
}

const kindOf = (edge: Element) =>
  edge.getAttribute("data-edge-kind") === "async" ? "async" : "sync";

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
    kind: kindOf(edge),
    label: edge.getAttribute("data-edge-label") ?? undefined,
    description: edge.getAttribute("data-edge-description") ?? undefined,
    links,
  };
}

/** The domain edges that the label `group` of an aggregated edge stands for; null when it names none. */
export function readDomainEdges(group: Element | null): DomainEdgeDetail[] | null {
  const raw = group?.getAttribute("data-domain-edges");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DomainEdgeDetail[];
  } catch {
    return null; // malformed JSON: as for an edge without them
  }
}

/** All there is to read about an edge besides its label; null when that is nothing. */
export function readEdgeDetails(edge: Element): EdgeDetails | null {
  const own = readEdgeDetail(edge);
  const domainEdges = readDomainEdges(edge.querySelector("[data-domain-edges]"));
  // A link the panel leaves out is nothing to open it for.
  const hasOwn = !!own.description?.trim() || own.links.some(isShownLink);
  if (domainEdges === null) return hasOwn ? { edge: own } : null;
  return hasOwn || own.label ? { edge: own, domainEdges } : { domainEdges };
}

/** The line that `target` is part of; null for one that does not run between two cards. */
export function lineAt(target: Element): EdgeLine | null {
  const edge = target.closest(CARD_EDGE);
  return (
    edge && {
      from: edgeEndOf(edge, "from") ?? "",
      to: edgeEndOf(edge, "to") ?? "",
      kind: kindOf(edge),
      label: edge.getAttribute("data-edge-label") ?? "",
    }
  );
}
