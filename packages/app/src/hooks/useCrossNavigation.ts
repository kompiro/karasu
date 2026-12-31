import { useCallback, useMemo, type Dispatch } from "react";
import type { DisplayMode } from "@karasu-tools/core";
import {
  nodePathMatchesSuffix,
  nodePathRefId,
  parseNodePathRefId,
  UNASSIGNED_SYSTEM_ID,
} from "@karasu-tools/core";
import type { AppAction } from "../state/app-reducer.js";
import { endDeepLinkRestore } from "../state/deep-link-restore.js";

/**
 * The org level that shows the team's card, from the team's full path: its
 * parent team, or the root for a top-level team, whose parent is its organization.
 */
export function teamLevelPath(path: readonly string[]): string[] {
  return path.length > 2 ? path.slice(0, -1) : [];
}

/**
 * The level that draws the node at `path` as a card of its own: its parent's. A
 * top-level node's is the root, also when its path starts with the pseudo-system,
 * which has no level (#4357).
 */
export function levelOfNode(path: readonly string[]): string[] {
  const level = path.slice(0, -1);
  return level.length === 1 && level[0] === UNASSIGNED_SYSTEM_ID ? [] : level;
}

interface UseCrossNavigationArgs {
  dispatch: Dispatch<AppAction>;
  teamPathIndex: Map<string, string[]>;
  orgNodePathIndex: Map<string, string[]>;
  /** Keyed by the full path of every logical node, in declaration order (#2935). */
  nodeFileIndexByPath: ReadonlyMap<string, string>;
  navigateViewPath: (path: string[]) => void;
}

export interface UseCrossNavigationResult {
  /**
   * Click a container in the deploy view → switch to the system view and
   * highlight the node it realizes. `realizedNodePath` names that one node
   * (#2935); the id alone, the first of it. Neither: highlight nothing.
   */
  handleContainerClick: (realizedNodeId: string | null, realizedNodePath?: string | null) => void;
  /** Click the deploy-badge button on a service → switch to deploy view with it highlighted. */
  handleDeployButtonClick: (serviceId: string) => void;
  /**
   * Click the team-badge button on a service → switch to org view, navigate to the parent.
   * `teamPath` (organization first) names the one team; the id alone is the first of it.
   */
  handleTeamButtonClick: (teamId: string, teamPath?: readonly string[]) => void;
  /**
   * Click an "owned by" service in the org view → switch to system view, navigate to it.
   * Takes the button's `nodePathRefId` text, the reference as the author wrote it.
   */
  handleOwnedServiceClick: (ref: string) => void;
  /**
   * Click a ghost card → open the level that its node is on, with the node
   * highlighted (#4366). Takes the card's `data-source-node-path`.
   */
  handleGhostClick: (sourceNodePath: string) => void;
  handleDisplayModeChange: (mode: DisplayMode) => void;
  handleDeployBlockChange: (id: string) => void;
  clearHighlight: () => void;
}

/**
 * Thin dispatch wrappers that AppShell passes to child panes for cross-view
 * navigation (e.g. clicking a deploy badge in the system view switches to the
 * deploy view). Kept together here so AppShell stays focused on layout.
 * Each jump is the visitor's navigation, so it ends a deep link's restoration
 * still running (#3598).
 */
