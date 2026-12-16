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
import { readEdgeTarget } from "./edge-target.js";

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
  /**
   * Every block the source can mean, the nearest to the declaring block first.
   * A block around the declaring one or beside it is meant alone.
   */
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
  // No edge starts at a system, so one is meant only when nothing else has the id.
  const blocks = found.filter((m) => m.kind !== "system");
  const matches = nearestFirst(blocks.length > 0 ? blocks : found, index.pathOf(container));
  const [nearest] = matches;
  const isSettled =
    nearest !== undefined &&
    (isWithin(index.pathOf(container), nearest.path) || index.peers(container).has(nearest));
  return { matches: isSettled ? [nearest] : matches, isPath };
}

/** Whether `path` is the block at `block` or stands inside it. */
function isWithin(path: NodeIdPath, block: NodeIdPath): boolean {
  return block.every((segment, i) => segment === path[i]);
}

/** Sorted by how much of `from` they share, and then by depth; declaration order otherwise. */
function nearestFirst(nodes: readonly DeclaredNodePath[], from: NodeIdPath): DeclaredNodePath[] {
  const shared = ({ path }: DeclaredNodePath) => {
    const end = path.findIndex((segment, i) => segment !== from[i]);
    return end === -1 ? path.length : end;
  };
  return [...nodes].sort((a, b) => shared(b) - shared(a) || a.path.length - b.path.length);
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
 * several blocks, the nearest one that can hold the edge with the source the
 * author wrote is taken; an edge that starts at another block is offered only
 * when none can. `targets` is empty when the target names nothing: then the
 * edge is only sent to the block it starts at.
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
        const node = index.nodeAt(at);
        return node && node.kind !== "system" ? [{ at, node }] : [];
      });
  if (targets.length === 0) {
    const [start] = starts;
    if (!start) return { source: source.matches[0], change: { fix: "apart" } };
    return { source: start.at, change: moved(index, "anchor", start.node, start.node.id, ref) };
  }

  // Both ends can be ids that hundreds of blocks have, so only the nearest pairs
  // are tried in full.
  const limit = own ? Infinity : 100;
  const allEnds = nearestFirst(targets, index.pathOf(container));
  const ends = allEnds.slice(0, limit);
  let best: { rank: number; reading: EdgeScopeReading } | undefined;
  for (const { at, node } of starts.slice(0, limit)) {
    const spellings: string[] = [];
    for (const target of ends) {
      const change = own
        ? fixToward(index, container, own, ref, target)
        : fixFromAfar(index, container, node, source.isPath, ref, target);
      if (change.fix === "spell") spellings.push(...(change.candidates ?? []));
      const near = index.isInsideSystem(target) && target.path[0] === at.path[0];
      const rank = rankOf(change, node, near);
      if (best === undefined || rank < best.rank) {
        best = { rank, reading: { source: at, target, change } };
      }
    }
    if (best === undefined || best.rank >= OTHER_SOURCE) continue;
    const { change } = best.reading;
    if (change.fix !== "spell") return best.reading;
    return { ...best.reading, change: { fix: "spell", candidates: [...new Set(spellings)] } };
  }
  // The author's source is looked for in every pair before another one is offered.
  if (starts.length > limit || allEnds.length > limit) {
    for (const { at, node } of starts) {
      for (const target of allEnds) {
        const change = keepingSource(index, container, node, source.isPath, ref, target);
        if (change) return { source: at, target, change };
      }
    }
  }
  return (
    best?.reading ?? { source: source.matches[0], target: targets[0], change: { fix: "apart" } }
  );
}

/** The ranks from here on start the edge at a block the author did not write. */
const OTHER_SOURCE = 2;

