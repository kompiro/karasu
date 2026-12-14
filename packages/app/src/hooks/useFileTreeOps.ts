import { useCallback, useRef } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import type { NameRefusal, NameTaken } from "../components/file-tree/types.js";
import { SerialQueue } from "../fs/serial-queue.js";
import { copyDirRecursive } from "../utils/file-tree-fs.js";
import { isAtOrBelow } from "../utils/path-scope.js";

interface UseFileTreeOpsArgs {
  fs: FileSystemProvider;
  /** Called to re-read the tree from disk after any mutation. */
  reload: () => Promise<void>;
  onFileCreated?: (path: string) => void;
  /**
   * Called as soon as the item is gone from its path, before the tree is read
   * again: until the open file has moved off that path, a keystroke saves to it
   * and brings it back (#4082). The path may be a folder's.
   */
  onFileDeleted?: (path: string) => void;
  onFileRenamed?: (oldPath: string, newPath: string) => void;
  /** Called right before a rename starts to copy, which can take a while. */
  onFileRenameStart?: () => void;
  /**
   * Optional confirm hook for destructive ops. Defaults to `window.confirm`.
   * Exposed so tests can skip the dialog.
   */
  confirm?: (message: string) => boolean;
}

interface UseFileTreeOpsResult {
  /** Each naming op resolves to `null`, or to why it refused the name. */
  createFile: (parentPath: string, name: string) => Promise<NameTaken | null>;
  createDir: (parentPath: string, name: string) => Promise<NameTaken | null>;
  renameItem: (
    oldPath: string,
    newName: string,
    kind: "file" | "directory",
  ) => Promise<NameRefusal | null>;
  deleteItem: (path: string) => Promise<void>;
}

/**
 * File-system mutations used by the FileTree sidebar. Each op reloads the
 * tree on success and invokes the matching callback so the caller can react
 * (e.g. reselect a renamed file).
 *
 * `createFile` defaults bare names to `.krs`; `.krs.style` is also accepted.
 *
 * Creating and renaming never write over what is already there: the writes
 * below replace a file's content and merge a folder into another one without
 * a word, so a taken name is refused before any of them (#4058). The check and
 * the write it allows run as one task, so that another name cannot be taken in
 * between by an operation still under way.
 *
 * A name may contain `/`, which moves the item. A rename that would put the
 * item inside itself is refused too: copying a folder into itself never ends
 * (#4081).
 */
export function useFileTreeOps({
  fs,
  reload,
  onFileCreated,
  onFileDeleted,
  onFileRenamed,
  onFileRenameStart,
  confirm = typeof window !== "undefined" ? window.confirm.bind(window) : () => true,
}: UseFileTreeOpsArgs): UseFileTreeOpsResult {
  const namingRef = useRef(new SerialQueue());
  /** Runs `write` unless `path` exists, in which case `name` is refused. */
  const writeIfFree = useCallback(
    (path: string, name: string, write: () => Promise<void>): Promise<NameTaken | null> =>
      namingRef.current.run(async () => {
        if (await fs.exists(path)) return { takenName: name };
        await write();
        return null;
      }),
    [fs],
  );

  const createFile = useCallback(
    async (parentPath: string, name: string) => {
      if (!name.trim()) return null;
      let fileName = name.trim();
      if (!fileName.endsWith(".krs") && !fileName.endsWith(".krs.style")) {
        fileName += ".krs";
      }
      const fullPath = `${parentPath}/${fileName}`;
      const taken = await writeIfFree(fullPath, fileName, () => fs.writeFile(fullPath, ""));
      if (taken) return taken;
      await reload();
      onFileCreated?.(fullPath);
      return null;
    },
    [fs, writeIfFree, reload, onFileCreated],
  );

  const createDir = useCallback(
    async (parentPath: string, name: string) => {
      const dirName = name.trim();
      if (!dirName) return null;
      const fullPath = `${parentPath}/${dirName}`;
      const taken = await writeIfFree(fullPath, dirName, () => fs.mkdir(fullPath));
      if (taken) return taken;
      await reload();
      return null;
    },
    [fs, writeIfFree, reload],
  );

  const renameItem = useCallback(
    async (
      oldPath: string,
      newName: string,
      kind: "file" | "directory",
    ): Promise<NameRefusal | null> => {
      // `lib/` is `lib`: the paths handed to the callbacks are compared as text.
      const itemName = newName.trim().split("/").filter(Boolean).join("/");
      if (!itemName) return null;
      const parentPath = oldPath.substring(0, oldPath.lastIndexOf("/"));
      const newPath = `${parentPath}/${itemName}`;
      if (newPath === oldPath) return null;
      if (isAtOrBelow(newPath, oldPath)) {
        return { movedName: oldPath.slice(parentPath.length + 1) };
      }

      const taken = await writeIfFree(newPath, itemName, async () => {
        onFileRenameStart?.();
        if (kind === "file") {
          await fs.writeFile(newPath, await fs.readFile(oldPath));
        } else {
          await copyDirRecursive(fs, oldPath, newPath);
        }
        await fs.delete(oldPath);
        // In the task, so that the next rename starts after this one was told of.
        onFileRenamed?.(oldPath, newPath);
      });
      if (taken) return taken;
      await reload();
      return null;
    },
    [fs, writeIfFree, reload, onFileRenamed, onFileRenameStart],
  );

  const deleteItem = useCallback(
    async (path: string) => {
      if (!confirm(`Delete "${path.split("/").pop()}"?`)) return;
      await fs.delete(path);
      onFileDeleted?.(path);
      await reload();
    },
    [fs, reload, onFileDeleted, confirm],
  );

  return { createFile, createDir, renameItem, deleteItem };
}
