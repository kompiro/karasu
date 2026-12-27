import { useCallback, useMemo } from "react";
import { nodePathRefId, resolveTeamChain, withoutUnassignedSegment } from "@karasu-tools/core";
import type { DeployBlock, OrganizationBlock, SystemNode } from "@karasu-tools/core";
import type { ActiveView } from "../state/app-reducer.js";
import type { AppAction } from "../state/app-reducer.js";
import { endDeepLinkRestore } from "../state/deep-link-restore.js";
import type { OutlineNode } from "../components/OutlineView.js";
import { toDeployOutline, toOrgOutline, toSystemOutline } from "../components/outline-adapters.js";
import { modelPathRef } from "../utils/node-card.js";
import type { AskedDetails } from "./useNodeDetailsRequest.js";

interface UseOutlineArgs {
  activeView: ActiveView;
  deployTree: DeployBlock[];
  organizations: OrganizationBlock[];
  resolvedSystems: SystemNode[];
  dispatch: (action: AppAction) => void;
  navigateViewPath: (path: string[]) => void;
  /** Asks the preview for a node's detail panel (`useNodeDetailsRequest`). */
  askForDetails: (asked: AskedDetails) => void;
}

interface Outline {
  nodes: OutlineNode[];
  /** Single click — highlight the node in the active view (no navigation). */
  onSelectNode: (nodeId: string, ancestorIds: string[]) => void;
  /** Double click — drill the preview to reveal the node, then highlight it. */
  onActivateNode: (nodeId: string, ancestorIds: string[]) => void;
  /** Shift+Enter — highlight the node and open its detail panel (#3083). */
  onShowDetails: (nodeId: string, ancestorIds: string[]) => void;
}

/** The kinds that open a level of their own even when it is empty. */
const LEVEL_KINDS: ReadonlySet<string> = new Set(["service", "domain", "client"]);

/** Every node at `row`: a file may open one system in two blocks. */
function nodesAt(
  nodes: readonly OutlineNode[],
  [id, ...rest]: readonly string[],
): readonly OutlineNode[] {
  const own = nodes.filter((node) => node.id === id);
  return rest.length === 0 ? own : own.flatMap((node) => nodesAt(node.children, rest));
}

/**
 * Whether the node at `row` opens a level of its own: the ones a click on their
 * card opens (a database with tables, a usecase with resources), and the kinds
 * above. Read from the tree, which holds the whole model: the metadata of a
 * compile covers the level on screen alone, so a row deeper than that stopped
 * halfway down (#3082).
 */
function hasLevel(nodes: readonly OutlineNode[], row: readonly string[]): boolean {
  return nodesAt(nodes, row).some(
    (node) => node.kind !== "system" && (LEVEL_KINDS.has(node.kind) || node.children.length > 0),
  );
}

/** The view path of the nearest level at or above `row`. */
function levelAt(nodes: readonly OutlineNode[], row: readonly string[]): string[] {
  let end = row.length;
  while (end > 0 && !hasLevel(nodes, row.slice(0, end))) end--;
  return [...withoutUnassignedSegment(row.slice(0, end))];
}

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
  dispatch,
  navigateViewPath,
  askForDetails,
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
      navigateViewPath(levelAt(nodes, row));
    },
    [activeView, dispatch, navigateViewPath, nodes, organizations],
  );

  // The detail panel belongs to the system canvas: the cards of deploy and org
  // are not in the Outline's id space or have none, and a system has no card. An
  // entity has one in the entity view only: here the card of its path is a
  // resource named after it.
  const onShowDetails = useCallback(
    (nodeId: string, ancestorIds: string[]) => {
      onSelectNode(nodeId, ancestorIds);
      if (activeView === "deploy" || activeView === "org" || ancestorIds.length === 0) return;
      const row = [...ancestorIds, nodeId];
      if (nodesAt(nodes, row).every((node) => node.kind === "entity")) return;
      askForDetails({
        nodeId,
        nodePath: modelPathRef(row),
        level: levelAt(nodes, ancestorIds),
        hasEntities: nodesAt(nodes, ancestorIds).some((parent) =>
          parent.children.some((node) => node.kind === "entity"),
        ),
      });
    },
    [activeView, askForDetails, nodes, onSelectNode],
  );

  return { nodes, onSelectNode, onActivateNode, onShowDetails };
}
