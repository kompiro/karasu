import { modelPathAmong } from "@karasu-tools/core";
import { useCommand } from "../keyboard/use-command.js";
import type { OutlineNode } from "../components/OutlineView.js";
import type { ActiveView, HighlightAttribute } from "../state/app-reducer.js";
import { modelPathRef } from "../utils/node-card.js";

interface HighlightedNodeCommandsArgs {
  activeView: ActiveView;
  viewPath: readonly string[];
  /** Whether the entity view of `viewPath` is on screen. */
  showsEntities: boolean;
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

interface Row {
  ancestors: string[];
  isEntity: boolean;
}

/** Every row of `nodeId`, in the order of the tree. */
function rowsOf(nodes: readonly OutlineNode[], nodeId: string, ancestors: string[] = []): Row[] {
  return nodes.flatMap((node) => [
    ...(node.id === nodeId ? [{ ancestors, isEntity: node.kind === "entity" }] : []),
    ...rowsOf(node.children, nodeId, [...ancestors, node.id]),
  ]);
}

/**
 * The row of a highlight without a path (from a link). The preview lights the
 * node of the id that the level on screen draws, so the row that shares the most
 * of the open path is taken, then one of the view on screen (an entity and a
 * resource of its id share the level, #4532), then the shallowest: a resource's
 * card stands one level above its row, and a user's outside an opened service
 * below it. A top-level row (a system) comes last, as it has no card to light.
 */
function rowOnScreen(
  nodes: readonly OutlineNode[],
  rows: Row[],
  viewPath: readonly string[],
  showsEntities: boolean,
): Row | undefined {
  const shared = ({ ancestors }: Row) => {
    const path = modelPathAmong(nodes, ancestors);
    const end = viewPath.findIndex((segment, i) => segment !== path[i]);
    return end === -1 ? viewPath.length : end;
  };
  const otherView = (row: Row) => Number(row.isEntity !== showsEntities);
  const nested = rows.filter((row) => row.ancestors.length > 0);
  nested.sort(
    (a, b) =>
      shared(b) - shared(a) ||
      otherView(a) - otherView(b) ||
      a.ancestors.length - b.ancestors.length,
  );
  return nested[0] ?? rows[0];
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
  showsEntities,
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
    const row =
      highlightedNodePath === null
        ? rowOnScreen(nodes, rows, viewPath, showsEntities)
        : rows.find(
            ({ ancestors }) =>
              modelPathRef([...ancestors, highlightedNodeId], nodes) === highlightedNodePath,
          );
    if (row) act(highlightedNodeId, row.ancestors);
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
