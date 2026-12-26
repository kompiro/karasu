import {
  closestPaths,
  nodePathRefId,
  parseNodePathRefId,
  withoutUnassignedSegment,
  type DeclaredPath,
} from "@karasu-tools/core";
import type { ActiveView, HighlightAttribute } from "../state/app-reducer.js";
import type { DeclaredAt } from "../viewer/vscode/protocol.js";

/**
 * Which card stands for which node (#2935). A ghost's `data-source-node-path` is
 * its node's path. A card's `data-node-path` is the level on screen plus its id,
 * so it differs from the node's path in the model in three cases, and every
 * reader of the two goes through this module:
 *
 * - a `resource` is drawn next to its usecase, without the usecase's segment;
 * - a card below a top-level node starts with the pseudo-system (ADR-3113);
 * - a `user` drawn outside an opened service carries no path (ADR-2917).
 */

/** A path as `nodePathRefId` text, in the one spelling a top-level node has in the model. */
export function modelPathRef(path: readonly string[]): string {
  return nodePathRefId(withoutUnassignedSegment(path));
}

const segmentsOf = (ref: string): readonly string[] =>
  withoutUnassignedSegment(parseNodePathRefId(ref));

/** The path a card says it stands for, as it is written on it; `null` on an outer `user`. */
function cardPathOf(card: Element): string | null {
  return card.getAttribute("data-node-path") ?? card.getAttribute("data-source-node-path");
}

/** Whether a card at `card` can stand for a `resource` at `node`, whose usecase it leaves out. */
function isPromotedFrom(card: readonly string[], node: readonly string[]): boolean {
  return (
    card.length < node.length &&
    card[card.length - 1] === node[node.length - 1] &&
    card.slice(0, -1).every((segment, i) => segment === node[i])
  );
}

/** The path of the outer `user` card of `nodeId` while `viewPath` is open. */
function outerPathRef(viewPath: readonly string[], nodeId: string): string | null {
  return viewPath.length === 0 ? null : modelPathRef([viewPath[0], nodeId]);
}

/**
 * The element of `root` that stands for the node. Without `nodePath` the sender
 * knew no single node, and the first element of the id is taken; with it, a card
 * of the id that stands for another node is not.
 */
export function findNodeCard(
  root: Element,
  nodeId: string,
  attribute: HighlightAttribute,
  nodePath: string | null,
  viewPath: readonly string[],
): Element | undefined {
  const ofId = `[${attribute}="${CSS.escape(nodeId)}"]`;
  if (nodePath === null) return root.querySelector(ofId) ?? undefined;
  const node = segmentsOf(nodePath);
  const ref = nodePathRefId(node);
  // Every ghost too: its id may be a key (#4038), which only its path sees through.
  const cards = [...root.querySelectorAll(`${ofId}, [data-source-node-path]`)];
  const pathOf = (card: Element) => {
    const path = cardPathOf(card);
    return path === null ? null : segmentsOf(path);
  };
  const at = (test: (path: readonly string[] | null, card: Element) => boolean) =>
    cards.find((card) => test(pathOf(card), card));
  return (
    at((path) => path !== null && nodePathRefId(path) === ref) ??
    at(
      (path, card) =>
        path !== null &&
        card.getAttribute("data-node-kind") === "resource" &&
        isPromotedFrom(path, node),
    ) ??
    at((path) => path === null && outerPathRef(viewPath, nodeId) === ref)
  );
}

/**
 * The node a Cmd/Ctrl+click on `target` jumps to. A deploy card's `data-node-id`
 * is its `<container>::<unit>` key, not a node id, so its container's realized
 * node is taken instead (#2818, #2935); a composite key with no realized node
 * has nothing to jump to.
 */
export function jumpTargetOf(target: Element): { nodeId: string; nodePath: string | null } | null {
  const container = target.closest("[data-realized-node-id], [data-realized-node-path]");
  const realizedPath = container?.getAttribute("data-realized-node-path") ?? null;
  const realizedId = realizedPath
    ? parseNodePathRefId(realizedPath).at(-1)
    : container?.getAttribute("data-realized-node-id");
  if (realizedId) return { nodeId: realizedId, nodePath: realizedPath };
  const card = target.closest("[data-node-id]");
  const cardId = card?.getAttribute("data-node-id");
  if (!card || !cardId || cardId.includes("::")) return null;
  return { nodeId: cardId, nodePath: cardPathOf(card) };
}

interface CardOnScreen {
  activeView: ActiveView;
  viewPath: readonly string[];
  nodeId: string;
  /** What {@link cardPathOf} reads, or a deploy container's `data-realized-node-path`. */
  nodePath: string | null | undefined;
}

/**
 * The node a card stands for, the reverse of {@link findNodeCard}. `undefined`
 * when the card names no single node of the model (one that compare mode shows as
 * removed names none), and the id is all there is.
 * `modelPaths` holds every logical node of the model, in declaration order: of
 * the usecases that share one `resource` card, the first is taken.
 */
export function declaredPathOfCard(
  { activeView, viewPath, nodeId, nodePath }: CardOnScreen,
  modelPaths: ReadonlyMap<string, string>,
): DeclaredPath | undefined {
  if (activeView === "org") {
    return nodePath ? { tree: "org", segments: parseNodePathRefId(nodePath) } : undefined;
  }
  if (!nodePath) {
    const outer = activeView === "system" ? outerPathRef(viewPath, nodeId) : null;
    return outer !== null && modelPaths.has(outer)
      ? { tree: "model", segments: parseNodePathRefId(outer) }
      : undefined;
  }
  const card = segmentsOf(nodePath);
  if (modelPaths.has(nodePathRefId(card))) return { tree: "model", segments: card };
  for (const ref of modelPaths.keys()) {
    const node = parseNodePathRefId(ref);
    if (isPromotedFrom(card, node)) return { tree: "model", segments: node };
  }
  return undefined;
}

const endsWith = (path: readonly string[], tail: readonly string[]) =>
  path.length >= tail.length && tail.every((s, i) => s === path[path.length - tail.length + i]);

/**
 * The node of the merged model that a declaration in one file became, as
 * `nodePathRefId` text; `null` when it became none or several (a service
 * imported into two systems).
 */
export function modelPathOfDeclaration(
  { path, filePath }: DeclaredAt,
  fileByModelPath: ReadonlyMap<string, string>,
  fileByOrgPath: ReadonlyMap<string, string>,
  systemIds: ReadonlySet<string>,
): string | null {
  if (path.tree === "org") {
    const ref = nodePathRefId(path.segments);
    return fileByOrgPath.has(ref) ? ref : null;
  }
  const declaredHere = [...fileByModelPath]
    .filter(([, file]) => file === filePath)
    .map(([ref]) => ({ ref, path: parseNodePathRefId(ref) }));
  // An import moves a node to another system, or to the top level. A node whose
  // parents differ below that is another one of the id.
  const closest = closestPaths(path.segments, declaredHere).filter(
    (node) => endsWith(node.path, path.segments.slice(1)) || endsWith(path.segments, node.path),
  );
  // A stub that an import fills is filed under the import's file, so its own
  // path is looked up too, unless a node of this file holds the whole path. Only
  // below a system, which files declare together: two top-level nodes of one path
  // are two nodes.
  const own = nodePathRefId(path.segments);
  const shared = path.segments.length > 1 && systemIds.has(path.segments[0]);
  if (
    shared &&
    fileByModelPath.has(own) &&
    !closest.some((node) => endsWith(node.path, path.segments))
  ) {
    return own;
  }
  return closest.length === 1 ? closest[0].ref : null;
}
