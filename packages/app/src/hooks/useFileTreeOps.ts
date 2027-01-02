import { useCallback, useRef } from "react";
import { normalizePath, type FileSystemProvider } from "@karasu-tools/core";
import type { NameRefusal, NameTaken } from "../components/file-tree/types.js";
import { SerialQueue } from "../fs/serial-queue.js";
import { isTabStore } from "../fs/tab-store.js";
import { copyForRename, type SavedByEditor } from "../utils/file-tree-fs.js";
import { isAtOrBelow } from "../utils/path-scope.js";

export type FileRenamedHandler = (
  oldPath: string,
  newPath: string,
  /** What was copied to each new path. */
  copied?: ReadonlyMap<string, string>,
) => void | Promise<SavedByEditor | null>;

interface UseFileTreeOpsArgs {
  fs: FileSystemProvider;
  /** Called to re-read the tree from disk after any mutation. */
  reload: () => Promise<void>;
  onFileCreated?: (path: string) => void;
  /**
   * Called right before the item is removed: while the editor is on that path, a
   * keystroke saves to it and can bring it back (#4082). The path may be a
   * folder's.
   */
  onFileDeleted?: (path: string) => void;
  /**
   * Called when the copy at `newPath` is complete and the item is still at
   * `oldPath` as well, which is removed later. Resolves to the file at or below
   * `newPath` that the caller has saved itself, if any (#4082).
   */
  onFileRenamed?: FileRenamedHandler;
  /**
   * Called when a rename starts: an edit made from here on may miss the copy, and
   * what was saved meanwhile is copied once more after `onFileRenamed`. `copied`
   * settles when that is done; a file read at `newPath` before may lack an edit
   * (#4057).
   */
  onFileRenameStart?: (newPath: string, copied: Promise<void>) => void;
  /**
   * Resolves once the editor's saves under way have ended. Asked before a path is
   * removed: a save that ends later is lost with it, or brings it back (#4082).
   */
  settleSaves?: () => Promise<void>;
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
 * `createFile` defaults bare names to `.krs`; `.krs.style` and `.svg` are also accepted.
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
  settleSaves,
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
      if (!/\.krs(\.style)?$/.test(fileName) && !/\.svg$/i.test(fileName)) {
        fileName += ".krs";
      }
      const fullPath = `${parentPath}/${fileName}`;
      const taken = await writeIfFree(fullPath, fileName, async () => {
        try {
          await fs.writeFile(fullPath, "");
        } catch (err) {
          // OPFS makes the entry before it writes, and the name would be taken.
          await fs.delete(fullPath).catch(() => {});
          throw err;
        }
      });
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
      // Normalized, or `./src/x` would pass as another place than `src`.
      if (isAtOrBelow(normalizePath(newPath), oldPath)) {
        return { movedName: oldPath.slice(parentPath.length + 1) };
      }

      const taken = await writeIfFree(newPath, itemName, async () => {
        const copy = async () => {
          await settleSaves?.();
          await copyForRename(fs, oldPath, newPath, kind, async (contents) => {
            const savedByEditor = await onFileRenamed?.(oldPath, newPath, contents);
            await settleSaves?.();
            return savedByEditor ?? null;
          });
        };
        const copied = copy();
        onFileRenameStart?.(newPath, copied);
        await copied;
        // Another tab may have deleted it meanwhile.
        if (!(await fs.exists(oldPath))) return;
        await (isTabStore(fs) ? fs.deleteMoved(oldPath, newPath) : fs.delete(oldPath));
      });
      if (taken) return taken;
      await reload();
      return null;
    },
    [fs, writeIfFree, reload, onFileRenamed, onFileRenameStart, settleSaves],
  );

  const deleteItem = useCallback(
    async (path: string) => {
      if (!confirm(`Delete "${path.split("/").pop()}"?`)) return;
      onFileDeleted?.(path);
      await settleSaves?.();
      await fs.delete(path);
      await reload();
    },
    [fs, reload, onFileDeleted, settleSaves, confirm],
  );

  return { createFile, createDir, renameItem, deleteItem };
}
