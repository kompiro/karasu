import type { KrsEdge, KrsNode, NodeIdPath } from "../types/ast.js";
import type { DeclaredNodePath } from "../parser/reference-validation.js";
import type { WarningParamsByKind } from "../types/warnings.js";
import { quoteId } from "../formatter/quote-id.js";
import { nodePathIdentityKey, nodePathKey, resolveNodePathBySuffix } from "../parser/node-path.js";
import {
  drawsEdgeTarget,
  edgeEndpointRef,
  isChildPath,
  type EdgeEndpointIndex,
} from "./edge-endpoint.js";

type ScopeParams = WarningParamsByKind["edge-endpoint-not-at-scope"];

/**
 * Which change gets an edge drawn that no view draws, for the hint of
 * `edge-endpoint-not-at-scope`. Every suggestion is put back through
 * {@link drawsEdgeTarget}, so a hint never sends the author to a spelling or a
 * block that loses the edge again, and it is spelled as the `.krs` takes it.
 */
interface EdgeScopeFix extends Pick<ScopeParams, "fix" | "candidates"> {
  /** Without the arrow, which is the edge's own. */
  placement?: Omit<NonNullable<ScopeParams["placement"]>, "arrow">;
}

type AuthoredEdge = Pick<KrsEdge, "from" | "to" | "toPath">;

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

/** The fix for an undrawn edge, with the nodes it takes the two ends for. */
export interface EdgeScopeReading {
  /** The block the fix starts from; absent when the source names no block. */
  source?: DeclaredNodePath;
  /** The node the fix reaches; absent when the target names nothing. */
  target?: DeclaredNodePath;
  change: EdgeScopeFix;
}

/**
 * The fix for an edge declared in `container`. Where the source's id names
 * several blocks, one that can hold the edge as the author wrote its source
 * comes before one whose edge would have to start at another block; then comes
 * a target in the source's own system. `targets` is empty when the target names
 * nothing: then the edge is only sent to the block it starts at.
 */
export function edgeScopeFix(
  index: EdgeEndpointIndex,
  container: KrsNode,
  edge: AuthoredEdge,
  ref: NodeIdPath,
  targets: readonly DeclaredNodePath[],
): EdgeScopeReading {
  const source = readEdgeSource(index, container, edge.from);
  const own = ownSource(index, container, edge.from);
  const starts = own
    ? [{ at: { kind: own.kind, path: index.pathOf(own) }, node: own }]
    : source.matches.flatMap((at) => {
        const node = index.nodeAt(at.path);
        return node && node.kind !== "system" ? [{ at, node }] : [];
      });
  if (targets.length === 0) {
    const [start] = starts;
    if (!start) return { source: source.matches[0], change: { fix: "apart" } };
    return { source: start.at, change: moved(index, "anchor", start.node, start.node.id, ref) };
  }

  // Both ends can be ids that hundreds of blocks have, and every pair is tried.
  const limit = own ? Infinity : 100;
  let best: { rank: number; reading: EdgeScopeReading } | undefined;
  const spellings: string[] = [];
  for (const { at, node } of starts.slice(0, limit)) {
    for (const target of targets.slice(0, limit)) {
      const change = own
        ? fixToward(index, container, own, ref, target)
        : fixFromAfar(index, container, node, source.isPath, ref, target);
      if (change.fix === "spell") spellings.push(...(change.candidates ?? []));
      const near = index.isInsideSystem(target.path) && target.path[0] === at.path[0];
      const rank = rankOf(change, node, near);
      if (best && best.rank <= rank) continue;
      best = { rank, reading: { source: at, target, change } };
      // Nothing comes before this one. Of a target to respell, every spelling is listed.
      if (rank === 0 && change.fix !== "spell") return best.reading;
    }
  }
  if (!best) return { source: source.matches[0], target: targets[0], change: { fix: "apart" } };
  const { change } = best.reading;
  if (change.fix !== "spell") return best.reading;
  return { ...best.reading, change: { fix: "spell", candidates: spellings } };
}

/** Lower comes first. An edge the author did not write is worse than a far target. */
function rankOf(change: EdgeScopeFix, source: KrsNode, near: boolean): number {
  if (change.fix === "apart") return Infinity;
  const { placement } = change;
  const keepsSource = placement === undefined || placement.source === krsPath([source.id]);
  return (keepsSource ? 0 : 2) + (near ? 0 : 1);
}

/** The block `from` stands for where the edge is written: the block itself, or a child of it. */
function ownSource(
  index: EdgeEndpointIndex,
  container: KrsNode,
  from: string,
): KrsNode | undefined {
  if (container.kind !== "system" && container.id === from) return container;
  const child = container.children.find((c) => c.id === from);
  // A child that other systems share too is looked up at this place.
  if (child === undefined || index.parentOf(child) === container) return child;
  return index.nodeAt([...index.pathOf(container), from]);
}

/** An edge to write as `from -> to` in the block `block`. */
function moved(
  index: EdgeEndpointIndex,
  fix: "place" | "anchor",
  block: KrsNode,
  from: string,
  to: NodeIdPath,
): EdgeScopeFix {
  // An id that other blocks have too does not say which of them to open.
  const shared = (index.declared.get(block.id)?.length ?? 0) > 1;
  const host = shared ? nodePathKey(index.pathOf(block)) : block.id;
  const ends = { source: krsPath([from]), target: krsPath(to) };
  return { fix, placement: { hostKind: block.kind, host, ...ends } };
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
  const isHere = isChildPath(index.pathOf(source), index.pathOf(container));
  if (isPath && container.kind === "system" && isHere) {
    const to = drawnSpelling(index, container, source, ref, target);
    if (to) return moved(index, "place", container, source.id, to);
  }
  const to = drawnSpelling(index, source, source, ref, target);
  return to ? moved(index, "anchor", source, source.id, to) : hostAbove(index, source, target);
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
  // A child of the block meets only the other children on its view, however the
  // target is spelled, and an entity is not on that view at all.
  const isChild = container.kind !== "system" && source !== container;
  const meets =
    isChildPath(target.path, index.pathOf(container)) &&
    index.drawnChildIds(container).has(source.id);
  if (isChild && !meets) return hostAbove(index, source, target);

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
      return moved(index, "place", host, host.id, target.path);
    }
  }
  return { fix: "apart" };
}

/** Whether `target` is `block` or stands inside it. */
function holds(index: EdgeEndpointIndex, block: KrsNode, target: DeclaredNodePath): boolean {
  return index.pathOf(block).every((segment, i) => segment === target.path[i]);
}
