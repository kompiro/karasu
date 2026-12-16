import type { KrsEdge, KrsNode, NodeIdPath } from "../types/ast.js";
import type { DeclaredNodePath } from "../parser/reference-validation.js";
import type { WarningParamsByKind } from "../types/warnings.js";
import { quoteId } from "../formatter/quote-id.js";
import { nodePathIdentityKey, nodePathKey, resolveNodePathBySuffix } from "../parser/node-path.js";
import { drawsEdgeTarget, edgeEndpointRef, type EdgeEndpointIndex } from "./edge-endpoint.js";

/**
 * Which change gets an edge drawn that no view draws, for the hint of
 * `edge-endpoint-not-at-scope`. Every suggestion is put back through
 * {@link drawsEdgeTarget}, so a hint never sends the author to a spelling or a
 * block that loses the edge again, and it is spelled as the `.krs` takes it.
 */
export type EdgeScopeFix = Pick<
  WarningParamsByKind["edge-endpoint-not-at-scope"],
  "fix" | "candidates" | "placement"
>;

type AuthoredEdge = Pick<KrsEdge, "from" | "to" | "toPath">;

/** Respelling keeps the edge where it is, so it is offered before moving the edge. */
const FIX_ORDER: readonly EdgeScopeFix["fix"][] = ["qualify", "spell", "place", "anchor", "apart"];

/** A path as the `.krs` spells it, for a hint to copy: `Shop."a.b".Core`. */
function krsPath(path: NodeIdPath): string {
  return path.map(quoteId).join(".");
}

/** The blocks an edge's source names. */
export interface EdgeSource {
  /** Every block the source can mean, the ones in the declaring block's own system first. */
  matches: DeclaredNodePath[];
  /** Set when no block has the source as its id, and it reads as a path to one (#4062). */
  isPath: boolean;
}

/** A source is one id, so a quoted `"Shop.Api"` is tried as an id before it is read as a path. */
export function readEdgeSource(
  index: EdgeEndpointIndex,
  container: KrsNode,
  from: string,
): EdgeSource {
  const byId = index.declared.get(from) ?? [];
  const isPath = byId.length === 0 && from.includes(".");
  const ref = edgeEndpointRef(from);
  const found = isPath
    ? resolveNodePathBySuffix(ref, index.declared.get(ref[ref.length - 1]) ?? [])
    : byId;
  const root = index.pathOf(container)[0];
  const near = found.filter((m) => m.path[0] === root);
  return { matches: [...near, ...found.filter((m) => m.path[0] !== root)], isPath };
}

/**
 * The fix for an edge declared in `container`, and the target it reaches. Where
 * an id names several nodes, one in the source's own system comes first.
 * `targets` is empty when the target names nothing: then the edge is only sent
 * to the block it starts at.
 */
export function edgeScopeFix(
  index: EdgeEndpointIndex,
  container: KrsNode,
  edge: AuthoredEdge,
  ref: NodeIdPath,
  targets: readonly DeclaredNodePath[],
): { target?: DeclaredNodePath; change: EdgeScopeFix } {
  const source = readEdgeSource(index, container, edge.from);
  const own = ownSource(container, edge.from);
  const starts = own
    ? [own]
    : source.matches.flatMap((m) => index.nodeAt(m.path) ?? []).filter((n) => n.kind !== "system");
  if (targets.length === 0) {
    const [start] = starts;
    const change = start ? moved("anchor", start, start.id, ref) : { fix: "apart" as const };
    return { change };
  }
  const options = starts.flatMap((start) =>
    targets.map((target) => {
      const root = index.pathOf(start)[0];
      return {
        target,
        change: own
          ? fixToward(index, container, own, ref, target)
          : fixFromAfar(index, container, start, source.isPath, ref, target),
        near: index.isInsideSystem(target.path) && target.path[0] === root,
      };
    }),
  );
  if (options.length === 0) return { target: targets[0], change: { fix: "apart" } };
  const rank = ({ change, near }: (typeof options)[number]): number =>
    change.fix === "apart" ? Infinity : FIX_ORDER.indexOf(change.fix) + (near ? 0 : 10);
  const best = options.reduce((a, b) => (rank(b) < rank(a) ? b : a));
  if (best.change.fix !== "spell") return best;
  const candidates = options.flatMap((o) =>
    o.change.fix === "spell" ? (o.change.candidates ?? []) : [],
  );
  return { target: best.target, change: { fix: "spell", candidates } };
}

