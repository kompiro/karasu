import type { Disposable, FileSystemProvider, FsEvent } from "@karasu-tools/core";

/** A write by another tab. `movedTo` is set when the item was removed as the end of a rename. */
export interface OutsideEvent extends FsEvent {
  movedTo?: string;
}

/**
 * What the app needs from a store that other tabs write to as well (#4478). Their
 * writes do not come through `watch`: what listens there takes an event for a
 * write of its own tab, and lets it replace the editor's buffer (TPL-1535).
 */
export interface TabStore {
  watchOutside(rootPath: string, callback: (event: OutsideEvent) => void): Disposable;
  /** The end of a rename: removes `from`, and tells the other tabs that it is `to` now. */
  deleteMoved(from: string, to: string): Promise<void>;
}

export function isTabStore(fs: FileSystemProvider): fs is FileSystemProvider & TabStore {
  return "watchOutside" in fs;
}
