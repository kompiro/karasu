import { useState, useEffect, useCallback, useRef } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import { FileTreeView } from "./file-tree/FileTreeView.js";
import { loadTree } from "../utils/file-tree-fs.js";
import { updateNode } from "../utils/file-tree-tree.js";
import { isAtOrBelow, pathAfterMove } from "../utils/path-scope.js";
import { useFileTreeOps, type FileRenamedHandler } from "../hooks/useFileTreeOps.js";
import { useLatestRef } from "../hooks/useLatestRef.js";
import { useTranslation } from "../i18n/index.js";
import { errorDetail } from "../utils/error-detail.js";
import type { ContextMenuAction } from "./file-tree/ContextMenu.js";
import type {
  ContextMenuState,
  FileTreeNode,
  InlineInputState,
  NameRefusal,
} from "./file-tree/types.js";

interface FileTreeProps {
  rootPath: string;
  fs: FileSystemProvider;
  currentFilePath: string | null;
  onSelectFile: (path: string) => void;
  onFileCreated?: (path: string) => void;
  onFileDeleted?: (path: string) => void;
  /** See `useFileTreeOps`. */
  onFileRenamed?: FileRenamedHandler;
  onFileRenameStart?: (newPath: string, copied: Promise<void>) => void;
  /** See `useFileTreeOps`. */
  settleSaves?: () => Promise<void>;
  /** Surface a failed create, rename or delete to the user (banner / toast). */
  reportError: (message: string) => void;
  /**
   * Triggered when the user picks "Compare with current" on a `.krs` file (Issue #650).
   * The path is the file to compare against the currently open file.
   */
  onCompareWithCurrent?: (path: string) => void;
  /** Triggered when the user picks "Snapshot now" on a `.krs` file (Issue #740). */
  onSnapshotNow?: (path: string) => void;
  /** Triggered when the user picks "Compare with snapshot…" on a `.krs` file (Issue #740). */
  onCompareWithSnapshot?: (path: string) => void;
  /**
   * Triggered when the user clicks the "⇄ Paste" header button (Issue #739).
   * The parent is responsible for showing a paste dialog and wiring the result
   * back to the diff viewer.
   */
  onCompareWithPaste?: () => void;
}