/** The block `from` stands for where the edge is written: the block itself, or a child of it. */
function ownSource(container: KrsNode, from: string): KrsNode | undefined {
  if (container.kind !== "system" && container.id === from) return container;
  return container.children.find((c) => c.id === from);
}

/** An edge to write as `from -> to` in the block `host`. */
function moved(fix: "place" | "anchor", host: KrsNode, from: string, to: NodeIdPath): EdgeScopeFix {
  const ends = { source: krsPath([from]), target: krsPath(to) };
  return { fix, placement: { hostKind: host.kind, hostId: host.id, ...ends } };
}

/** The fix for an edge that starts at `source`, a block its own block does not know by that id. */
function fixFromAfar(
  index: EdgeEndpointIndex,
  container: KrsNode,
  source: KrsNode,
  isPath: boolean,
  ref: NodeIdPath,
  target: DeclaredNodePath,
): EdgeScopeFix {
  // `"Shop.Api" -> Web` in `Shop` only needs the source written as its id.
  if (isPath && container.kind === "system" && container.children.includes(source)) {
    const to = drawnSpelling(index, container, source, ref, target);
    if (to) return moved("place", container, source.id, to);
  }
  const to = drawnSpelling(index, source, source, ref, target);
  return to ? moved("anchor", source, source.id, to) : hostAbove(index, source, target);
}

/** How to write the target of an edge from `source` in `container` so that a view draws it. */
function drawnSpelling(
  index: EdgeEndpointIndex,
  container: KrsNode,
  source: KrsNode,
  ref: NodeIdPath,
  target: DeclaredNodePath,
): NodeIdPath | undefined {
  const draws = (toPath: NodeIdPath) =>
    drawsEdgeTarget(index, container, { from: source.id, to: nodePathKey(toPath), toPath }, target);
  if (draws(ref)) return ref;
  if (container.kind === "entity" && draws(target.path)) return target.path.slice(-2);
  // An edge into the block's own content is one to reconsider, not to respell.
  const inward = ref.length === 1 && holds(index, source, target);
  if (!inward && draws(target.path)) return target.path;
  // Outside every system a path has no root to run from, and only the id is left.
  const id = target.path.slice(-1);
  return index.declared.get(id[0])?.length === 1 && draws(id) ? id : undefined;
}

/** The fix for an edge whose source, `source`, is right where the edge is written. */
function fixToward(
  index: EdgeEndpointIndex,
  container: KrsNode,
  source: KrsNode,
  ref: NodeIdPath,
  target: DeclaredNodePath,
): EdgeScopeFix {
  const to = drawnSpelling(index, container, source, ref, target);
  if (to === undefined || nodePathIdentityKey(to) === nodePathIdentityKey(ref)) {
    return hostAbove(index, source, target);
  }
  const qualifies = container.kind === "entity" && ref.length === 1;
  return { fix: qualifies ? "qualify" : "spell", candidates: [krsPath(to)] };
}

/** The nearest block from `source` up that can hold an edge to `target`. */
function hostAbove(
  index: EdgeEndpointIndex,
  source: KrsNode,
  target: DeclaredNodePath,
): EdgeScopeFix {
  let host: KrsNode | undefined = source;
  for (; host !== undefined && host.kind !== "system"; host = index.parentOf(host)) {
    // A block that holds the target is not beside it.
    if (holds(index, host, target)) continue;
    const spelled = { from: host.id, to: nodePathKey(target.path), toPath: target.path };
    if (drawsEdgeTarget(index, host, spelled, target)) {
      return moved("place", host, host.id, target.path);
    }
  }
  return { fix: "apart" };
}

/** Whether `target` is `block` or stands inside it. */
function holds(index: EdgeEndpointIndex, block: KrsNode, target: DeclaredNodePath): boolean {
  return index.pathOf(block).every((segment, i) => segment === target.path[i]);
}
