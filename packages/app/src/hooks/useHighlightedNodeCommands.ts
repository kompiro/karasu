import { useCommand } from "../keyboard/use-command.js";
import type { OutlineNode } from "../components/OutlineView.js";
import type { HighlightAttribute } from "../state/app-reducer.js";
import { modelPathRef } from "../utils/node-card.js";

interface HighlightedNodeCommandsArgs {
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

/** The ancestors of the first row that is the node; without a path, the first of the id. */
function ancestorsOf(
  nodes: readonly OutlineNode[],
  nodeId: string,
  nodePath: string | null,
  ancestors: string[] = [],
): string[] | null {
  for (const node of nodes) {
    const row = [...ancestors, node.id];
    if (node.id === nodeId && (nodePath === null || modelPathRef(row) === nodePath)) {
      return ancestors;
    }
    const found = ancestorsOf(node.children, nodeId, nodePath, row);
    if (found) return found;
  }
  return null;
}

/**
 * The palette's commands for the highlighted node: open its level (#3082) and
 * its details (#3083). Each does what the node's Outline row does, however the
 * node was highlighted and whether or not the Outline is on screen. A highlight
 * that names no row (none at all, or a deploy container's) does nothing.
 */
export function useHighlightedNodeCommands({
  nodes,
  highlightedNodeId,
  highlightedNodePath,
  highlightAttribute,
  onActivateNode,
  onShowDetails,
}: HighlightedNodeCommandsArgs): void {
  const onRow = (act: (nodeId: string, ancestorIds: string[]) => void) => {
    if (highlightedNodeId === null || highlightAttribute !== "data-node-id") return;
    const ancestors = ancestorsOf(nodes, highlightedNodeId, highlightedNodePath);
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
