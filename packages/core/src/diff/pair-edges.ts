import type { KrsEdge } from "../types/ast.js";
import { edgeDiffKey, edgeKey, edgeOwnStyleKey } from "../view/edge-key.js";
import type { DiffState, EdgeDiffMeta } from "./diff-meta.js";

/**
 * Pair the edges of two sides one by one, write each edge's state under its
 * `edgeDiffKey` and each endpoint pair's folded state under its `edgeKey`, and
 * return the union: the after side's edges, then the before side's leftovers.
 *
 * Each edge is paired by its own identity, not by its endpoints alone (#4102):
 * two edges between the same two nodes are ordinary input, and pairing by the
 * pair gave all of them one state. An edge whose label or kind changed has no
 * partner and reads as removed and added (kompiro's decision on #4102, and on
 * #4175 for the deploy view). Counted, so a second copy of an identical edge
 * pairs with a second copy. Edges that share that identity and differ in what a style
 * rule reads (a tag, a facet, an author id) are paired with their equals first, so
 * that the one removed is the one drawn as removed (#4497).
 */
export function pairEdgesOneByOne<E extends Parameters<typeof edgeDiffKey>[0]>(
  before: readonly E[],
  after: readonly E[],
  diff: Map<string, EdgeDiffMeta>,
  modelEdgeOf: (edge: E) => KrsEdge | undefined,
): Array<{ edge: E; state: DiffState }> {
  const { kept, removed } = matchEdges(before, after, modelEdgeOf);
  const union: Array<{ edge: E; state: DiffState }> = [];
  const own = new Map<string, EdgeDiffMeta>();
  const byPair = new Map<string, DiffState[]>();
  const record = (edge: E, state: DiffState) => {
    // Copies of one identical edge share a key; one that is still there keeps it
    // `unchanged` rather than the last copy deciding.
    const key = edgeDiffKey(edge);
    if (own.get(key)?.state !== "unchanged") own.set(key, { state });
    const pair = edgeKey(edge);
    byPair.set(pair, [...(byPair.get(pair) ?? []), state]);
    union.push({ edge, state });
  };

  for (const [i, edge] of after.entries()) record(edge, kept.has(i) ? "unchanged" : "added");
  for (const edge of removed) record(edge, "removed");
  for (const [key, meta] of own) diff.set(key, meta);
  for (const [pair, states] of byPair) diff.set(pair, { state: foldPairStates(states) });
  return union;
}

/**
 * Which edges of the after side (by index) have a partner on the before side, and the
 * before side's edges that have none, in their order. Equal edges are partners first,
 * then those with the same tags and facets, then those that share only their `edgeDiffKey`.
 */
function matchEdges<E extends Parameters<typeof edgeDiffKey>[0]>(
  before: readonly E[],
  after: readonly E[],
  modelEdgeOf: (edge: E) => KrsEdge | undefined,
): { kept: ReadonlySet<number>; removed: E[] } {
  const exactKey = (edge: E): string => {
    const model = modelEdgeOf(edge);
    // A compare draws no cycle, so the mark of one tells no two edges apart.
    const own = model ? edgeOwnStyleKey({ ...model, cyclic: undefined }) : "";
    return JSON.stringify([edgeDiffKey(edge), own]);
  };
  const ruleKey = (edge: E): string => {
    const { tags = [], facets = [] } = modelEdgeOf(edge) ?? {};
    return JSON.stringify([edgeDiffKey(edge), [...tags].sort(), [...facets].sort()]);
  };
  const kept = new Set<number>();
  let left = [...before];
  for (const keyOf of [exactKey, ruleKey, edgeDiffKey]) {
    const unpaired = new Map<string, number>();
    for (const edge of left) unpaired.set(keyOf(edge), (unpaired.get(keyOf(edge)) ?? 0) + 1);
    const taken = new Map<string, number>();
    for (const [i, edge] of after.entries()) {
      const key = keyOf(edge);
      const used = taken.get(key) ?? 0;
      if (kept.has(i) || used >= (unpaired.get(key) ?? 0)) continue;
      taken.set(key, used + 1);
      kept.add(i);
    }
    left = left.filter((edge) => {
      const key = keyOf(edge);
      const used = taken.get(key) ?? 0;
      if (used > 0) taken.set(key, used - 1);
      return used === 0;
    });
  }
  return { kept, removed: left };
}

/**
 * The state of a pair as a whole, for readers that know only the pair: one state
 * when every edge of it has that state, `changed` when they differ.
 */
function foldPairStates(states: readonly DiffState[]): DiffState {
  const distinct = new Set(states);
  return distinct.size === 1 ? states[0] : "changed";
}