export function FileTree({
  rootPath,
  fs,
  currentFilePath,
  onSelectFile,
  onFileCreated,
  onFileDeleted,
  onFileRenamed,
  onFileRenameStart,
  settleSaves,
  reportError,
  onCompareWithCurrent,
  onSnapshotNow,
  onCompareWithSnapshot,
  onCompareWithPaste,
}: FileTreeProps) {
  const { t } = useTranslation();
  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [inlineInput, setInlineInput] = useState<InlineInputState | null>(null);
  const inlineInputCount = useRef(0);
  const openInlineInput = useCallback((input: Omit<InlineInputState, "id">) => {
    setInlineInput({ ...input, id: ++inlineInputCount.current });
  }, []);
  const closeInlineInput = useCallback(() => setInlineInput(null), []);

  // The open folders, which every reload reads and shows open again (#4084). A
  // ref, replaced and never mutated, so that a load sees the set it started
  // with and the next load sees the visitor's last click.
  const expandedRef = useRef<ReadonlySet<string>>(new Set());
  const updateExpanded = useCallback((update: (paths: string[]) => string[]) => {
    expandedRef.current = new Set(update([...expandedRef.current]));
  }, []);

  // Only the latest load lands: an earlier one that resolves later would bring
  // back a folder closed meanwhile. An operation that ends after the visitor
  // left its project still reloads the root it started on: that one is no load.
  const latestLoad = useRef(0);
  const rootPathRef = useLatestRef(rootPath);
  const reload = useCallback(async () => {
    if (rootPathRef.current !== rootPath) return;
    const load = ++latestLoad.current;
    const nodes = await loadTree(rootPath, fs, expandedRef.current);
    if (load === latestLoad.current) setTree(nodes);
  }, [rootPathRef, rootPath, fs]);

  useEffect(() => {
    expandedRef.current = new Set();
    void reload();
    return () => {
      // A counter, not a node: the load to drop is whichever is the latest by now.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      latestLoad.current++;
    };
  }, [reload]);

  // Subscribe to fs change events so writes that bypass `useFileTreeOps`
  // (GUI style bootstrap, AI translate output, snapshot writes, …) still
  // refresh the sidebar. The wrapping `ObservableFileSystemProvider` filters
  // events to descendants of `rootPath`, so any descendant create/change/delete
  // triggers a full reload.
  useEffect(() => {
    const disposable = fs.watch?.(rootPath, () => {
      reload();
    });
    return () => disposable?.dispose();
  }, [fs, rootPath, reload]);

  // Close the context menu on outside click or Escape.
  useEffect(() => {
    if (!contextMenu) return;
    const handleClick = () => setContextMenu(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    document.addEventListener("click", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("click", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [contextMenu]);

  const toggleDir = useCallback(
    (node: FileTreeNode) => {
      if (node.kind !== "directory") return;
      if (node.expanded) {
        // The folders below close with it, as they are not shown any more.
        updateExpanded((paths) => paths.filter((path) => !isAtOrBelow(path, node.path)));
        setTree((prev) => updateNode(prev, node.path, { expanded: false }));
      } else {
        updateExpanded((paths) => [...paths, node.path]);
      }
      void reload();
    },
    [reload, updateExpanded],
  );

  // Paths on their way out, with the new path of a renamed one. The tree shows
  // them until it is read again, and a file opened there would be left on a path
  // that goes away: it opens on its new path, or not at all.
  const leavingRef = useRef(new Map<string, string | null>());
  const handleSelectFile = useCallback(
    (path: string) => {
      for (const [from, to] of leavingRef.current) {
        if (!isAtOrBelow(path, from)) continue;
        if (to !== null) onSelectFile(pathAfterMove(path, from, to));
        return;
      }
      onSelectFile(path);
    },
    [onSelectFile],
  );

  const handleFileRenamed = useCallback(
    (oldPath: string, newPath: string) => {
      leavingRef.current.set(oldPath, newPath);
      updateExpanded((paths) => paths.map((path) => pathAfterMove(path, oldPath, newPath)));
      return onFileRenamed?.(oldPath, newPath);
    },
    [updateExpanded, onFileRenamed],
  );

  const handleFileDeleted = useCallback(
    (path: string) => {
      leavingRef.current.set(path, null);
      updateExpanded((paths) => paths.filter((open) => !isAtOrBelow(open, path)));
      onFileDeleted?.(path);
    },
    [updateExpanded, onFileDeleted],
  );

  const { createFile, createDir, renameItem, deleteItem } = useFileTreeOps({
    fs,
    reload,
    onFileCreated,
    onFileDeleted: handleFileDeleted,
    onFileRenamed: handleFileRenamed,
    onFileRenameStart,
    settleSaves,
  });

  const handleContextMenu = useCallback((e: React.MouseEvent, node: FileTreeNode) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, node });
  }, []);

  const handleContentContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        node: { name: "", path: rootPath, kind: "directory" },
      });
    },
    [rootPath],
  );

  const handleInlineConfirm = useCallback(
    async (value: string) => {
      if (!inlineInput || !value.trim()) {
        setInlineInput(null);
        return;
      }
      const { id, mode, kind, parentPath, targetPath, initialValue } = inlineInput;
      let refusal: NameRefusal | null = null;
      try {
        if (mode === "create") {
          refusal = await (kind === "file" ? createFile : createDir)(parentPath, value);
        } else if (targetPath) {
          refusal = await renameItem(targetPath, value, kind);
        }
      } catch (err) {
        const params = { name: initialValue ?? value.trim(), detail: errorDetail(err) };
        reportError(t(`fileTree.error.${mode}`, params));
        // What a failed operation leaves behind takes its name, so it must show.
        void reload();
      } finally {
        if (targetPath) leavingRef.current.delete(targetPath);
        // Also when the store failed: a submitted input takes no other name, so
        // it would stay in the tree. The visitor may have closed it meanwhile,
        // or opened another one: that click blurs, and so submits, this one.
        setInlineInput((open) => {
          if (open?.id !== id) return open;
          if (!refusal) return null;
          return { ...open, refusal: { ...refusal, attempt: (open.refusal?.attempt ?? 0) + 1 } };
        });
      }
    },
    [inlineInput, createFile, createDir, renameItem, reload, reportError, t],
  );

  const handleMenuAction = useCallback(
    (action: ContextMenuAction) => {
      if (!contextMenu) return;
      const { node } = contextMenu;
      setContextMenu(null);

      switch (action) {
        case "new-file":
        case "new-dir":
          // The input is drawn inside the folder, so a closed one opens first.
          if (node.path !== rootPath && !node.expanded) toggleDir(node);
          openInlineInput({
            parentPath: node.path,
            kind: action === "new-file" ? "file" : "directory",
            mode: "create",
          });
          break;
        case "rename":
          openInlineInput({
            parentPath: node.path.substring(0, node.path.lastIndexOf("/")),
            kind: node.kind,
            mode: "rename",
            initialValue: node.name,
            targetPath: node.path,
          });
          break;
        case "delete":
          deleteItem(node.path)
            .catch((err: unknown) => {
              const params = { name: node.name, detail: errorDetail(err) };
              reportError(t("fileTree.error.delete", params));
              void reload();
            })
            .finally(() => leavingRef.current.delete(node.path));
          break;
        case "compare-with-current":
          if (onCompareWithCurrent) onCompareWithCurrent(node.path);
          break;
        case "snapshot-now":
          if (onSnapshotNow) onSnapshotNow(node.path);
          break;
        case "compare-with-snapshot":
          if (onCompareWithSnapshot) onCompareWithSnapshot(node.path);
          break;
      }
    },
    [
      contextMenu,
      rootPath,
      toggleDir,
      openInlineInput,
      deleteItem,
      reload,
      reportError,
      t,
      onCompareWithCurrent,
      onSnapshotNow,
      onCompareWithSnapshot,
    ],
  );

  const canCompareContextNode = !!(
    contextMenu &&
    onCompareWithCurrent &&
    currentFilePath &&
    contextMenu.node.kind === "file" &&
    contextMenu.node.name.endsWith(".krs") &&
    contextMenu.node.path !== currentFilePath
  );

  const canSnapshotContextNode = !!(
    contextMenu &&
    (onSnapshotNow || onCompareWithSnapshot) &&
    contextMenu.node.kind === "file" &&
    contextMenu.node.name.endsWith(".krs")
  );

  const handleNewFile = useCallback(() => {
    openInlineInput({ parentPath: rootPath, kind: "file", mode: "create" });
  }, [rootPath, openInlineInput]);

  const handleNewDir = useCallback(() => {
    openInlineInput({ parentPath: rootPath, kind: "directory", mode: "create" });
  }, [rootPath, openInlineInput]);

  return (
    <FileTreeView
      rootPath={rootPath}
      tree={tree}
      currentFilePath={currentFilePath}
      inlineInput={inlineInput}
      contextMenu={contextMenu}
      onSelectFile={handleSelectFile}
      onToggleDir={toggleDir}
      onContextMenu={handleContextMenu}
      onContentContextMenu={handleContentContextMenu}
      onMenuAction={handleMenuAction}
      onInlineConfirm={handleInlineConfirm}
      onInlineCancel={closeInlineInput}
      onNewFile={handleNewFile}
      onNewDir={handleNewDir}
      canCompareContextNode={canCompareContextNode}
      canSnapshotContextNode={canSnapshotContextNode}
      onCompareWithPaste={onCompareWithPaste}
    />
  );
}
