import { useCallback } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import { copyDirRecursive } from "../utils/file-tree-fs.js";

interface UseFileTreeOpsArgs {
  fs: FileSystemProvider;
  /** Called to re-read the tree from disk after any mutation. */
  reload: () => Promise<void>;
  onFileCreated?: (path: string) => void;
  onFileDeleted?: (path: string) => void;
  onFileRenamed?: (oldPath: string, newPath: string) => void;
  /**
   * Optional confirm hook for destructive ops. Defaults to `window.confirm`.
   * Exposed so tests can skip the dialog.
   */
  confirm?: (message: string) => boolean;
}

/** An op refused because the name is taken: nothing on disk changed. */
export interface NameTaken {
  /** The name as it would have been written, so with the `.krs` added to a bare name. */
  takenName: string;
}

interface UseFileTreeOpsResult {
  /** Each naming op resolves to `null`, or to the taken name it refused. */
  createFile: (parentPath: string, name: string) => Promise<NameTaken | null>;
  createDir: (parentPath: string, name: string) => Promise<NameTaken | null>;
  renameItem: (
    oldPath: string,
    newName: string,
    kind: "file" | "directory",
  ) => Promise<NameTaken | null>;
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
 * a word, so a taken name is refused before any of them (#4058).
 */
export function useFileTreeOps({
  fs,
  reload,
  onFileCreated,
  onFileDeleted,
  onFileRenamed,
  confirm = typeof window !== "undefined" ? window.confirm.bind(window) : () => true,
}: UseFileTreeOpsArgs): UseFileTreeOpsResult {
  const createFile = useCallback(
    async (parentPath: string, name: string) => {
      if (!name.trim()) return null;
      let fileName = name.trim();
      if (!fileName.endsWith(".krs") && !fileName.endsWith(".krs.style")) {
        fileName += ".krs";
      }
      const fullPath = `${parentPath}/${fileName}`;
      if (await fs.exists(fullPath)) return { takenName: fileName };
      await fs.writeFile(fullPath, "");
      await reload();
      onFileCreated?.(fullPath);
      return null;
    },
    [fs, reload, onFileCreated],
  );

  const createDir = useCallback(
    async (parentPath: string, name: string) => {
      const dirName = name.trim();
      if (!dirName) return null;
      const fullPath = `${parentPath}/${dirName}`;
      if (await fs.exists(fullPath)) return { takenName: dirName };
      await fs.mkdir(fullPath);
      await reload();
      return null;
    },
    [fs, reload],
  );

  const renameItem = useCallback(
    async (oldPath: string, newName: string, kind: "file" | "directory") => {
      const itemName = newName.trim();
      if (!itemName) return null;
      const parentPath = oldPath.substring(0, oldPath.lastIndexOf("/"));
      const newPath = `${parentPath}/${itemName}`;
      if (newPath === oldPath) return null;
      if (await fs.exists(newPath)) return { takenName: itemName };

      if (kind === "file") {
        const content = await fs.readFile(oldPath);
        await fs.writeFile(newPath, content);
        await fs.delete(oldPath);
      } else {
        await copyDirRecursive(fs, oldPath, newPath);
        await fs.delete(oldPath);
      }
      await reload();
      onFileRenamed?.(oldPath, newPath);
      return null;
    },
    [fs, reload, onFileRenamed],
  );

  const deleteItem = useCallback(
    async (path: string) => {
      if (!confirm(`Delete "${path.split("/").pop()}"?`)) return;
      await fs.delete(path);
      await reload();
      onFileDeleted?.(path);
    },
    [fs, reload, onFileDeleted, confirm],
  );

  return { createFile, createDir, renameItem, deleteItem };
}
