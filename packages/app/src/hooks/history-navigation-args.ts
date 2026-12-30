import type { Dispatch } from "react";
import type { AppAction, ActiveView } from "../state/app-reducer.js";
import type { FileSelectionStatus } from "./useFileSelection.js";

/** Where the path indexes stand relative to the open entry (#3598). */
type PathIndexState = "current" | "compiling" | "failed";

/**
 * `"compiling"` before a file is open too: its SELECT_FILE resets the view, so
 * nothing restored earlier would last, however early the compile lands (#3285).
 */
export function pathIndexStateOf(args: {
  currentFilePath: string | null;
  entryPath: string | null;
  compiledEntryPath: string | null;
  settledEntryPath: string | null;
}): PathIndexState {
  const { currentFilePath, entryPath, compiledEntryPath, settledEntryPath } = args;
  if (currentFilePath === null) return "compiling";
  if (compiledEntryPath === entryPath) return "current";
  return settledEntryPath === entryPath ? "failed" : "compiling";
}

/** What `useHistoryNavigation` takes. */
export interface UseHistoryNavigationArgs {
  activeView: ActiveView;
  /** `AppState.viewResets`: a new value on the same file means it was opened again. */
  viewResets?: number;
  /** Whether the app has settled which tab this opening shows (ADR-4289). */
  tabSettled?: boolean;
  /** `AppState.autoSwitches`: a new value means the app chose this tab, not the visitor. */
  autoSwitches?: number;
  viewPath: string[];
  currentFilePath: string | null;
  /** Maps a system-view hash's leaf id to its viewPath: the node-path index plus usecase levels (#4189). */
  nodePathIndex: Map<string, string[]>;
  /** Maps an org hash's `<id>`, in either form, to its team's viewPath (`buildOrgAnchorIndex`). */
  orgPathIndex?: Map<string, string[]>;
  dispatch: Dispatch<AppAction>;
  isOrgTreeView: boolean;
  setIsOrgTreeView: (v: boolean) => void;
  /** Entity sub-mode: system view drilled into a domain, showing its entity view. */
  isEntityView: boolean;
  setIsEntityView: (v: boolean) => void;
  highlightedNodeId: string | null;
  /**
   * Called when popstate (or initial-mount hash) requests a different file.
   * Implementations should read the file's content and dispatch SELECT_FILE,
   * and resolve to how the selection ended (#3598).
   * Optional — when omitted, file changes are not restored from the URL
   * (used by modes without per-file navigation, e.g. ServeMode/MemoryMode).
   * Issue #811.
   */
  onFileChange?: (path: string) => Promise<FileSelectionStatus>;
  /**
   * The open project's root. A hash naming a file outside it is not opened
   * on mount (#3598): it would open as an empty buffer no project owns.
   */
  fileRoot?: string | null;
  /**
   * Whether the path indexes come from the entry now open (#3598). They lag a
   * file switch until the debounced compile lands (`"compiling"`): a drill
   * resolved against the previous file's index would be dropped. A compile
   * that settles with errors keeps the previous index (`"failed"`). This is the
   * signal that the file has loaded: an index stays empty for a model with
   * nothing to drill into, so its size says nothing (#3285).
   */
  pathIndexState?: PathIndexState;
}

/** Whether the restoration names a file that is not the open one yet. */
export const awaitsOtherFile = (target: string | undefined, current: string | null) =>
  target !== undefined && target !== current;
