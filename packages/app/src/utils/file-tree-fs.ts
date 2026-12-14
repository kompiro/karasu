import type { FileSystemProvider, DirEntry } from "@karasu-tools/core";
import type { FileTreeNode } from "../components/file-tree/types.js";

/**
 * Reads a single directory level and returns collapsed (unexpanded) nodes.
 * Returns [] on read failure (path missing, permission error, etc.).
 *
 * Hides dot-prefixed entries: `.snapshots/` (Issue #740), `.karasu-paste-compare.krs`
 * (Issue #739), and any other hidden state the app may put inside a project tree.
 */
export async function loadDir(dirPath: string, fs: FileSystemProvider): Promise<FileTreeNode[]> {
  try {
    const entries = await fs.readDir(dirPath);
    return entries
      .filter((entry: DirEntry) => !entry.name.startsWith("."))
      .map((entry: DirEntry) => ({
        name: entry.name,
        path: `${dirPath}/${entry.name}`,
        kind: entry.kind,
        expanded: false,
      }));
  } catch {
    return [];
  }
}

/**
 * Reads `dirPath` and, below it, every folder in `expanded`, whose nodes come
 * back open. A folder in `expanded` that is not there is skipped.
 */
export async function loadTree(
  dirPath: string,
  fs: FileSystemProvider,
  expanded: ReadonlySet<string>,
): Promise<FileTreeNode[]> {
  const nodes = await loadDir(dirPath, fs);
  return Promise.all(
    nodes.map(async (node) =>
      node.kind === "directory" && expanded.has(node.path)
        ? { ...node, expanded: true, children: await loadTree(node.path, fs, expanded) }
        : node,
    ),
  );
}

/**
 * Copies `srcPath` to `destPath` recursively. `destPath` must not already exist,
 * nor be inside `srcPath`: the copy would list its own output and never end
 * (#4081). Used by rename when the target is a directory.
 */
export async function copyDirRecursive(
  fs: FileSystemProvider,
  srcPath: string,
  destPath: string,
): Promise<void> {
  await fs.mkdir(destPath);
  const entries = await fs.readDir(srcPath);
  for (const entry of entries) {
    const srcChild = `${srcPath}/${entry.name}`;
    const destChild = `${destPath}/${entry.name}`;
    if (entry.kind === "file") {
      const content = await fs.readFile(srcChild);
      await fs.writeFile(destChild, content);
    } else {
      await copyDirRecursive(fs, srcChild, destChild);
    }
  }
}
