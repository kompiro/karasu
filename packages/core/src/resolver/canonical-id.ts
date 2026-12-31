import type { Diagnostic, KrsEdge, KrsFile, KrsNode } from "../types/ast.js";
import { edgeArrow } from "../types/ast.js";
import type { SourceRange } from "../types/tokens.js";
import { edgeBaseForm } from "../style/edge-endpoint-literal.js";
import type { RespelledEdge } from "../view/view-slice.js";

/**
 * Compute the base portion of an edge's canonical ID — `<from><arrow><to>`
 * where arrow is `->` for sync edges and `-->` for async. This is the
 * fallback canonical ID used when no `authorId` is set. An endpoint that
 * `.krs.style` cannot read as one identifier is quoted (`a->"b->c"`), so the
 * id is the selector that matches the edge and two edges with different
 * endpoints never share it (#3480).
 */
export function edgeBaseId(edge: KrsEdge): string {
  return edgeBaseForm(edge.from, edgeArrow(edge.kind), edge.to);
}

/**
 * Assign `canonicalId` to each edge in place and return any diagnostics
 * raised during disambiguation.
 *
 * Rules (see ADR-1096):
 *  - If `authorId` is set, it becomes `canonicalId`.
 *  - Otherwise the base `<from><arrow><to>` is used.
 *  - Multiple edges sharing the same computed base with no `authorId` →
 *    `ambiguous-edge-base` warning on each; their `canonicalId` is
 *    cleared so the `edge#<base>` selector matches none of them.
 *  - When two edges share an authored id (or an authored id collides
 *    with another edge's computed base), `canonicalId` is silently
 *    cleared — the corresponding `duplicate-edge-id` error is raised
 *    project-wide by `validateProjectEdgeIdUniqueness`, so emitting the
 *    same diagnostic again here would just double up.
 *  - An edge of `foreign`, one that leaves the canvas, takes no id from one of
 *    `edges`: a line another service writes with the same two ends must not switch
 *    off a rule for the line of this one. It has no id itself then, and is warned
 *    about (#4502).
 *
 * Edges are mutated in place; callers receive the diagnostics list to merge
 * with their own collection.
 */
export function assignEdgeCanonicalIds(
  edges: readonly RespelledEdge[],
  foreign: readonly RespelledEdge[] = [],
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const own = groupById(edges);
  for (const group of own.values()) {
    if (group.length > 1) diagnostics.push(...clearSharedId(group));
  }
  for (const [id, group] of groupById(foreign)) {
    if (group.length > 1 || own.has(id)) diagnostics.push(...clearSharedId(group));
  }
  return diagnostics;
}

/** The edge as its id spells it: a view may call an end by its card's key (#4383). */
const spelled = (edge: RespelledEdge): KrsEdge => {
  const written = edge.written ?? edge;
  return edge.idTo === undefined ? written : { ...written, to: edge.idTo };
};

/** Gives each edge the id it would have alone, and groups the edges by it. */
function groupById(edges: readonly RespelledEdge[]): Map<string, RespelledEdge[]> {
  const groups = new Map<string, RespelledEdge[]>();
  for (const edge of edges) {
    const id = edge.authorId ?? edgeBaseId(spelled(edge));
    edge.canonicalId = id;
    const group = groups.get(id);
    if (group) group.push(edge);
    else groups.set(id, [edge]);
  }
  return groups;
}

/** Clears an id that names more than one edge. Warns unless an author wrote it. */
function clearSharedId(group: readonly RespelledEdge[]): Diagnostic[] {
  const anyAuthored = group.some((e) => e.authorId !== undefined);
  for (const edge of group) edge.canonicalId = undefined;
  if (anyAuthored) return [];
  return group.map((edge) => {
    const { from, to, kind } = spelled(edge);
    return {
      severity: "warning",
      code: "ambiguous-edge-base",
      params: { fromId: from, toId: to, arrow: edgeArrow(kind), base: edgeBaseId(spelled(edge)) },
      ...(edge.loc ? { loc: edge.loc } : {}),
    };
  });
}

interface AuthorIdSite {
  authorId: string;
  loc: SourceRange | undefined;
}

function collectAuthorIdSites(node: KrsNode, sink: AuthorIdSite[]): void {
  if (node.kind === "resource" && node.authorId !== undefined) {
    sink.push({ authorId: node.authorId, loc: node.loc });
  }
  for (const edge of node.edges) {
    if (edge.authorId !== undefined) {
      sink.push({ authorId: edge.authorId, loc: edge.loc });
    }
  }
  for (const child of node.children) {
    collectAuthorIdSites(child, sink);
  }
}

/**
 * Project-wide check that every author-supplied edge id (from `from -> to
 * #<id>` declarations and from `usecase` `resource <ref> #<id>` rows) is
 * unique across the whole `KrsFile`. Runs at parse time, before view
 * extraction, so collisions surface even when the colliding edges live in
 * disjoint views (e.g. an explicit edge in a system block and a
 * synthesized usecase->resource edge that only appears under a usecase
 * drilldown).
 *
 * `assignEdgeCanonicalIds` still runs per view to handle base-form
 * disambiguation among edges that share endpoints; this pass is the
 * higher-level guarantee that the design doc promises.
 */
export function validateProjectEdgeIdUniqueness(krsFile: KrsFile): Diagnostic[] {
  const sites: AuthorIdSite[] = [];
  for (const system of krsFile.systems) {
    collectAuthorIdSites(system, sites);
  }

  const groups = new Map<string, AuthorIdSite[]>();
  for (const site of sites) {
    const bucket = groups.get(site.authorId);
    if (bucket) {
      bucket.push(site);
    } else {
      groups.set(site.authorId, [site]);
    }
  }

  const diagnostics: Diagnostic[] = [];
  for (const [authorId, group] of groups) {
    if (group.length < 2) continue;
    for (const site of group) {
      diagnostics.push({
        severity: "error",
        code: "duplicate-edge-id",
        params: { authorId },
        ...(site.loc ? { loc: site.loc } : {}),
      });
    }
  }
  return diagnostics;
}
