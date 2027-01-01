import type { SourceRange } from "./tokens.js";
import type { LinkEntry, NodeIdPath } from "./common.js";

// An edge as parsed and settled, kept apart from `ast.ts` so that file stays
// inside its line budget. Re-exported from there, so importers keep reading it
// from `ast.ts`.

export type EdgeKind = "sync" | "async";

/**
 * The arrow each edge kind is written with in `.krs`.
 *
 * One spelling for every producer of `.krs`-shaped text — the formatter, the
 * canonical-id builder, the derived projections. A `kind === "async" ? "-->" :
 * "->"` written per call site is the shape a third kind would have to be
 * remembered in several places at once (TPL-1720's reasoning, applied to
 * output rather than to a validation set).
 */
export function edgeArrow(kind: EdgeKind): "->" | "-->" {
  return kind === "async" ? "-->" : "->";
}

export interface KrsEdge {
  /** Spike (#4448): the one-of reference this edge is a candidate of. */
  oneOf?: string;
  /** Spike (#4448): the other candidates, on the first one only. */
  alternatives?: KrsEdge[];
  from: string;
  to: string;
  /**
   * The target's segments as the author spelled them, set only when the target
   * was written as a dotted path (`A -> Shop.Checkout.Payment`). `to` stays the
   * joined string every consumer reads; this is the segment boundary that join
   * destroys.
   *
   * The formatter needs it and cannot recover it: a segment may itself be a
   * quoted id containing a dot, so splitting `to` back apart is guesswork. With
   * the segments, an endpoint serialises the way every sibling reference site
   * already does — `path.map(quoteId).join(".")` — instead of quoting the whole
   * path into one string literal (#2650). Same shape as `ResourceNode.ref` and
   * `EntityNode.tableRef`, which keep their segments for the same reason.
   *
   * There is no `fromPath`: `isEdgeStart` requires the arrow at the token right
   * after the source, so an edge source is always a single token and `quoteId`
   * is already right for it.
   */
  toPath?: NodeIdPath;
  /**
   * The full path of the node this edge ends on, or absent when no view draws
   * the edge. Written by `settleEdgeTargets` where a model is built, next to
   * `cyclic`; a reader compares this and never reads `to` as a reference.
   */
  target?: NodeIdPath;
  label?: string;
  kind: EdgeKind;
  tags: string[];
  cyclic?: boolean;
  loc: SourceRange;
  /**
   * Free-form prose from the edge property block (`A -> B { description "…" }`).
   * The shorthand `A -> B "label"` has no place to write it, which is why the
   * block form exists at all (see `docs/spec/syntax.md` § Edge declaration).
   */
  description?: string;
  /**
   * `link` rows from the edge property block, in source order. Left `undefined`
   * (not `[]`) when the edge declares none, so the shorthand and a block that
   * omits `link` land on the same AST.
   */
  links?: LinkEntry[];
  /**
   * Facet ids this edge belongs to, from `A -> B { facets pii, pci }` (#2544).
   *
   * Membership is a fact about **the edge**: a data flow carrying PII, or a
   * call inside PCI scope, is not a property of either endpoint. The exclusion
   * that stood until #2544 was a syntactic accident — there was nowhere on an
   * edge to write a property — and not the principle `docs/spec/syntax.md`
   * states one sentence earlier ("no kind is structurally excluded").
   *
   * Left `undefined` (not `[]`) when the edge declares none, so the shorthand
   * and a block that omits `facets` land on the same AST. Repeated `facets`
   * lines accumulate and duplicate ids collapse, exactly as on a node.
   *
   * Deliberately **not** mirrored into `KrsFile.facetIndex`: that map is keyed
   * by node id, and an edge has no id to key on (its `canonicalId` may be
   * `undefined` after a base collision, ADR-1096). Consumers read membership
   * off the edge object itself.
   */
  facets?: string[];
  /**
   * Author-supplied identifier from `from -> to "label" #<id>` (or, for
   * synthesized usecase->resource edges, from `resource <ref> #<id>`).
   * See ADR-1096.
   */
  authorId?: string;
  /**
   * Derived identifier for `edge#<id>` style selectors. Set by the
   * canonical-id pass that runs after view extraction:
   *   - `authorId` if present
   *   - else `<from><arrow><to>` (`->` for sync, `-->` for async); an endpoint
   *     that is not one identifier is quoted: `"a b"->c` (ADR-3480)
   *   - left undefined when the base form collides with another edge and
   *     no author ID disambiguates them (a warning is emitted instead)
   */
  canonicalId?: string;
  /**
   * True when `label` is machine-generated (the `W`/`R` markers on
   * synthesized usecase→resource edges, the `N domain edges` count on
   * aggregated implicit edges) rather than authored in `.krs`. Synthetic
   * labels are still drawn on the canvas, but the renderer omits them from
   * `data-edge-label`, which carries authored label text only.
   */
  syntheticLabel?: boolean;
}

/**
 * Union the facet membership of an edge that folds several edges into one — an
 * aggregated `"N domain edges"`, a collapse stub's re-targeted edge (#2544).
 *
 * A derived edge is not any one of the edges it stands for, which is why it
 * drops their `label` and their prose. Membership is the opposite case: it is
 * a *set*, so the fold has an answer that is true of the bundle, and dropping
 * it would make the overlay go dark on exactly the memberships the reader can
 * no longer see individually — the inconsistency `foldFacetMembership` already
 * prevents for collapsed nodes. Staying a union keeps membership 1:N
 * (TPL-2161).
 *
 * First-seen order is preserved; consumers that need a stable cross-element
 * order filter through `knownFacetIds`. Returns `undefined` when nothing folds
 * in, so an edge with no membership keeps an absent field rather than `[]`.
 */
export function unionEdgeFacets(
  accumulated: readonly string[] | undefined,
  incoming: readonly string[] | undefined,
): string[] | undefined {
  if (incoming === undefined || incoming.length === 0) {
    return accumulated === undefined ? undefined : [...accumulated];
  }
  const merged = accumulated === undefined ? [] : [...accumulated];
  for (const id of incoming) if (!merged.includes(id)) merged.push(id);
  return merged;
}
