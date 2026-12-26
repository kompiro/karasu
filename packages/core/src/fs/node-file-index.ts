import { nodePathRefId } from "../parser/node-path.js";
import type { KrsFile, KrsNode, OrgNode } from "../types/ast.js";
import { forEachTeam } from "../types/group-key.js";
import { walkModelNodes } from "../view/declared-node.js";

type FileOf = (node: KrsNode | OrgNode) => string | undefined;

/**
 * Each node's declaring file, keyed by the full path it sits at in the merged
 * tree (`nodePathRefId`): every logical node, under a system or at the top
 * level. First wins per path; a node mounted into two systems is filed under
 * both paths.
 */
export function buildNodeFileIndexByPath(merged: KrsFile, fileOf: FileOf): Map<string, string> {
  const { index, file } = fileIndex(fileOf);
  for (const { node, path } of walkModelNodes(merged)) file(path, node);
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

/** The two lookups of a node's defining file that a compile hands on. */
export interface NodeFileIndexes {
  nodeFileIndex: Map<string, string>;
  nodeFileIndexByPath: Map<string, string>;
}

/** For a source with no path of its own, whose nodes come from no named file. */
export function emptyNodeFileIndexes(): NodeFileIndexes {
  return { nodeFileIndex: new Map(), nodeFileIndexByPath: new Map() };
}
