/**
 * Folds the frames of an entity view's ghost band to one card each (#4541). A frame holds
 * the foreign entities of one domain on one side of the focus, so a domain that stands on
 * both sides keeps a card on each.
 */
import { unionEdgeFacets } from "../types/ast.js";
import type { GhostEntity, ViewSlice } from "../view/view-slice.js";
import { foldedEdge, type CardEdge } from "./card-edge.js";
import { makeStubNode } from "./collapse-stub.js";
import { mergedLine, type FoldedCard } from "./folded-relations.js";
import type { BandItem } from "./ghost-band.js";
import { bandSidesOf, ghostFrameId, type BandSide } from "./ghost-side.js";
import { GROUP_STUB_TAG, groupStubId } from "./group-collapse.js";
import { foldCardFacets } from "./layout-grouping.js";
import type { LayoutOptions } from "./layout-types.js";

/** One frame of the band. */
interface GhostFrame {
  id: string;
  side: BandSide;
  members: GhostEntity[];
}

/** The frames an entity view draws around its foreign entities: one alone has none. */
export function ghostFramesOf(
  slice: Pick<ViewSlice, "ghostEntities" | "ghostEntityEdges">,
): GhostFrame[] {
  const sides = bandSidesOf(new Set(slice.ghostEntities.map((g) => g.key)), slice.ghostEntityEdges);
  const frames = new Map<string, GhostFrame>();
  for (const ghost of slice.ghostEntities) {
    const side = sides.get(ghost.key)!;
    const id = ghostFrameId(side, ghost.parentDomainId);
    const frame = frames.get(id) ?? { id, side, members: [] };
    frame.members.push(ghost);
    frames.set(id, frame);
  }
  return [...frames.values()].filter((frame) => frame.members.length > 1);
}

/** What the band of an entity view holds, and the lines to it. */
interface GhostBandContent {
  items: BandItem[];
  edges: CardEdge[];
  /** The selected facets of the members of each folded card, by its id. */
  facets: Map<string, string[]> | undefined;
}

function foldedItem({ id, side, members }: GhostFrame): BandItem {
  const { parentDomainId: groupId, parentDomainLabel: groupLabel } = members[0];
  const key = groupStubId(id);
  const node: FoldedCard = {
    ...makeStubNode({
      id: key,
      kind: "service",
      label: `${groupLabel} (${members.length})`,
      tags: [GROUP_STUB_TAG],
    }),
    // A relation between two foreign entities is on neither's side of this view.
    folded: { groupId: id, inside: 0 },
  };
  return { node, key, groupId, groupLabel, side };
}

/** One line for the relations of each pair of cards and arrow kind that a fold brings together. */
function foldLines(slice: ViewSlice, cardOf: (key: string) => string): CardEdge[] {
  const labels = new Map([
    ...slice.childNodes.map((node) => [node.id, node.label ?? node.id] as const),
    ...slice.ghostEntities.map(({ key, node }) => [key, node.label ?? node.id] as const),
  ]);
  const lines: (CardEdge | { stub: CardEdge; relations: CardEdge[] })[] = [];
  const folded = new Map<string, { stub: CardEdge; relations: CardEdge[] }>();
  for (const edge of slice.ghostEntityEdges) {
    const from = cardOf(edge.from);
    const to = cardOf(edge.to);
    if (from === edge.from && to === edge.to) {
      lines.push(edge);
      continue;
    }
    const pair = JSON.stringify([from, to, edge.kind]);
    const line = folded.get(pair);
    if (line) {
      line.relations.push(edge);
      const facets = unionEdgeFacets(line.stub.facets, edge.facets);
      if (facets !== undefined && facets.length > 0) line.stub.facets = facets;
      continue;
    }
    const first = { stub: foldedEdge(edge, from, to), relations: [edge] };
    folded.set(pair, first);
    lines.push(first);
  }
  return lines.map((line) =>
    "stub" in line
      ? mergedLine(line.stub, line.relations, (id) => labels.get(id) ?? id, undefined)
      : line,
  );
}

/** The band of an entity view with the frames in `collapsedGhostFrames` folded. */
export function ghostEntityBand(
  slice: ViewSlice,
  options: Pick<
    LayoutOptions,
    "collapsedGhostFrames" | "facetMembership" | "facetMembershipByPath" | "facetOrder"
  >,
): GhostBandContent {
  const { collapsedGhostFrames: collapsed } = options;
  const frames = collapsed?.size
    ? ghostFramesOf(slice).filter((frame) => collapsed.has(frame.id))
    : [];
  const folded = new Map(
    frames.flatMap((frame) => {
      const item = foldedItem(frame);
      return frame.members.map((member) => [member.key, item] as const);
    }),
  );
  const cardOf = (key: string) => folded.get(key)?.key ?? key;
  const items = slice.ghostEntities.map(
    ({ node, key, path, parentDomainId, parentDomainLabel }): BandItem =>
      folded.get(key) ?? {
        node,
        key,
        sourcePath: path,
        groupId: parentDomainId,
        groupLabel: parentDomainLabel,
      },
  );
  const paths = new Map(slice.ghostEntities.map(({ key, path }) => [key, path]));
  return {
    items: [...new Set(items)],
    edges: folded.size > 0 ? foldLines(slice, cardOf) : slice.ghostEntityEdges,
    facets: foldCardFacets(
      slice.ghostEntities.map(({ key }) => ({ id: key })),
      options,
      cardOf,
      (key) => paths.get(key) ?? [key],
    ),
  };
}
