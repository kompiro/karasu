import { nodePathRefId } from "../parser/node-path.js";
import type { KrsFile, KrsNode, OrgNode } from "../types/ast.js";
import { forEachTeam } from "../types/group-key.js";

type FileOf = (node: KrsNode | OrgNode) => string | undefined;

/**
 * Each node's declaring file, keyed by the full path it sits at in the merged
 * tree (`nodePathRefId`). Covers what the index always has: every node under
 * a system, and the top-level services and clients themselves. First wins per
 * path; a node mounted into two systems is filed under both paths.
 */
export function buildNodeFileIndexByPath(merged: KrsFile, fileOf: FileOf): Map<string, string> {
  const { index, file } = fileIndex(fileOf);
  const walk = (node: KrsNode, path: readonly string[]): void => {
    file(path, node);
    for (const child of node.children) walk(child, [...path, child.id]);
  };
  for (const system of merged.systems) walk(system, [system.id]);
  for (const node of [...merged.services, ...merged.clients]) file([node.id], node);
  return index;
}

/** {@link buildNodeFileIndexByPath} for teams and members, whose paths start with their organization. */
export function buildOrgFileIndexByPath(merged: KrsFile, fileOf: FileOf): Map<string, string> {
  const { index, file } = fileIndex(fileOf);
  forEachTeam(merged.organizations, (team, path) => {
    file(path, team);
    for (const child of team.children) {
      if (child.kind === "member") file([...path, child.id], child);
    }
  });
  return index;
}

function fileIndex(fileOf: FileOf) {
  const index = new Map<string, string>();
  const file = (path: readonly string[], node: KrsNode | OrgNode): void => {
    const declared = fileOf(node);
    const key = nodePathRefId(path);
    if (declared !== undefined && !index.has(key)) index.set(key, declared);
  };
  return { index, file };
}
