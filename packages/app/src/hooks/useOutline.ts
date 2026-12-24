import { useCallback, useMemo } from "react";
import { nodePathRefId, resolveTeamChain } from "@karasu-tools/core";
import type { DeployBlock, NodeMetadata, OrganizationBlock, SystemNode } from "@karasu-tools/core";
import type { ActiveView } from "../state/app-reducer.js";
import type { AppAction } from "../state/app-reducer.js";
import { endDeepLinkRestore } from "../state/deep-link-restore.js";
import type { OutlineNode } from "../components/OutlineView.js";
import { toDeployOutline, toOrgOutline, toSystemOutline } from "../components/outline-adapters.js";

interface UseOutlineArgs {
  activeView: ActiveView;
  deployTree: DeployBlock[];
  organizations: OrganizationBlock[];
  resolvedSystems: SystemNode[];
  /** System AST node metadata — source of the system/matrix drill `viewPath`. */
  systemNodeMetadata: Map<string, NodeMetadata>;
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

/**
 * Derives the active view's outline tree and owns the select (highlight) /
 * activate (drill) interactions. The drill resolution is per view: system and
 * matrix walk `systemNodeMetadata.viewPath`, org follows the row's own path, and
 * deploy switches the selected block. Extracted from AppShell (#1541).
 */
export function useOutline({
  activeView,
  deployTree,
  organizations,
  resolvedSystems,
  systemNodeMetadata,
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
        dispatch({ type: "SET_ACTIVE_VIEW", activeView: "system", highlightNodeId: nodeId });
      } else {
        // Org ids repeat across organizations, so the row's own path goes along (#4237).
        const nodePath = activeView === "org" ? nodePathRefId([...ancestorIds, nodeId]) : undefined;
        dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId, nodePath });
      }
    },
    [activeView, dispatch],
  );

  // Double click — drill the preview down to reveal the node, then highlight
  // it. Drill resolution is per view: system/matrix walk `nodeMetadata.viewPath`
  // (leaf nodes fall back to the nearest ancestor that carries one), org follows
  // the row's own path; deploy has no drill path — it switches the selected block.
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
      // Resolve to the view path of the first candidate (the node, then its
      // ancestors nearest-first) that carries one; empty path otherwise.
      const candidates = [nodeId, ...[...ancestorIds].reverse()];
      const resolveDrillPath = (lookup: (id: string) => string[] | undefined): string[] => {
        for (const id of candidates) {
          const vp = lookup(id);
          if (vp) return vp;
        }
        return [];
      };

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
      if (activeView === "matrix") {
        dispatch({ type: "SET_ACTIVE_VIEW", activeView: "system", highlightNodeId: nodeId });
      } else {
        dispatch({ type: "SET_HIGHLIGHTED_NODE", nodeId });
      }
      navigateViewPath(resolveDrillPath((id) => systemNodeMetadata.get(id)?.viewPath));
    },
    [activeView, dispatch, navigateViewPath, systemNodeMetadata, organizations],
  );

  return { nodes, onSelectNode, onActivateNode };
}