export function useCrossNavigation({
  dispatch,
  teamPathIndex,
  orgNodePathIndex,
  nodeFileIndexByPath,
  navigateViewPath,
}: UseCrossNavigationArgs): UseCrossNavigationResult {
  const handleContainerClick = useCallback(
    (realizedNodeId: string | null, realizedNodePath?: string | null) => {
      endDeepLinkRestore();
      dispatch({
        type: "SET_ACTIVE_VIEW",
        activeView: "system",
        highlightNodeId: realizedNodePath
          ? (parseNodePathRefId(realizedNodePath).at(-1) ?? null)
          : realizedNodeId,
        highlightNodePath: realizedNodePath ?? undefined,
      });
    },
    [dispatch],
  );

  const handleDeployButtonClick = useCallback(
    (serviceId: string) => {
      endDeepLinkRestore();
      // A node id crosses into the deploy view, which marks that node on the
      // container realizing it (#2818).
      dispatch({
        type: "SET_ACTIVE_VIEW",
        activeView: "deploy",
        highlightNodeId: serviceId,
        highlightAttribute: "data-realized-node-id",
      });
    },
    [dispatch],
  );

  const handleTeamButtonClick = useCallback(
    (teamId: string, teamPath?: readonly string[]) => {
      const parentPath = teamPath ? teamLevelPath(teamPath) : (teamPathIndex.get(teamId) ?? []);
      endDeepLinkRestore();
      dispatch({
        type: "SET_ACTIVE_VIEW",
        activeView: "org",
        highlightNodeId: teamId,
        highlightNodePath: teamPath ? nodePathRefId(teamPath) : undefined,
      });
      if (parentPath.length > 0) navigateViewPath(parentPath);
    },
    [dispatch, teamPathIndex, navigateViewPath],
  );

  const handleOwnedServiceClick = useCallback(
    (ref: string) => {
      // The button carries the reference in `nodePathRefId` form (#2819), so
      // decode it rather than look the text up as an id: `owns Shop.Api` would
      // otherwise land on a top-level `service "Shop.Api"` instead. The node id
      // is the last segment. The indexed path is used when the reference names
      // it by the suffix rule; a qualified reference to another node of the id
      // opens that one (#2935), and one that names none only switches views.
      const segments = parseNodePathRefId(ref);
      const nodeId = segments[segments.length - 1] ?? ref;
      const indexedPath = orgNodePathIndex.get(nodeId);
      const resolvedPath =
        indexedPath !== undefined && nodePathMatchesSuffix(segments, indexedPath)
          ? indexedPath
          : [...nodeFileIndexByPath.keys()]
              .map(parseNodePathRefId)
              .find((path) => nodePathMatchesSuffix(segments, path));
      endDeepLinkRestore();
      dispatch({
        type: "SET_ACTIVE_VIEW",
        activeView: "system",
        highlightNodeId: nodeId,
        highlightNodePath: resolvedPath && nodePathRefId(resolvedPath),
      });
      if (resolvedPath !== undefined) navigateViewPath(resolvedPath);
    },
    [dispatch, orgNodePathIndex, nodeFileIndexByPath, navigateViewPath],
  );

  const handleGhostClick = useCallback(
    (sourceNodePath: string) => {
      const path = parseNodePathRefId(sourceNodePath);
      endDeepLinkRestore();
      navigateViewPath(levelOfNode(path));
      dispatch({
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: path.at(-1) ?? null,
        nodePath: sourceNodePath,
      });
    },
    [dispatch, navigateViewPath],
  );

  const handleDisplayModeChange = useCallback(
    (mode: DisplayMode) => {
      dispatch({ type: "SET_DISPLAY_MODE", displayMode: mode });
    },
    [dispatch],
  );

  const handleDeployBlockChange = useCallback(
    (id: string) => {
      dispatch({ type: "SET_SELECTED_DEPLOY_BLOCK", id });
    },
    [dispatch],
  );

  const clearHighlight = useCallback(() => {
    endDeepLinkRestore();
    dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId: null });
  }, [dispatch]);

  return useMemo(
    () => ({
      handleContainerClick,
      handleDeployButtonClick,
      handleTeamButtonClick,
      handleOwnedServiceClick,
      handleGhostClick,
      handleDisplayModeChange,
      handleDeployBlockChange,
      clearHighlight,
    }),
    [
      handleContainerClick,
      handleDeployButtonClick,
      handleTeamButtonClick,
      handleOwnedServiceClick,
      handleGhostClick,
      handleDisplayModeChange,
      handleDeployBlockChange,
      clearHighlight,
    ],
  );
}
