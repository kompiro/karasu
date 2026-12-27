import { useCallback, useMemo } from "react";
import { nodePathRefId, resolveTeamChain, withoutUnassignedSegment } from "@karasu-tools/core";
import type { DeployBlock, NodeMetadata, OrganizationBlock, SystemNode } from "@karasu-tools/core";
import type { ActiveView } from "../state/app-reducer.js";
import type { AppAction } from "../state/app-reducer.js";
import { endDeepLinkRestore } from "../state/deep-link-restore.js";
import type { OutlineNode } from "../components/OutlineView.js";
import { toDeployOutline, toOrgOutline, toSystemOutline } from "../components/outline-adapters.js";
import { modelPathRef } from "../utils/node-card.js";

interface UseOutlineArgs {
  activeView: ActiveView;
  deployTree: DeployBlock[];
  organizations: OrganizationBlock[];
  resolvedSystems: SystemNode[];
  /** System AST node metadata, by id and by node path: which rows have a level to drill to. */
  systemNodeMetadata: Map<string, NodeMetadata>;
  systemNodeMetadataByPath: Map<string, NodeMetadata>;
  dispatch: (action: AppAction) => void;
  navigateViewPath: (path: string[]) => void;
}

interface Outline {
  nodes: OutlineNode[];
  /** Single click — highlight the node in the active view (no navigation). */
  onSelectNode: (nodeId: string, ancestorIds: string[]) => void;
  /** Double click — drill the preview to reveal the node, then highlight it. */
  onActivateNode: (nodeId: string, ancestorIds: string[]) => void;
}

/** The kinds that open a level of their own wherever they are declared. */
const LEVEL_KINDS: ReadonlySet<string> = new Set(["service", "domain", "client"]);

/**
 * Derives the active view's outline tree and owns the select (highlight) /
 * activate (drill) interactions. System, matrix and org follow the row's own
 * path (#4149, #2935); deploy switches the selected block. Extracted from AppShell (#1541).
 */
export function useOutline({
  activeView,
  deployTree,
  organizations,
  resolvedSystems,
  systemNodeMetadata,
  systemNodeMetadataByPath,
  dispatch,
  navigateViewPath,
}: UseOutlineArgs): Outline {
  // The Outline reflects the active view's AST (Issue #1410): the system AST
  // for system/matrix, the deploy block tree for deploy, the org AST for org.
  const nodes = useMemo<OutlineNode[]>(() => {
    switch (activeView) {
      case "deploy":
        return toDeployOutline(deployTree);
      case "org":
        return toOrgOutline(organizations);
      default:
        // system and matrix both outline the system AST.
        return toSystemOutline(resolvedSystems);
    }
  }, [activeView, deployTree, organizations, resolvedSystems]);

  // Single click — highlight the node in the preview (no navigation). The
  // Outline already reflects the active view, so the highlight stays in it.
  // matrix is the exception: it has no per-node highlight, so a click drops
  // to the system view it derives from.
  const onSelectNode = useCallback(
    (nodeId: string, ancestorIds: string[]) => {
      // The visitor's own navigation ends a deep link's restoration (#3598).
      endDeepLinkRestore();
      if (activeView === "matrix") {
        dispatch({
          type: "SET_ACTIVE_VIEW",
          activeView: "system",
          highlightNodeId: nodeId,
          highlightNodePath: modelPathRef([...ancestorIds, nodeId]),
        });
      } else {
        // Ids repeat across organizations and systems, so the row's own path
        // goes along (#4237, #2935). A deploy row's ids are units, not nodes.
        const nodePath =
          activeView === "deploy" ? undefined : modelPathRef([...ancestorIds, nodeId]);
        dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId, nodePath });
      }
    },
    [activeView, dispatch],
  );

  // Double click — drill the preview down to reveal the node, then highlight
  // it. System, matrix and org follow the row's own path, up to the nearest row
  // that has a level; deploy has no drill path — it switches the selected block.
  const onActivateNode = useCallback(
    (nodeId: string, ancestorIds: string[]) => {
      endDeepLinkRestore();
      if (activeView === "deploy") {
        // The node's deploy block is the top-level ancestor, or the node
        // itself when a block row is activated.
        const blockId = ancestorIds[0] ?? nodeId;
        dispatch({ type: "SET_SELECTED_DEPLOY_BLOCK", id: blockId });
        dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId });
        return;
      }
      if (activeView === "org") {
        // The row's own path, organization first, up to the nearest team: a
        // bare id could open another organization's team (#4149).
        const row = [...ancestorIds, nodeId];
        dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId, nodePath: nodePathRefId(row) });
        while (row.length > 1 && !resolveTeamChain(organizations, row)) row.pop();
        navigateViewPath(row.length > 1 ? row : []);
        return;
      }
      // system / matrix
      const row = [...ancestorIds, nodeId];
      const nodePath = modelPathRef(row);
      if (activeView === "matrix") {
        dispatch({
          type: "SET_ACTIVE_VIEW",
          activeView: "system",
          highlightNodeId: nodeId,
          highlightNodePath: nodePath,
        });
      } else {
        dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId, nodePath });
      }
      // By the row's path, not its id, which may name several nodes (#2935). The
      // nodes of a level opened under the pseudo-system are keyed with it.
      const hasLevel = (path: readonly string[]) => {
        const own =
          systemNodeMetadataByPath.get(modelPathRef(path)) ??
          systemNodeMetadataByPath.get(nodePathRefId(path));
        if (!own) return false;
        if (LEVEL_KINDS.has(own.kind)) return true;
        // Of the other kinds, a node the id index holds (top-level infra) has one.
        const indexed = systemNodeMetadata.get(path[path.length - 1])?.viewPath;
        return indexed !== undefined && modelPathRef(indexed) === modelPathRef(path);
      };
      while (row.length > 0 && !hasLevel(row)) row.pop();
      navigateViewPath(withoutUnassignedSegment(row));
    },
    [
      activeView,
      dispatch,
      navigateViewPath,
      systemNodeMetadata,
      systemNodeMetadataByPath,
      organizations,
    ],
  );

  return { nodes, onSelectNode, onActivateNode };
}
