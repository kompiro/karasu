import { useState, useEffect, useCallback, useRef } from "react";
import type { FileSystemProvider } from "@karasu-tools/core";
import { FileTreeView } from "./file-tree/FileTreeView.js";
import { loadDir } from "../utils/file-tree-fs.js";
import { updateNode } from "../utils/file-tree-tree.js";
import { useFileTreeOps } from "../hooks/useFileTreeOps.js";
import type { ContextMenuAction } from "./file-tree/ContextMenu.js";
import type {
  ContextMenuState,
  FileTreeNode,
  InlineInputState,
  NameTaken,
} from "./file-tree/types.js";

interface FileTreeProps {
  rootPath: string;
  fs: FileSystemProvider;
  currentFilePath: string | null;
  onSelectFile: (path: string) => void;
  onFileCreated?: (path: string) => void;
  onFileDeleted?: (path: string) => void;
  onFileRenamed?: (oldPath: string, newPath: string) => void;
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
  onCompareWithCurrent,
  onSnapshotNow,
  onCompareWithSnapshot,
  onCompareWithPaste,
}: FileTreeProps) {
  const [tree, setTree] = useState<FileTreeNode[]>([]);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [inlineInput, setInlineInput] = useState<InlineInputState | null>(null);
  const inlineInputCount = useRef(0);
  const openInlineInput = useCallback((input: Omit<InlineInputState, "id">) => {
    setInlineInput({ ...input, id: ++inlineInputCount.current });
  }, []);
  const closeInlineInput = useCallback(() => setInlineInput(null), []);

  const reload = useCallback(async () => {
    const nodes = await loadDir(rootPath, fs);
    setTree(nodes);
  }, [rootPath, fs]);

  // Loaded inside an async continuation with a cancellation guard rather than
  // by calling `reload()` straight from the effect body. Two things follow:
  // the setState is no longer synchronous with the effect, and a second
  // `rootPath` change can no longer be overtaken by the first load resolving
  // later and writing a tree for the directory we already left.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const nodes = await loadDir(rootPath, fs);
      if (!cancelled) setTree(nodes);
    })();
    return () => {
      cancelled = true;
    };
  }, [rootPath, fs]);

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
    async (node: FileTreeNode) => {
      if (node.kind !== "directory") return;
      if (node.expanded && node.children) {
        setTree((prev) => updateNode(prev, node.path, { expanded: false }));
      } else {
        const children = await loadDir(node.path, fs);
        setTree((prev) => updateNode(prev, node.path, { expanded: true, children }));
      }
    },
    [fs],
  );

  const { createFile, createDir, renameItem, deleteItem } = useFileTreeOps({
    fs,
    reload,
    onFileCreated,
    onFileDeleted,
    onFileRenamed,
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
      const { id, mode, kind, parentPath, targetPath } = inlineInput;
      let refusal: NameTaken | null = null;
      try {
        if (mode === "create") {
          refusal = await (kind === "file" ? createFile : createDir)(parentPath, value);
        } else if (targetPath) {
          refusal = await renameItem(targetPath, value, kind);
        }
      } finally {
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
    [inlineInput, createFile, createDir, renameItem],
  );

  const handleMenuAction = useCallback(
    (action: ContextMenuAction) => {
      if (!contextMenu) return;
      const { node } = contextMenu;
      setContextMenu(null);

      switch (action) {
        case "new-file":
          openInlineInput({ parentPath: node.path, kind: "file", mode: "create" });
          break;
        case "new-dir":
          openInlineInput({ parentPath: node.path, kind: "directory", mode: "create" });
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
          void deleteItem(node.path);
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
      openInlineInput,
      deleteItem,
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
      onSelectFile={onSelectFile}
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
