import type { FileSystemProvider, DirEntry } from "@karasu-tools/core";
import type { FileTreeNode } from "../components/file-tree/types.js";
import { pathAfterMove } from "./path-scope.js";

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

/**
 * Copies the file or folder `from` to `to` for a rename. The copy may read a
 * file before a save of it ends (#4082), so each file saved below `from`
 * meanwhile is copied once more, after `moveEditor`: it moves the editor to
 * `to`, so that no further save below `from` begins, and waits for those under
 * way. It resolves to the path below `to` it has saved itself, if any, which is
 * newer than what is below `from`. A file deleted below `from` is deleted below
 * `to` as well.
 *
 * Leaves nothing at `to` when the copy fails, so that the same name can be tried
 * again. `to` must not exist.
 */
export async function copyForRename(
  fs: FileSystemProvider,
  from: string,
  to: string,
  kind: "file" | "directory",
  moveEditor: () => Promise<string | null>,
): Promise<void> {
  const saved = new Set<string>();
  const deleted = new Set<string>();
  const watching = fs.watch?.(from, ({ type, path }) => {
    const [now, before] = type === "delete" ? [deleted, saved] : [saved, deleted];
    before.delete(path);
    now.add(path);
  });
  const copyFile = async (path: string) =>
    fs.writeFile(pathAfterMove(path, from, to), await fs.readFile(path));
  try {
    try {
      await (kind === "file" ? copyFile(from) : copyDirRecursive(fs, from, to));
    } catch (err) {
      await fs.delete(to).catch(() => {});
      throw err;
    }
    const savedByEditor = await moveEditor();
    for (const path of deleted) {
      const copied = pathAfterMove(path, from, to);
      if (await fs.exists(copied)) await fs.delete(copied);
    }
    for (const path of saved) {
      if (pathAfterMove(path, from, to) !== savedByEditor) await copyFile(path);
    }
  } finally {
    watching?.dispose();
  }
}
