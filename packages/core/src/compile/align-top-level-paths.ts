import { nodePathRefId, parseNodePathRefId } from "../parser/node-path.js";
import {
  boundaryScopeKey,
  parseBoundaryScopeKey,
  type KrsFile,
  type KrsNode,
} from "../types/ast.js";
import { rootPrefixIn, UNASSIGNED_SYSTEM_ID } from "../view/unassigned-system.js";
import type { SystemsOfFile } from "../view/unassigned-system.js";

/**
 * The two sides of a compare with one path for each top-level node.
 *
 * A top-level node is spelled apart from a system of its id (`rootPrefixOf`), which
 * one side of a compare may not have: `service Web` is `Web` before `system Web` is
 * added, and `__unassigned__.Web` after. Every reader of the two sides pairs nodes
 * by path, so the side without the system takes the longer form too. A side that has
 * no such node keeps its indexes, and learns the ids all the same: the canvas of a
 * compare is its own, and draws the cards that the other side lost.
 */
export function alignTopLevelPaths<T extends { krsFile: KrsFile }>(before: T, after: T): [T, T] {
  return [
    { ...before, krsFile: alignedTo(before.krsFile, after.krsFile) },
    { ...after, krsFile: alignedTo(after.krsFile, before.krsFile) },
  ];
}

function alignedTo(file: KrsFile, other: KrsFile): KrsFile {
  const own = new Set(file.systems.map((s) => s.id));
  const otherSystemIds = new Set(other.systems.map((s) => s.id).filter((id) => !own.has(id)));
  const aligned: KrsFile & SystemsOfFile = { ...file, otherSystemIds };
  const prefixOf = rootPrefixIn(aligned);
  // No system of this file has one of these ids, so a path that starts with it is
  // the top-level node's or a descendant's.
  const sharedAmong = (nodes: readonly KrsNode[]) =>
    new Set(
      nodes
        .filter((node) => prefixOf(node).length > 0 && otherSystemIds.has(node.id))
        .map((node) => node.id),
    );
  const pages = sharedAmong([
    ...file.services,
    ...file.domains,
    ...file.databases,
    ...file.queues,
    ...file.storages,
  ]);
  const shared = new Set([...pages, ...sharedAmong(file.clients)]);
  if (shared.size === 0) return aligned;

  const respellIn =
    (ids: ReadonlySet<string>) =>
    (path: readonly string[]): string[] =>
      ids.has(path[0]) ? [UNASSIGNED_SYSTEM_ID, ...path] : [...path];
  const respell = respellIn(shared);
  // The anchor of a client keeps its path (`buildNodePathIndex`).
  const respellAnchor = respellIn(pages);
  const byPath = <V>(index: ReadonlyMap<string, V>): Map<string, V> =>
    new Map([...index].map(([key, v]) => [nodePathRefId(respell(parseNodePathRefId(key))), v]));
  return Object.assign(aligned, {
    ownerIndex: byPath(file.ownerIndex),
    ownerTeamKeys: byPath(file.ownerTeamKeys),
    boundaryMembership: byPath(file.boundaryMembership),
    scopedBoundaryMembership: new Map(
      [...file.scopedBoundaryMembership].map(([scope, members]) => [
        boundaryScopeKey(respell(parseBoundaryScopeKey(scope))),
        members,
      ]),
    ),
    facetIndexByPath: byPath(file.facetIndexByPath),
    nodePathIndex: new Map([...file.nodePathIndex].map(([id, path]) => [id, respellAnchor(path)])),
    nodePathRanking: new Map(
      [...file.nodePathRanking].map(([id, paths]) => [id, paths.map(respellAnchor)]),
    ),
    nodeFileIndexByPath: byPath(file.nodeFileIndexByPath),
  });
}
