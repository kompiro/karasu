import { useCommand } from "../keyboard/use-command.js";
import type { OutlineNode } from "../components/OutlineView.js";
import type { ActiveView, HighlightAttribute } from "../state/app-reducer.js";
import { modelPathRef } from "../utils/node-card.js";

interface UseDrillIntoHighlightArgs {
  activeView: ActiveView;
  viewPath: readonly string[];
  /** The active view's outline tree. */
  nodes: readonly OutlineNode[];
  highlightedNodeId: string | null;
  highlightedNodePath: string | null;
  highlightAttribute: HighlightAttribute;
  /** What activating the node's row does (`useOutline`). */
  onActivateNode: (nodeId: string, ancestorIds: string[]) => void;
}

/** The ancestors of the first row of `nodeId` that `isNode` accepts. */
function ancestorsOf(
  nodes: readonly OutlineNode[],
  nodeId: string,
  isNode: (ancestors: string[]) => boolean,
  ancestors: string[] = [],
): string[] | null {
  for (const node of nodes) {
    const row = [...ancestors, node.id];
    if (node.id === nodeId && isNode(ancestors)) return ancestors;
    const found = ancestorsOf(node.children, nodeId, isNode, row);
    if (found) return found;
  }
  return null;
}

/**
 * The palette's way down a level (#3082): it does what activating the
 * highlighted node's Outline row does, however the node was highlighted and
 * whether or not the Outline is on screen. A highlight that names no row (none
 * at all, or a deploy container's) does nothing, and neither does the deploy
 * view, which has no levels.
 */
export function useDrillIntoHighlight({
  activeView,
  viewPath,
  nodes,
  highlightedNodeId,
  highlightedNodePath,
  highlightAttribute,
  onActivateNode,
}: UseDrillIntoHighlightArgs): void {
  useCommand({
    id: "view.drillIntoHighlighted",
    title: "Drill Into Highlighted Node",
    run: () => {
      if (
        activeView === "deploy" ||
        highlightedNodeId === null ||
        highlightAttribute !== "data-node-id"
      )
        return;
      const find = (isNode: (ancestors: string[]) => boolean) =>
        ancestorsOf(nodes, highlightedNodeId, isNode);
      // A highlight from a link carries no path: the preview lights the node of
      // the id on the level on screen, so that row comes before any other.
      const level = modelPathRef(viewPath);
      const ancestors =
        highlightedNodePath !== null
          ? find((row) => modelPathRef([...row, highlightedNodeId]) === highlightedNodePath)
          : (find((row) =>
              viewPath.length === 0 ? row.length === 1 : modelPathRef(row) === level,
            ) ?? find(() => true));
      if (ancestors) onActivateNode(highlightedNodeId, ancestors);
    },
  });
}
