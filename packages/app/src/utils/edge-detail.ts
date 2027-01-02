import type { DomainEdgeDetail, FoldedRelation, LinkEntry } from "@karasu-tools/core";
import { CARD_EDGE, edgeEndOf } from "../components/focus-canvas/edge-selectors.js";
import { twinOf } from "../keyboard/control-rows.js";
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

/**
 * What a drawn line stands for besides itself: the domain edges of an aggregated edge,
 * or the relations of a line that ends on a folded card of a `database` canvas (#4539).
 */
export type EdgeList =
  | { domainEdges: DomainEdgeDetail[]; foldedRelations?: undefined }
  | { domainEdges?: undefined; foldedRelations: FoldedRelation[] };

/** What a detail panel shows of an edge: what its author wrote, what it stands for, or both. */
export type EdgeDetails =
  | ({ edge: SingleEdgeDetail } & (
      | EdgeList
      | { domainEdges?: undefined; foldedRelations?: undefined }
    ))
  | ({ edge?: undefined } & EdgeList);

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

/** The label of a line that stands for more than itself. It says what in its attribute. */
export const LISTED_LABEL = ":is([data-domain-edges], [data-folded-relations])";

/**
 * The label whose list a press on `target` opens: the one pressed, or the one of the
 * merged line pressed. The ends of that line can be folded cards, so the Relations
 * canvas has nothing more to say about it.
 */
export function listedLabelAt(target: Element): Element | null {
  return (
    target.closest(LISTED_LABEL) ??
    target.closest(CARD_EDGE)?.querySelector("[data-folded-relations]") ??
    null
  );
}

/** What the line with the label `group` stands for; null when it names nothing. */
export function readEdgeList(group: Element | null): EdgeList | null {
  const domainEdges = group?.getAttribute("data-domain-edges");
  const foldedRelations = group?.getAttribute("data-folded-relations");
  try {
    if (domainEdges) return { domainEdges: JSON.parse(domainEdges) as DomainEdgeDetail[] };
    if (foldedRelations) {
      return { foldedRelations: JSON.parse(foldedRelations) as FoldedRelation[] };
    }
  } catch {
    // malformed JSON: as for a line that stands for itself
  }
  return null;
}

/**
 * The label of a new drawing in `layer` that stands for `label`, which was pressed from the
 * keyboard: that of the line between the same two cards.
 */
export function listedTwinOf(label: Element, layer: Element | null): Element | undefined {
  const lineOf = (el: Element) => {
    const line = lineAt(el);
    // An id can have a space in it.
    return line && JSON.stringify([line.from, line.to, line.kind]);
  };
  return twinOf(label, layer, (drawing) =>
    [...drawing.querySelectorAll(LISTED_LABEL)].filter((el) => lineOf(el) === lineOf(label)),
  );
}

/** All there is to read about an edge besides its label; null when that is nothing. */
export function readEdgeDetails(edge: Element): EdgeDetails | null {
  const own = readEdgeDetail(edge);
  const list = readEdgeList(edge.querySelector(LISTED_LABEL));
  // A link the panel leaves out is nothing to open it for.
  const hasOwn = !!own.description?.trim() || own.links.some(isShownLink);
  if (list === null) return hasOwn ? { edge: own } : null;
  return hasOwn || own.label ? { edge: own, ...list } : list;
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
