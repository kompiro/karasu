import { modelPathAmong } from "@karasu-tools/core";
import { useCommand } from "../keyboard/use-command.js";
import type { OutlineNode } from "../components/OutlineView.js";
import type { ActiveView, HighlightAttribute } from "../state/app-reducer.js";
import { modelPathRef } from "../utils/node-card.js";

interface HighlightedNodeCommandsArgs {
  activeView: ActiveView;
  viewPath: readonly string[];
  /** The active view's outline tree. */
  nodes: readonly OutlineNode[];
  highlightedNodeId: string | null;
  highlightedNodePath: string | null;
  highlightAttribute: HighlightAttribute;
  /** What activating the node's row does (`useOutline`). */
  onActivateNode: (nodeId: string, ancestorIds: string[]) => void;
  /** What Shift+Enter on the node's row does (`useOutline`). */
  onShowDetails: (nodeId: string, ancestorIds: string[]) => void;
}

/** The ancestors of every row of `nodeId`, in the order of the tree. */
function rowsOf(
  nodes: readonly OutlineNode[],
  nodeId: string,
  ancestors: string[] = [],
): string[][] {
  return nodes.flatMap((node) => [
    ...(node.id === nodeId ? [ancestors] : []),
    ...rowsOf(node.children, nodeId, [...ancestors, node.id]),
  ]);
}

/**
 * The row of a highlight without a path (from a link). The preview lights the
 * node of the id that the level on screen draws, so the row that shares the most
 * of the open path is taken, then the shallowest: a resource's card stands one
 * level above its row, and a user's outside an opened service below it. A
 * top-level row (a system) comes last, as it has no card to light.
 */
function rowOnScreen(
  nodes: readonly OutlineNode[],
  rows: string[][],
  viewPath: readonly string[],
): string[] | undefined {
  const shared = (row: readonly string[]) => {
    const path = modelPathAmong(nodes, row);
    const end = viewPath.findIndex((segment, i) => segment !== path[i]);
    return end === -1 ? viewPath.length : end;
  };
  const nested = rows.filter((row) => row.length > 0);
  return nested.sort((a, b) => shared(b) - shared(a) || a.length - b.length)[0] ?? rows[0];
}

/**
 * The palette's commands for the highlighted node: open its level (#3082) and
 * its details (#3083). Each does what the node's Outline row does, however the
 * node was highlighted and whether or not the Outline is on screen. A highlight
 * that names no row (none at all, or a deploy container's) does nothing, and
 * neither does the deploy view, which has no levels and no such panel.
 */
export function useHighlightedNodeCommands({
  activeView,
  viewPath,
  nodes,
  highlightedNodeId,
  highlightedNodePath,
  highlightAttribute,
  onActivateNode,
  onShowDetails,
}: HighlightedNodeCommandsArgs): void {
  const onRow = (act: (nodeId: string, ancestorIds: string[]) => void) => {
    if (activeView === "deploy" || highlightedNodeId === null) return;
    if (highlightAttribute !== "data-node-id") return;
    const rows = rowsOf(nodes, highlightedNodeId);
    const ancestors =
      highlightedNodePath === null
        ? rowOnScreen(nodes, rows, viewPath)
        : rows.find(
            (row) => modelPathRef([...row, highlightedNodeId], nodes) === highlightedNodePath,
          );
    if (ancestors) act(highlightedNodeId, ancestors);
  };
  useCommand({
    id: "view.drillIntoHighlighted",
    title: "Drill Into Highlighted Node",
    run: () => onRow(onActivateNode),
  });
  useCommand({
    id: "view.showDetails",
    title: "Show Details of Highlighted Node",
    run: () => onRow(onShowDetails),
  });
}