/** Lower comes first: the author's source, and then a target in the source's own system. */
function rankOf(change: EdgeScopeFix, source: KrsNode, near: boolean): number {
  if (change.fix === "apart") return Infinity;
  const { placement } = change;
  const keepsSource = placement === undefined || placement.source === krsPath([source.id]);
  return (keepsSource ? 0 : OTHER_SOURCE) + (near ? 0 : 1);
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
  return index.nodeAt({ kind: child.kind, path: [...index.pathOf(container), from] });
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
  const host = shared ? krsPath(index.pathOf(block)) : block.id;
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
  return (
    keepingSource(index, container, source, isPath, ref, target) ?? hostAbove(index, source, target)
  );
}

/** {@link fixFromAfar}, where the edge can still start at `source` itself. */
function keepingSource(
  index: EdgeEndpointIndex,
  container: KrsNode,
  source: KrsNode,
  isPath: boolean,
  ref: NodeIdPath,
  target: DeclaredNodePath,
): EdgeScopeFix | undefined {
  // `"Shop.Api" -> Web` in `Shop` only needs the source written as its id.
  const isHere = index.parentOf(source) === container;
  if (isPath && container.kind === "system" && isHere) {
    const to = drawnSpelling(index, container, source, ref, target);
    if (to) return moved(index, "place", container, source.id, to);
  }
  const to = drawnSpelling(index, source, source, ref, target);
  return to && moved(index, "anchor", source, source.id, to);
}

/**
 * Whether a view draws the edge `source -> toPath` in `container`, and to
 * `target`: a bare id can be drawn to another node that shares it.
 */
function endsOn(
  index: EdgeEndpointIndex,
  container: KrsNode,
  source: KrsNode,
  toPath: NodeIdPath,
  target: DeclaredNodePath,
): boolean {
  const edge = { from: source.id, to: nodePathKey(toPath), toPath };
  if (!drawsEdgeTarget(index, container, edge, target)) return false;
  const end = readEdgeTarget(index, container, edge).target;
  return end !== undefined && nodePathIdentityKey(end) === index.keyOf(target.path);
}

/** How to write the target of an edge from `source` in `container` so that a view draws it. */
function drawnSpelling(
  index: EdgeEndpointIndex,
  container: KrsNode,
  source: KrsNode,
  ref: NodeIdPath,
  target: DeclaredNodePath,
): NodeIdPath | undefined {
  const draws = (toPath: NodeIdPath) => endsOn(index, container, source, toPath, target);
  if (draws(ref)) return ref;
  const id = target.path.slice(-1);
  // The bare id reads the same in every system that shares the block.
  if (isBeside(index, container, source, target) && draws(id)) return id;
  const short = target.path.slice(-2);
  if (container.kind === "entity" && draws(short)) return short;
  // An edge into the block's own content is one to reconsider, not to respell.
  const inward = ref.length === 1 && isWithin(target.path, index.pathOf(source));
  if (!inward && draws(target.path)) return target.path;
  // Outside every system a path has no root to run from, and only the id is left.
  return index.declared.get(id[0])?.length === 1 && draws(id) ? id : undefined;
}

/**
 * Whether one view shows `target` beside `source`, an end of an edge in
 * `container`: a peer of the block, or another child of it for a child. An
 * entity is not on its domain's view.
 */
function isBeside(
  index: EdgeEndpointIndex,
  container: KrsNode,
  source: KrsNode,
  target: DeclaredNodePath,
): boolean {
  if (container.kind === "system" || source === container) {
    return index.peers(container).has(target);
  }
  return (
    target.kind !== "entity" &&
    isChildPath(target.path, index.pathOf(container)) &&
    index.drawnChildIds(container).has(source.id)
  );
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
  // target is spelled.
  const isChild = container.kind !== "system" && source !== container;
  if (isChild && !isBeside(index, container, source, target)) {
    return hostAbove(index, source, target);
  }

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
    if (isWithin(target.path, index.pathOf(host))) continue;
    const toPath = isBeside(index, host, host, target) ? target.path.slice(-1) : target.path;
    if (endsOn(index, host, host, toPath, target)) {
      return moved(index, "place", host, host.id, toPath);
    }
  }
  return { fix: "apart" };
}
