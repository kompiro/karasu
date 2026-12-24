import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch } from "react";
import type { AppAction, ActiveView, HighlightAttribute } from "../state/app-reducer.js";
import { buildHash, isSameHash, isSameTeamHash, parseHash, samePath } from "./history-hash.js";
import { useLatestRef } from "./useLatestRef.js";
import type { FileSelectionStatus } from "./useFileSelection.js";
import { registerDeepLinkRestore } from "../state/deep-link-restore.js";

/**
 * The attribute a `:<highlight>` restored from the hash is matched against
 * (#2818). The hash carries no id space of its own; on the deploy view the
 * suffix is what the deploy-jump button and a share link write, a node id,
 * which the deploy view marks on the container realizing it. Every other view
 * marks nodes directly.
 */
function hashHighlightAttribute(view: ActiveView): HighlightAttribute {
  return view === "deploy" ? "data-realized-node-id" : "data-node-id";
}

/** Where the path indexes stand relative to the open entry (#3598). */
export type PathIndexState = "current" | "compiling" | "failed";

// ─── Hook ────────────────────────────────────────────────────────────────────

export function useHistoryNavigation({
  activeView,
  viewPath,
  currentFilePath,
  nodePathIndex,
  orgPathIndex,
  dispatch,
  isOrgTreeView,
  setIsOrgTreeView,
  isEntityView,
  setIsEntityView,
  highlightedNodeId,
  onFileChange,
  fileRoot = null,
  pathIndexState = "current",
}: {
  activeView: ActiveView;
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
   * that settles with errors keeps the previous index (`"failed"`).
   */
  pathIndexState?: PathIndexState;
}): {
  navigateActiveView: (view: ActiveView) => void;
  navigateViewPath: (path: string[]) => void;
} {
  // Tracks the current activeView without causing stale closures in effects
  const activeViewRef = useLatestRef(activeView);

  // Stable ref for setIsOrgTreeView to avoid re-running mount-only effects
  const setIsOrgTreeViewRef = useLatestRef(setIsOrgTreeView);

  // Stable ref for setIsEntityView (same rationale as setIsOrgTreeView).
  const setIsEntityViewRef = useLatestRef(setIsEntityView);

  // When true, state changes are caused by popstate — skip pushing another history entry
  const isProgrammaticNavRef = useRef(false);

  // nodeId extracted from the initial hash, resolved once the relevant path index is ready
  const pendingNodeIdRef = useRef<string | null>(null);
  // activeView associated with the pending nodeId (determines which index to use)
  const pendingActiveViewRef = useRef<ActiveView>("system");
  // highlight extracted from the initial hash, re-applied once the model-derived
  // index is ready (Issue #1842). On a shared open, the project-seed effect's
  // SELECT_FILE → VIEW_RESET runs *after* effect ① and wipes the highlight it
  // dispatched on mount. This deferral mirrors the node re-resolution so the
  // selected node stays focus-highlighted.
  const pendingHighlightRef = useRef<string | null>(null);
  // The attribute that highlight is matched against (#2818), decided from the
  // hash's own view at parse time. Effect ② must not derive it from
  // `activeViewRef`: that ref lags a commit, and when the index is already
  // populated on mount effect ② runs in the same flush as effect ①'s
  // SET_ACTIVE_VIEW, so it would read the view being left, not the one the
  // hash names, and overwrite the attribute effect ① set.
  const pendingHighlightAttributeRef = useRef<HighlightAttribute>("data-node-id");
  // The non-system view the initial hash names, re-applied once the index is
  // ready (#3208). The seed's VIEW_RESET sets `activeView: "system"` after
  // effect ① restored the tab, the same wipe as the highlight above (TPL-1842:
  // every restored field needs the deferral, not only the node). `system` is
  // what the reset leaves, so it has nothing to restore.
  const pendingActiveViewRestoreRef = useRef<ActiveView | null>(null);
  // A cold boot on a deep link is one history entry (#3208, #3284). Until
  // every field the hash names has been re-applied and committed, the state
  // effect ③ sees is a pre-restore one: the mount's initial `system` root, the
  // seed's reset, or the commit right before effect ②'s dispatches land. Each
  // of those writes replaces the entry; pushing them left `#krs-system-root`
  // (and the reset tab) behind the deep link, so Back went through them.
  // Set on mount when the hash parses; cleared by effect ③ once nothing is
  // pending and the state holds the values in `restoreTargetRef`.
  const restoringDeepLinkRef = useRef(false);
  // The values effect ② dispatched, which the state must hold before the
  // restoration counts as committed. A field absent here is not waited on.
  // `filePath` is the file the hash names (#3598): a project switch opens
  // `index.krs` first, and a file that lands after the restoration ended was
  // pushed as a second entry.
  const restoreTargetRef = useRef<{
    activeView?: ActiveView;
    viewPath?: string[];
    highlightedNodeId?: string;
    filePath?: string;
  }>({});
  // The drill of a hash move that arrived before the open file's path index
  // (#4145), held until that file's compile settles. It is not part of the
  // cold-boot restoration above, which waits on an empty index for as long as
  // it takes: this one is applied or dropped the moment the compile settles.
  const pendingMoveRef = useRef<{
    nodeId: string | null;
    activeView: ActiveView;
    filePath: string | null;
    /**
     * Set on a move to an entry of another file (#4155): that file's
     * SELECT_FILE resets the view, so the tab and the highlight wait with the
     * drill until it lands. `from` is the file open when the move came, until
     * the move leaves it: going back to it later is the visitor's own move.
     */
    across?: { from?: string | null; highlightNodeId: string | null };
  } | null>(null);
  // Set while that move's drill is dispatched and not yet committed, to the
  // commit it was dispatched in: the next one, or a file switch, ends it.
  const movedFromRef = useRef<{ path: string[]; file: string | null } | null>(null);
  const viewPathRef = useLatestRef(viewPath);
  const orgPathIndexRef = useLatestRef(orgPathIndex);
  // What effect ③ would write for the state now, for a move whose file did
  // not open to put back in place of the entry it named (#4155).
  const stateHashRef = useLatestRef(
    buildHash(activeView, viewPath, {
      orgTree: isOrgTreeView,
      entityView: isEntityView,
      highlight: highlightedNodeId,
      file: currentFilePath,
    }),
  );
  // Set when the hash's file did not open, so effect ③ re-checks the
  // restoration without it even if no other state changes.
  const [fileWaitEnded, setFileWaitEnded] = useState(false);

  // The visitor's own navigation ends the restoration (#3598): what the hash
  // could not resolve yet (an empty buffer, a parse error) is dropped rather
  // than applied later over where they went, and their move is pushed.
  const endRestoreRef = useRef(() => {
    pendingActiveViewRestoreRef.current = null;
    pendingNodeIdRef.current = null;
    pendingHighlightRef.current = null;
    restoreTargetRef.current = {};
    restoringDeepLinkRef.current = false;
    pendingMoveRef.current = null;
    movedFromRef.current = null;
  });
  useEffect(() => registerDeepLinkRestore(() => endRestoreRef.current()), []);

  // Stable ref for onFileChange — referenced inside long-lived effects without re-running them.
  const onFileChangeRef = useLatestRef(onFileChange);

  // Tracks the latest currentFilePath without re-binding the popstate listener.
  const currentFilePathRef = useLatestRef(currentFilePath);

  // Tracks the *previous* currentFilePath so effect ③ can distinguish
  // user-initiated file switches (push) from project-switch initialization
  // (replace) and transient null states (skip). Issue #811.
  const prevFilePathRef = useRef<string | null>(currentFilePath);

  // ① Parse initial hash on mount and set pending resolution if needed
  useEffect(() => {
    const parsed = parseHash(location.hash);
    restoringDeepLinkRef.current = parsed !== null;
    if (!parsed) {
      history.replaceState(
        null,
        "",
        buildHash(activeView, viewPath, {
          orgTree: isOrgTreeView,
          entityView: isEntityView,
          file: currentFilePath,
        }),
      );
      return;
    }
    // Restore the open file from the hash if it differs (Issue #811).
    // The file load is async; downstream restoration (viewPath, etc.) still
    // proceeds with the parsed values — SELECT_FILE resets viewPath in the
    // reducer, but the deferred-resolution effect ② re-applies the parsed
    // nodeId once the path index is ready.
    const file = parsed.filePath;
    const inRoot = fileRoot === null || file?.startsWith(`${fileRoot}/`);
    if (file && inRoot && onFileChangeRef.current) {
      restoreTargetRef.current.filePath = file;
      // A selection of the same file made elsewhere joins this one (#3598).
      // Superseded means the visitor chose another file or project, which
      // ends the restoration before their file lands; a failed read only
      // stops the wait for the file.
      if (file !== currentFilePath) {
        void onFileChangeRef.current(file).then((status) => {
          if (status === "opened" || restoreTargetRef.current.filePath !== file) return;
          if (status === "superseded") {
            endRestoreRef.current();
            return;
          }
          delete restoreTargetRef.current.filePath;
          setFileWaitEnded(true);
        });
      }
    }
    // Stash the highlight for deferred re-application in effect ②. The immediate
    // dispatch below sets it on mount, but the seed's VIEW_RESET wipes it; the
    // pending ref restores it once the index is ready (Issue #1842).
    if (parsed.highlightNodeId !== null) {
      pendingHighlightRef.current = parsed.highlightNodeId;
      pendingHighlightAttributeRef.current = hashHighlightAttribute(parsed.activeView);
    }
    if (parsed.activeView !== "system") {
      pendingActiveViewRestoreRef.current = parsed.activeView;
    }
    // Restore activeView from hash if different (include highlightNodeId in the transition)
    if (parsed.activeView !== activeViewRef.current) {
      dispatch({
        type: "SET_ACTIVE_VIEW",
        activeView: parsed.activeView,
        highlightNodeId: parsed.highlightNodeId,
        highlightAttribute: hashHighlightAttribute(parsed.activeView),
      });
    } else if (parsed.highlightNodeId !== null) {
      dispatch({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: parsed.highlightNodeId,
        highlightAttribute: hashHighlightAttribute(parsed.activeView),
      });
    }
    // Restore org tree view mode
    if (parsed.isOrgTreeView) {
      setIsOrgTreeViewRef.current(true);
    }
    // Restore entity sub-mode
    if (parsed.isEntityView) {
      setIsEntityViewRef.current(true);
    }
    if (parsed.nodeId === null) {
      dispatch({ type: "SET_VIEW_PATH", path: [] });
    } else {
      pendingNodeIdRef.current = parsed.nodeId;
      pendingActiveViewRef.current = parsed.activeView;
      // Resolution is deferred to effect ② once the relevant path index is populated
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, []);

  // ② Re-apply the pending view, resolve pendingNodeId and re-apply the
  // pending highlight once the relevant path index is available.
  useEffect(() => {
    // Not before the hash's file is in, and its own index with it (#3598):
    // its SELECT_FILE resets the view and the drill, so values applied over
    // another file would not last, and the index lags the switch.
    const fileTarget = restoreTargetRef.current.filePath;
    if (fileTarget !== undefined && fileTarget !== currentFilePath) return;
    if (pathIndexState === "compiling") return;
    // A compile that settled with errors keeps the previous file's index: the
    // tab and the highlight still apply, and the drill, which only that stale
    // index could resolve, is dropped so the restoration can end.
    const compileFailed = pathIndexState === "failed";
    // Gate on a populated index: it derives from the seeded file content, so a
    // non-empty one proves the seed's SELECT_FILE (and its VIEW_RESET) has run.
    const indexReady =
      compileFailed ||
      (!!nodePathIndex && nodePathIndex.size > 0) ||
      (!!orgPathIndex && orgPathIndex.size > 0);

    // The view first (#3208): SET_ACTIVE_VIEW clears viewPath and the
    // highlight, so the node and highlight below must land after it, and an
    // org drill must resolve against the org index of the restored tab.
    if (pendingActiveViewRestoreRef.current !== null) {
      if (!indexReady) return;
      const view = pendingActiveViewRestoreRef.current;
      pendingActiveViewRestoreRef.current = null;
      restoreTargetRef.current.activeView = view;
      dispatch({
        type: "SET_ACTIVE_VIEW",
        activeView: view,
        highlightNodeId: pendingHighlightRef.current,
        highlightAttribute: pendingHighlightAttributeRef.current,
      });
    }

    const nodeId = pendingNodeIdRef.current;
    const isOrgPending = pendingActiveViewRef.current === "org";
    const index = isOrgPending ? orgPathIndex : nodePathIndex;

    if (nodeId !== null && compileFailed) {
      pendingNodeIdRef.current = null;
    } else if (nodeId !== null) {
      if (!index || index.size === 0) return;
      const resolvedPath = index.get(nodeId) ?? [];
      pendingNodeIdRef.current = null;
      restoreTargetRef.current.viewPath = resolvedPath;
      dispatch({ type: "SET_VIEW_PATH", path: resolvedPath });
    }

    // Re-apply the highlight wiped by the seed's VIEW_RESET (Issue #1842).
    // Gate on a populated index so this lands *after* the SELECT_FILE that
    // cleared it — the index derives from the seeded file content, so a
    // non-empty index proves the reset has already happened. This also covers
    // the highlight-only-at-root case (no pending node), which effect ① could
    // not defer on its own.
    if (pendingHighlightRef.current !== null) {
      if (!indexReady) return;
      const highlight = pendingHighlightRef.current;
      pendingHighlightRef.current = null;
      restoreTargetRef.current.highlightedNodeId = highlight;
      dispatch({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: highlight,
        highlightAttribute: pendingHighlightAttributeRef.current,
      });
    }
    // `fileWaitEnded` is a trigger, not a value this body reads: when the
    // hash's file fails to open, the wait for it ends and the restoration
    // has to run again without it.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [nodePathIndex, orgPathIndex, dispatch, currentFilePath, fileWaitEnded, pathIndexState]);

  // Resolve the drill of a hash move that came before the index (#4145).
  // Declared before effect ④, so it runs with a new index before the popstate
  // listener is bound to it: a move lands either there or here.
  // A move to another file waits for that file to open first (#4155).
  useEffect(() => {
    const move = pendingMoveRef.current;
    if (!move) return;
    const { across } = move;
    if (across && currentFilePath === across.from) return;
    if (across) across.from = undefined;
    const sameFile = move.filePath === currentFilePath;
    if (sameFile && pathIndexState === "compiling") return;
    pendingMoveRef.current = null;
    if (!sameFile) return;
    const index = move.activeView === "org" ? orgPathIndex : nodePathIndex;
    const found =
      move.nodeId === null || pathIndexState === "failed" ? undefined : index?.get(move.nodeId);
    if (!found?.length && !across) return;
    if (across) {
      dispatch({
        type: "SET_ACTIVE_VIEW",
        activeView: move.activeView,
        highlightNodeId: across.highlightNodeId,
        highlightAttribute: hashHighlightAttribute(move.activeView),
      });
    }
    // A new array even for the root, so effect ③ sees the commit it lands in.
    movedFromRef.current = { path: viewPathRef.current, file: currentFilePath };
    dispatch({ type: "SET_VIEW_PATH", path: found ? [...found] : [] });
  }, [nodePathIndex, orgPathIndex, pathIndexState, currentFilePath, dispatch, viewPathRef]);

  // ③ Sync state changes → hash (Issue #811)
  // Includes `currentFilePath` so file switches participate in browser
  // history. The push/replace/skip decision depends on the file transition:
  //
  //   non-null → null         skip      project switch transient (reducer
  //                                     resets currentFilePath; auto-select
  //                                     of index.krs follows)
  //   null     → non-null     replace   initial file load (mount or after
  //                                     project init) — must NOT push, or
  //                                     it wipes the forward stack
  //   non-null → non-null *   push      user-initiated file switch within
  //                                     the same project
  //
  // Without this, pressing Back across a project switch and then Forward
  // would not restore the project: the auto-`selectFile(index.krs)` after
  // SET_CURRENT_PROJECT triggers a pushState that clears forward history.
  useEffect(() => {
    // The entry a hash move made already names where it goes (#4145, #4155):
    // nothing is written over it until its drill commits in its file, and the
    // write for that commit replaces it, even if a later dispatch took the path.
    // `SELECT_FILE` leaves one shared `[]`, so a file switch ends it as well.
    const moved = movedFromRef.current;
    const moveLanded = !!moved && (viewPath !== moved.path || currentFilePath !== moved.file);
    if (moveLanded) movedFromRef.current = null;
    const moving = pendingMoveRef.current !== null || movedFromRef.current !== null;
    if (isProgrammaticNavRef.current) return;
    const prev = prevFilePathRef.current;

    // Project-switch transient — currentFilePath momentarily null. Don't
    // emit a hash entry; the next SELECT_FILE will replaceState.
    if (currentFilePath === null && prev !== null) {
      prevFilePathRef.current = null;
      return;
    }

    // The boot opens the hash's file first, so a move to any other file while
    // it is the target is the visitor's (#3598), whether or not it had opened.
    // The boot's own move, from no file to the hash's file, is not.
    const fileTarget = restoreTargetRef.current.filePath;
    if (
      restoringDeepLinkRef.current &&
      fileTarget !== undefined &&
      currentFilePath !== null &&
      currentFilePath !== prev &&
      currentFilePath !== fileTarget
    ) {
      endRestoreRef.current();
    }

    const newHash = buildHash(activeView, viewPath, {
      orgTree: isOrgTreeView,
      entityView: isEntityView,
      highlight: highlightedNodeId,
      file: currentFilePath,
    });
    if (!isSameHash(location.hash, newHash) && !moving) {
      const isInitialLoad = prev === null && currentFilePath !== null;
      const landedInFile = moveLanded && currentFilePath === moved?.file;
      // An older link to the team on screen (#4241) is respelled, not left behind.
      const respelled = isSameTeamHash(location.hash, newHash, orgPathIndexRef.current);
      if (isInitialLoad || restoringDeepLinkRef.current || landedInFile || respelled) {
        history.replaceState(null, "", newHash);
      } else {
        history.pushState(null, "", newHash);
      }
    }
    if (restoringDeepLinkRef.current) {
      // Effect ② runs before this one in the same commit, so a dispatch it
      // just made is not in this run's state yet: the targets are compared,
      // not only the pending refs, and the next commit's write is replaced
      // too. A target already equal to the state matches here and now.
      const target = restoreTargetRef.current;
      const pending =
        pendingActiveViewRestoreRef.current !== null ||
        pendingNodeIdRef.current !== null ||
        pendingHighlightRef.current !== null;
      const landed =
        (target.activeView === undefined || target.activeView === activeView) &&
        (target.viewPath === undefined || samePath(target.viewPath, viewPath)) &&
        (target.highlightedNodeId === undefined ||
          target.highlightedNodeId === highlightedNodeId) &&
        (target.filePath === undefined || target.filePath === currentFilePath);
      if (currentFilePath !== null && !pending && landed) {
        restoringDeepLinkRef.current = false;
        restoreTargetRef.current = {};
      }
    }
    prevFilePathRef.current = currentFilePath;
  }, [
    activeView,
    viewPath,
    isOrgTreeView,
    isEntityView,
    highlightedNodeId,
    currentFilePath,
    orgPathIndexRef,
    // A trigger, not a value this body reads: once the wait for the hash's
    // file ends, the restoration is checked again without that file.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
    fileWaitEnded,
  ]);

  // ④ popstate handler — browser back/forward
  useEffect(() => {
    const handlePopState = () => {
      // Back / Forward is the visitor's: a restoration still running ends.
      endRestoreRef.current();
      const parsed = parseHash(location.hash);
      if (!parsed) return;

      isProgrammaticNavRef.current = true;

      setIsOrgTreeViewRef.current(parsed.isOrgTreeView);
      setIsEntityViewRef.current(parsed.isEntityView);

      // An entry of another file (Issue #811) opens that file first. Its
      // SELECT_FILE resets the view, so the rest of the entry waits for it
      // and for its index (#4155). A read that does not land drops the move,
      // and the entry is put back to the file still open.
      const openFile = currentFilePathRef.current;
      if (parsed.filePath && parsed.filePath !== openFile && onFileChangeRef.current) {
        const move = {
          nodeId: parsed.nodeId,
          activeView: parsed.activeView,
          filePath: parsed.filePath,
          across: { from: openFile, highlightNodeId: parsed.highlightNodeId },
        };
        pendingMoveRef.current = move;
        void onFileChangeRef.current(parsed.filePath).then((status) => {
          if (status === "opened" || pendingMoveRef.current !== move) return;
          pendingMoveRef.current = null;
          if (status === "failed") history.replaceState(null, "", stateHashRef.current);
        });
        queueMicrotask(() => {
          isProgrammaticNavRef.current = false;
        });
        return;
      }

      if (parsed.activeView !== activeViewRef.current) {
        dispatch({
          type: "SET_ACTIVE_VIEW",
          activeView: parsed.activeView,
          highlightNodeId: parsed.highlightNodeId,
          highlightAttribute: hashHighlightAttribute(parsed.activeView),
        });
      } else {
        dispatch({
          type: "SET_HIGHLIGHTED_NODE",
          nodeId: parsed.highlightNodeId,
          highlightAttribute: hashHighlightAttribute(parsed.activeView),
        });
      }
      // The diagram and the path index come from separate compiles, and this
      // listener is rebound only after the paint, so a move can arrive with
      // the diagram on screen and the index here still the previous one
      // (#4145). It waits on the root, not on a path of the previous index.
      const waits =
        pathIndexState === "compiling" &&
        (parsed.filePath === null || parsed.filePath === openFile);
      if (parsed.nodeId !== null && waits) {
        const { nodeId, activeView: view } = parsed;
        pendingMoveRef.current = { nodeId, activeView: view, filePath: openFile };
      }
      const path =
        parsed.nodeId === null || waits
          ? []
          : parsed.activeView === "org"
            ? (orgPathIndex?.get(parsed.nodeId) ?? [])
            : (nodePathIndex.get(parsed.nodeId) ?? []);
      dispatch({ type: "SET_VIEW_PATH", path });

      queueMicrotask(() => {
        isProgrammaticNavRef.current = false;
      });
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
    // The `*Ref` deps are stable ref objects (their `.current` is read inside
    // the listener, not captured), so listing them satisfies exhaustive-deps
    // without changing when this effect re-registers.
  }, [
    dispatch,
    nodePathIndex,
    orgPathIndex,
    pathIndexState,
    activeViewRef,
    currentFilePathRef,
    onFileChangeRef,
    setIsOrgTreeViewRef,
    setIsEntityViewRef,
    stateHashRef,
  ]);

  // ─── Public API ─────────────────────────────────────────────────────────────
  // Hash updates are handled by effect ③ watching state changes.

  // The visitor's tab clicks and drills; the restoration's own dispatches
  // and a guide's scene go to `dispatch` directly.
  const navigateActiveView = useCallback(
    (view: ActiveView) => {
      endRestoreRef.current();
      dispatch({ type: "SET_ACTIVE_VIEW", activeView: view });
    },
    [dispatch],
  );

  const navigateViewPath = useCallback(
    (path: string[]) => {
      endRestoreRef.current();
      dispatch({ type: "SET_VIEW_PATH", path });
    },
    [dispatch],
  );

  return { navigateActiveView, navigateViewPath };
}
