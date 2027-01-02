import type { EdgeKind, KrsEdge } from "../types/ast.js";
import { quotedIdLiteral } from "../formatter/quote-id.js";

/**
 * Identity of an edge by its endpoint pair: the key a diff map holds each pair's
 * folded state under (each edge's own state is under {@link edgeDiffKey}, #4102),
 * a collapse writes its stub edges' folded state under, and the deploy ghost-edge
 * diff writes under, the key every view-extract dedup and suppression set
 * compares on, the parallel-bundle grouping in `edge-routing-bundles.ts`, and the
 * resolved style map with the layout's `direction` lookups (`edgeStyleKey`, #3481).
 * Build it here and nowhere else, so the writers and readers cannot drift
 * apart (TPL-1352).
 *
 * A plain `${from}->${to}` join is not injective: a quoted id may contain
 * `->`, so `a -> "b->c"` and `"a->b" -> c` both joined to `a->b->c` and the
 * two edges shared one diff state (#2819), one aggregated implicit edge and
 * one suppression entry (#3111). An endpoint that would make the join
 * ambiguous (it carries the `->` separator, or the `"` / `\` the quoted form
 * is built from) is therefore wrapped in the `.krs` string-literal form, the
 * same rule `nodePathRefId` applies to path segments (ADR-2714). The key then
 * splits one way only: a bare `from` has no `->` in it and cannot end the
 * separator early (`->` does not overlap itself), and a quoted `from` ends at
 * its closing quote. An endpoint carrying `#`, the separator
 * {@link edgeKindKey} appends, is wrapped too, so no key of this form equals
 * a kind key: the resolved style map holds both, and `x -> "y#sync"` used to
 * key `x->y#sync`, the sync key of `x -> y` (#3702). Every other edge keeps
 * the `${from}->${to}` it always had.
 */
export function edgeKey(edge: Pick<KrsEdge, "from" | "to">): string {
  return `${quoteEdgeEndpoint(edge.from)}->${quoteEdgeEndpoint(edge.to)}`;
}

/**
 * Identity of an edge by its endpoint pair **and** arrow kind, so a sync and an
 * async edge between one pair stay two entries. Injective because
 * {@link edgeKey} is and the kind (`sync` / `async`) carries no `#`: the key
 * splits at its last `#`. It always ends in a bare `#sync` / `#async`, which
 * no {@link edgeKey} does, so the two forms can share one map (#3702). An
 * ordinary edge keys `${from}->${to}#${kind}`.
 */
export function edgeKindKey(edge: Pick<KrsEdge, "from" | "to" | "kind">): string {
  return `${edgeKey(edge)}#${edge.kind}`;
}

/**
 * Compare-mode identity of one edge (#4102): its endpoint pair, its arrow kind
 * and its authored label. Two edges between the same two nodes are the same
 * edge across two revisions only when all three agree, so a second edge that
 * was added or removed, or an edge whose label or kind changed, is told apart
 * from the others of its pair (a changed one reads as removed and added,
 * kompiro's decision on #4102). A machine-made label (`N domain edges`, the
 * `W` / `R` markers) is not part of it, and neither is the label of a service
 * edge derived from domain edges (`implicit`): that edge carries its one domain
 * edge's label and turns into `N domain edges` from two, so it stays one edge
 * while its count moves. Whether it changed is read from the domain edges
 * behind it, a single one included (#4179).
 *
 * Never parsed back. It is a JSON array, so it starts with `["` and no
 * {@link edgeKey} does (an endpoint holding `"` is quoted, and starts with `"`):
 * a diff map holds both forms. The pair one carries the pair's folded state, for
 * the public `DiffedView.edges` and for a reader whose edge has no entry of its
 * own (`edgeDiffStateOf`).
 */
export function edgeDiffKey(edge: {
  from: string;
  to: string;
  kind?: EdgeKind;
  label?: string;
  syntheticLabel?: boolean;
  /** The model edge's tags; `implicit` marks a service edge derived from domain edges. */
  tags?: readonly string[];
  /** The layout edge's copy of the `implicit` tag (`LayoutEdge.implicit`). */
  implicit?: boolean;
}): string {
  const derived = edge.implicit === true || edge.tags?.includes("implicit") === true;
  const label = edge.syntheticLabel || derived ? "" : (edge.label ?? "");
  return JSON.stringify([edgeKey(edge), edge.kind ?? "", label]);
}

/**
 * Build the style-map key for an edge.
 *
 * Parallel edges between the same `(from, to)` pair (e.g. a sync `A -> B` and an
 * async `A --> B`) must each keep their own resolved style — `kind` drives the
 * stroke style, so keying the map by `from->to` alone makes the last edge clobber
 * the others. Appending the kind disambiguates them. Synthetic layout-only edges
 * (delivers, owns, aggregated domain edges) pass `kind === undefined` and
 * fall back to the bare `from->to` key, which the resolver also registers.
 *
 * The pair goes through `edgeKey` / `edgeKindKey`, so `a -> "b->c"` and
 * `"a->b" -> c` keep two entries instead of sharing `a->b->c` (#3481). An
 * ordinary edge keys `A->B` / `A->B#sync` as before.
 *
 * Several edges may share this key, and one entry then answers for all of them.
 * An edge the resolver saw has an entry of its own under {@link edgeOwnStyleKey};
 * a collapse stub reads this one, as it stands for several edges.
 */
export function edgeStyleKey(from: string, to: string, kind: EdgeKind | undefined): string {
  return kind === undefined ? edgeKey({ from, to }) : edgeKindKey({ from, to, kind });
}

/**
 * The style-map key of one edge: everything an `edge` selector reads of it, so two
 * edges share an entry only when no rule can tell them apart (#4493). The two may
 * join the same two cards, or the cards of the same ids in two systems.
 *
 * `canonicalId`, which `edge#<id>` reads, is not in the key: a static bundle settles
 * it on copies of a page's edges. What it is made from is (`authorId`, the ends and
 * the kind); two edges of one revision that agree on those have the same id, or have
 * both lost it. A compare settles the ids of each revision apart: the key holds the
 * label too, which tells most removed edges from the one that stayed, and where the
 * labels agree the edge that has its id decides the entry (`styleSliceEdges`).
 *
 * It is a JSON array, so it starts with `["` and no {@link edgeStyleKey} does: one
 * map holds both forms. Never parsed back.
 */
export function edgeOwnStyleKey(edge: KrsEdge & { written?: KrsEdge }): string {
  const { kind, label, authorId, tags, facets, cyclic, toPath, written } = edge;
  return JSON.stringify([
    edgeKey(edge),
    kind,
    label ?? null,
    authorId ?? null,
    tags ?? [],
    facets ?? [],
    cyclic === true,
    toPath ?? null,
    written ? edgeKey(written) : null,
  ]);
}

function quoteEdgeEndpoint(endpoint: string): string {
  return endpoint.includes("->") || /["\\#]/.test(endpoint) ? quotedIdLiteral(endpoint) : endpoint;
}

/** The marks that say a relation is not confirmed, strongest first (ADR-2585). */
export const UNCONFIRMED_MARKS = ["projected", "inferred"] as const;
export type UnconfirmedMark = (typeof UNCONFIRMED_MARKS)[number];

/** The key of a merged line's style (#4539): its kind, and its strongest mark if any. */
export function mergedStyleKey(kind: EdgeKind, mark: UnconfirmedMark | undefined): string {
  return mark === undefined ? kind : `${kind}[${mark}]`;
}
