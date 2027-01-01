import {
  closestPaths,
  nodePathRefId,
  parseNodePathRefId,
  modelPathAmong,
  type DeclaredPath,
  type SystemOfPath,
} from "@karasu-tools/core";
import type { ActiveView, HighlightAttribute } from "../state/app-reducer.js";
import type { DeclaredAt } from "../viewer/vscode/protocol.js";

/**
 * Which card stands for which node (#2935). A ghost's `data-source-node-path` is
 * its node's path. A card's `data-node-path` is the level on screen plus its id,
 * so it differs from the node's path in the model where a `resource` is drawn
 * next to its usecase, without the usecase's segment. Every reader of the two
 * goes through this module.
 */

/**
 * The path of an Outline row as `nodePathRefId` text, in the one spelling its node
 * has on a card and in the model's indexes. `roots` are the Outline's top rows.
 */
export function modelPathRef(path: readonly string[], roots: readonly SystemOfPath[]): string {
  return nodePathRefId(modelPathAmong(roots, path));
}

/** The path a card says it stands for, as it is written on it. */
export function cardPathOf(card: Element): string | null {
  return card.getAttribute("data-node-path") ?? card.getAttribute("data-source-node-path");
}

/**
 * The level inside a card. Its `data-node-path` names the one node it stands for
 * (#2917); without it, use the viewPath the bare-id index resolved, and last
 * append the id to the current path.
 */
export function levelInsideCard(
  card: Element,
  nodeId: string,
  nodeMetadata: ReadonlyMap<string, { viewPath?: string[] }>,
  viewPath: readonly string[],
): string[] {
  const nodePath = card.getAttribute("data-node-path");
  if (nodePath !== null) return parseNodePathRefId(nodePath);
  return nodeMetadata.get(nodeId)?.viewPath ?? [...viewPath, nodeId];
}

/** Whether the path a card carries is the node's own, not one it is only drawn for. */
export function isCardOf(card: Element, nodePath: string): boolean {
  const path = cardPathOf(card);
  return (
    path !== null &&
    nodePathRefId(parseNodePathRefId(path)) === nodePathRefId(parseNodePathRefId(nodePath))
  );
}

/** The id of a card's node. The card's own may be a key, as a ghost's is (#4038, #4345). */
export function ownIdOf(cardId: string, nodePath: string | null): string {
  return (nodePath === null ? undefined : parseNodePathRefId(nodePath).at(-1)) ?? cardId;
}

/**
 * Whether `card` is an entity's. In the usecase view, a resource may have the id and the
 * path of an entity, whose own card only the entity view draws (#4532).
 */
export const isEntityCard = (card: Element): boolean =>
  card.getAttribute("data-node-kind") === "entity";

/** Whether a card at `card` can stand for a `resource` at `node`, whose usecase it leaves out. */
function isPromotedFrom(card: readonly string[], node: readonly string[]): boolean {
  return (
    card.length < node.length &&
    card[card.length - 1] === node[node.length - 1] &&
    card.slice(0, -1).every((segment, i) => segment === node[i])
  );
}

/**
 * The path whose details a click on `card` opens: `null` when the card has only
 * its id to go by, `undefined` when it has no details. Those of a ghost are found
 * by its path alone, as its id may be a key, or another node's (#2935, #4345); one
 * that a compare draws as removed has none.
 */
export function detailsPathOf(
  card: Element,
  detailsByPath: ReadonlyMap<string, unknown>,
): string | null | undefined {
  // Its path may be that of a node which took its place.
  if (card.getAttribute("data-diff-state") === "removed") return undefined;
  const ghost = card.getAttribute("data-source-node-path");
  if (ghost === null) return card.getAttribute("data-node-path");
  return detailsByPath.has(ghost) ? ghost : undefined;
}

/**
 * The elements of `root` that stand for the node: a service on both sides of the
 * view has a ghost on each (#4347). Without `nodePath` the sender knew no single
 * node, and the first element of the id is taken; with it, a card of the id that
 * stands for another node is not.
 */
export function findNodeCards(
  root: Element,
  nodeId: string,
  attribute: HighlightAttribute,
  nodePath: string | null,
): readonly Element[] {
  const ofId = `[${attribute}="${CSS.escape(nodeId)}"]`;
  if (nodePath === null) return [...root.querySelectorAll(ofId)].slice(0, 1);
  const node = parseNodePathRefId(nodePath);
  const ref = nodePathRefId(node);
  // Every ghost too: its id may be a key (#4038), which only its path sees through.
  const cards = [...root.querySelectorAll(`${ofId}, [data-source-node-path]`)].flatMap((card) => {
    const path = cardPathOf(card);
    return path === null ? [] : [{ card, path: parseNodePathRefId(path) }];
  });
  const own = cards.filter(({ path }) => nodePathRefId(path) === ref);
  if (own.length > 0) return own.map(({ card }) => card);
  return cards
    .filter(
      ({ card, path }) =>
        card.getAttribute("data-node-kind") === "resource" && isPromotedFrom(path, node),
    )
    .slice(0, 1)
    .map(({ card }) => card);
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
  /** What {@link cardPathOf} reads, or a deploy container's `data-realized-node-path`. */
  nodePath: string | null | undefined;
}

/**
 * The node a card stands for, the reverse of {@link findNodeCards}. `undefined`
 * when the card names no single node of the model (one that compare mode shows as
 * removed names none), and the id is all there is.
 * `modelPaths` holds every logical node of the model, in declaration order: of
 * the usecases that share one `resource` card, the first is taken.
 */
export function declaredPathOfCard(
  { activeView, nodePath }: CardOnScreen,
  modelPaths: ReadonlyMap<string, string>,
): DeclaredPath | undefined {
  if (activeView === "org") {
    return nodePath ? { tree: "org", segments: parseNodePathRefId(nodePath) } : undefined;
  }
  if (!nodePath) return undefined;
  const card = parseNodePathRefId(nodePath);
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
