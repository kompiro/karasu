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

/** A create or rename refused because the name is taken: nothing on disk changed. */
export interface NameTaken {
  /** The name as it would have been written, so with the `.krs` added to a bare name. */
  takenName: string;
}

/** A rename refused because it would put the item inside itself (#4081): nothing on disk changed. */
interface MoveIntoItself {
  /** The current name of the item. */
  movedName: string;
}

export type NameRefusal = NameTaken | MoveIntoItself;

export type InlineInputRefusal = NameRefusal & {
  /** Counts the refusals of one input, so a repeated one is announced again. */
  attempt: number;
};

export interface InlineInputState {
  /** One per opening, so a new input never inherits the text or message of the last one. */
  id: number;
  parentPath: string;
  kind: "file" | "directory";
  mode: "create" | "rename";
  initialValue?: string;
  targetPath?: string;
  /** Set when the submitted name was refused. */
  refusal?: InlineInputRefusal;
}
