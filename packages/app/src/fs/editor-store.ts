import type { FileSystemProvider } from "@karasu-tools/core";

/** `conflict` is what the disk has: neither the content known here nor the one to save. */
export type SaveResult = "saved" | { conflict: string };

/**
 * What the editor needs from a store that another tab can write to as well (#4075).
 * Per file it keeps the content the buffer was last in step with: what the editor
 * last showed from the disk, or saved. Reading a file does not count, as the
 * diagram's compile reads the same file, and the change it read may not be in the
 * editor.
 */
export interface EditorStore {
  /** The content kept for `path`; `undefined` when the editor has not had the file. */
  contentInStep(path: string): string | undefined;
  /** The editor shows `content`, which came from the disk. */
  setInStep(path: string, content: string): void;
  /** The file or folder `from` is `to` now. */
  moveInStep(from: string, to: string): void;
  /**
   * As `moveInStep`, after another tab renamed it: the saves asked for below `from`
   * that have not begun to write go to `to`, before any asked for from here on (#4478).
   */
  followMove(from: string, to: string): void;
  /**
   * Writes `content` unless the file changed since: the disk is compared with
   * `expected`, by default the content kept. A missing file is created. Rejects
   * when the file is there and cannot be read, or the write fails.
   */
  save(path: string, content: string, expected?: string): Promise<SaveResult>;
  /**
   * For an answer that takes the outside content `shown`: `unchanged` when the disk
   * still has it, and nothing is written. A file that is gone gets `mine` back.
   */
  takeOutside(path: string, shown: string, mine: string): Promise<SaveResult | "unchanged">;
}

export function isEditorStore(fs: FileSystemProvider): fs is FileSystemProvider & EditorStore {
  return "takeOutside" in fs;
}
