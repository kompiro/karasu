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
 * (#4081). Used by rename when the target is a directory. `onCopied` is told of each
 * file, and of each folder with `null`.
 */
export async function copyDirRecursive(
  fs: FileSystemProvider,
  srcPath: string,
  destPath: string,
  onCopied?: (path: string, content: string | null) => void,
): Promise<void> {
  await fs.mkdir(destPath);
  onCopied?.(destPath, null);
  const entries = await fs.readDir(srcPath);
  for (const entry of entries) {
    const srcChild = `${srcPath}/${entry.name}`;
    const destChild = `${destPath}/${entry.name}`;
    if (entry.kind === "file") {
      const content = await fs.readFile(srcChild);
      await fs.writeFile(destChild, content);
      onCopied?.(destChild, content);
    } else {
      await copyDirRecursive(fs, srcChild, destChild, onCopied);
    }
  }
}

/** The open file, which the editor saved at its new path during a rename. */
export interface SavedByEditor {
  path: string;
  /** What the editor and the disk last agreed on at the old path. */
  inStep: string | undefined;
}

/** `file` was changed during a rename under both names, so one would replace the other. */
export class RenameConflictError extends Error {
  constructor(readonly file: string) {
    super(`"${file}" was changed under both names during the rename`);
    this.name = "RenameConflictError";
  }
}

/** `undefined` for a file that is not there. One that may be, and cannot be read, throws. */
async function readOrGone(fs: FileSystemProvider, path: string): Promise<string | undefined> {
  try {
    return await fs.readFile(path);
  } catch (err) {
    if (await fs.exists(path)) throw err;
    return undefined;
  }
}

/** The files and folders below `dir`, folders first. Nothing when it is not there. */
async function listBelow(fs: FileSystemProvider, dir: string): Promise<DirEntry[]> {
  let entries: DirEntry[];
  try {
    entries = await fs.readDir(dir);
  } catch (err) {
    if (await fs.exists(dir)) throw err;
    return [];
  }
  const below: DirEntry[] = [];
  for (const { name, kind } of entries) {
    const path = `${dir}/${name}`;
    below.push({ name: path, kind });
    if (kind === "directory") below.push(...(await listBelow(fs, path)));
  }
  return below;
}

/**
 * Brings the copy at `to` up to date with `from`, right before `from` is removed.
 * This tab and others may have written to either since `copied` was read, and the
 * others need not have told of it, so both are read again and compared with it (#4478).
 *
 * A file changed under one name only ends up so. One changed under both throws
 * `RenameConflictError`, before anything is written.
 */
async function catchUp(
  fs: FileSystemProvider,
  from: string,
  to: string,
  kind: "file" | "directory",
  copied: ReadonlyMap<string, string>,
  copiedDirs: ReadonlySet<string>,
  savedByEditor: SavedByEditor | null,
): Promise<void> {
  const oldEntries: DirEntry[] =
    kind === "file" ? [{ name: from, kind }] : await listBelow(fs, from);
  const newPathOf = (path: string) => pathAfterMove(path, from, to);
  const oldFiles = oldEntries.filter((entry) => entry.kind === "file").map(({ name }) => name);
  const files = new Set([...copied.keys(), ...oldFiles.map(newPathOf)]);

  const writes: Array<{ path: string; content: string | undefined }> = [];
  for (const path of files) {
    const before = copied.get(path);
    const now = await readOrGone(fs, pathAfterMove(path, to, from));
    // The editor's save has what was at the old path when both last agreed.
    const isEditors = savedByEditor?.path === path;
    if (now === (isEditors ? (savedByEditor.inStep ?? before) : before)) continue;
    const there = await readOrGone(fs, path);
    if (there === now) continue;
    // It is an edit at the new path also when it took back what was typed.
    if (there === before && !isEditors) writes.push({ path, content: now });
    else if (now !== undefined) {
      const root = kind === "file" ? to.slice(0, to.lastIndexOf("/")) : to;
      throw new RenameConflictError(path.slice(root.length + 1));
    }
  }

  for (const { path, content } of writes) {
    if (content === undefined) await fs.delete(path);
    else await fs.writeFile(path, content);
  }
  if (kind === "file") return;
  const oldDirs = new Set(
    oldEntries.filter((entry) => entry.kind === "directory").map((entry) => newPathOf(entry.name)),
  );
  // One that was copied, and is not there any more, was deleted there.
  for (const dir of oldDirs) {
    if (!copiedDirs.has(dir) && !(await fs.exists(dir))) await fs.mkdir(dir);
  }
  // Folders deleted below `from`, the innermost first. One in use at `to` stays.
  if (await fs.exists(from)) oldDirs.add(to);
  for (const dir of [...copiedDirs].reverse()) {
    if (oldDirs.has(dir) || !(await fs.exists(dir))) continue;
    if ((await fs.readDir(dir)).length === 0) await fs.delete(dir);
  }
}

/**
 * Copies the file or folder `from` to `to` for a rename. The copy may read a file
 * before a save of it ends (#4082), and the visitor can go on in the time it takes.
 * So `moveEditor` moves the editor to `to`, so that no further save of this tab
 * below `from` begins, and waits for those under way. It is given what was copied to
 * each path, and resolves to the file below `to` it has saved itself, if any. What
 * changed since, also from another tab, is then brought over (`catchUp`).
 *
 * Leaves nothing at `to` when the copy fails, so that the same name can be tried
 * again. `to` must not exist.
 */
export async function copyForRename(
  fs: FileSystemProvider,
  from: string,
  to: string,
  kind: "file" | "directory",
  moveEditor: (copied: ReadonlyMap<string, string>) => Promise<SavedByEditor | null>,
): Promise<void> {
  const copied = new Map<string, string>();
  const copiedDirs = new Set<string>();
  try {
    if (kind === "file") {
      const content = await fs.readFile(from);
      await fs.writeFile(to, content);
      copied.set(to, content);
    } else {
      await copyDirRecursive(fs, from, to, (path, content) => {
        if (content === null) copiedDirs.add(path);
        else copied.set(path, content);
      });
    }
  } catch (err) {
    await fs.delete(to).catch(() => {});
    throw err;
  }
  const savedByEditor = await moveEditor(copied);
  await catchUp(fs, from, to, kind, copied, copiedDirs, savedByEditor);
}
