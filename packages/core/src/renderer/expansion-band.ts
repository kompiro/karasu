/**
 * The services expanded in place on one canvas (#1921): the band each one's domains take
 * and the frame around it. The canvas of a lone system and each system frame of the root
 * (#4096) go through here, so the two cannot drift apart (TPL-219).
 */
import type { KrsEdge, KrsNode } from "../types/ast.js";
import type { ExpandedFrame, FrameCards } from "../view/view-slice.js";
import { assignGroupedLayers, type GroupBand } from "./group-layout.js";
import { systemTier } from "./layer-assignment.js";
import type { MeasureContext } from "./layout-measure.js";
import type { ContainerRect } from "./layout-types.js";

/** Which expanded service holds a card, by the card's id. */
export function expandedServiceOf(
  frames: readonly ExpandedFrame[],
): (cardId: string) => string | null {
  const membership = new Map(
    frames.flatMap((frame) => frame.memberIds.map((id) => [id, frame.containerId] as const)),
  );
  return (cardId) => membership.get(cardId) ?? null;
}

/**
 * Bands the domains of each expanded service together among the collapsed cards beside
 * them, with the two-level layout of Group by. `null` where no service has a domain here.
 */
export function assignExpansionLayers(
  frames: readonly ExpandedFrame[],
  nodes: readonly KrsNode[],
  edges: readonly KrsEdge[],
): ReturnType<typeof assignGroupedLayers> {
  const serviceOf = expandedServiceOf(frames);
  return assignGroupedLayers(
    nodes.map((n) => ({ id: n.id, groupId: serviceOf(n.id), ungroupedRank: systemTier(n) })),
    edges.map((e) => ({ from: e.from, to: e.to })),
    frames.map((frame) => frame.containerId),
  );
}

/** What `buildGroupFrames` titles and marks the frame of an expanded service with. */
export function expansionFrameMeta(
  frames: readonly ExpandedFrame[],
  pathOf: (serviceId: string) => readonly string[],
) {
  return (groupId: string) => {
    const frame = frames.find((f) => f.containerId === groupId);
    if (frame === undefined) return undefined;
    return {
      label: frame.label,
      expanded: true,
      nodeId: frame.containerId,
      nodePath: pathOf(frame.containerId),
    };
  };
}

/**
 * The frames among `containers`, by service id: where an edge ends whose service gave way
 * to its domains, instead of being dropped (#1921). Each also gets a layer, its band's top
 * row, or an edge from an upper tier would be routed as one between two cards of a row.
 */
export function seatExpandedFrames(
  containers: readonly ContainerRect[],
  groupBands: ReadonlyMap<string, GroupBand>,
  layers: Map<string, number>,
): Map<string, ContainerRect> {
  const rects = new Map<string, ContainerRect>();
  for (const container of containers) {
    const { nodeId } = container;
    if (!container.expanded || nodeId === undefined) continue;
    rects.set(nodeId, container);
    const band = groupBands.get(nodeId);
    if (band) layers.set(nodeId, band.min);
  }
  return rects;
}

/**
 * How the cards of one system frame of the root are measured. A domain of an expanded
 * service inherits its annotations; a system's own child inherits nothing.
 */
export function frameMeasureContext(canvas: MeasureContext, cards: FrameCards): MeasureContext {
  return {
    ...canvas,
    effectiveAnnotations: ({ id, annotations }) =>
      annotations.length > 0
        ? annotations
        : [...(cards.splicedCards.get(id)?.serviceAnnotations ?? annotations)],
  };
}
