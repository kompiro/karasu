import type { NameTaken } from "../../hooks/useFileTreeOps.js";

export interface FileTreeNode {
  name: string;
  path: string;
  kind: "file" | "directory";
  children?: FileTreeNode[];
  expanded?: boolean;
}

export interface ContextMenuState {
  x: number;
  y: number;
  node: FileTreeNode;
}

export interface InlineInputState {
  /** One per opening, so a new input never inherits the text or message of the last one. */
  id: number;
  parentPath: string;
  kind: "file" | "directory";
  mode: "create" | "rename";
  initialValue?: string;
  targetPath?: string;
  /** Set when the submitted name was refused; a new object for every refusal. */
  refusal?: NameTaken;
}
