import type {
  ContainerRect,
  LayoutEdge,
  LayoutNode,
  LayoutResult,
  Rect,
} from "../../renderer/layout-types.js";
import { nodePathRefId } from "../../parser/node-path.js";
import { escapeXml, renderAttrs, renderStyle, type AttrValue } from "./mxgraph-builder.js";
import {
  buildContainerStyle,
  buildEdgeStyle,
  buildNodeStyle,
  formatCellValue,
  type DrawioStyle,
  type NodeKind,
} from "./drawio-style.js";

/** Extra per-id metadata that is not carried by LayoutResult itself. */
export interface DrawioNodeMeta {
  tags?: string[];
  annotations?: string[];
}

/**
 * A page (tab) in the exported .drawio file. Each page is a single rendered view.
 */
export interface DrawioPage {
  /** Unique, stable id used to prefix cell ids so multi-page output has no collisions. */
  id: string;
  /** Human-readable tab label (e.g. "System", "Deploy", "Service: checkout"). */
  name: string;
  layout: LayoutResult;
  /**
   * Optional lookup keyed by node or container id, providing tags and
   * annotations for cells whose LayoutNode/ContainerRect does not carry them.
   * Tags drive the label badges; annotations supplement LayoutNode.annotations.
   */
  metadata?: Map<string, DrawioNodeMeta>;
  /**
   * The same keyed by full path (`nodePathRefId`). A card or frame that knows its
   * path reads its own node's entry here first, so two that share an id do not
   * share one entry's badges (#2934, #4484).
   */
  metadataByPath?: Map<string, DrawioNodeMeta>;
  /** The same for frames, read before the path: two frames can have one path (#4484). */
  frameMetadata?: ReadonlyMap<ContainerRect, DrawioNodeMeta>;
}

export interface DrawioExportInput {
  pages: DrawioPage[];
}

export function exportDrawio(input: DrawioExportInput): string {
  const pageId = idAllocator();
  const pagesXml = input.pages.map((page) => renderPage(page, pageId(page.id))).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="karasu" type="export">\n${pagesXml}\n</mxfile>\n`;
}

/**
 * Spells ids for the pages of a file or the cells of a page, never the same one
 * twice: draw.io finds a cell's parent and an edge's ends by id, so a shared one
 * attaches them to the wrong cell. Letters and digits of every script stay, so
 * an id is readable and two Japanese ids of one length differ (`sanitizeId`
 * turns both into the same run of `_`). Ids that still come out alike (`a.b` and
 * `a/b`, or a service named after its system) keep the plain id for the first
 * and number each later one.
 */
function idAllocator(): (raw: string) => string {
  const used = new Set<string>();
  return (raw) => {
    const plain = raw.replace(/[^\p{L}\p{M}\p{N}_-]/gu, "_");
    let id = plain;
    for (let n = 2; used.has(id); n++) id = `${plain}_${n}`;
    used.add(id);
    return id;
  };
}

function renderPage(page: DrawioPage, pageId: string): string {
  const { width, height } = page.layout;
  const diagramAttrs = renderAttrs({ id: pageId, name: page.name });
  const graphAttrs = renderAttrs({
    dx: Math.max(width, 800),
    dy: Math.max(height, 600),
    grid: 1,
    gridSize: 10,
    guides: 1,
    tooltips: 1,
    connect: 1,
    arrows: 1,
    fold: 1,
    page: 1,
    pageScale: 1,
    pageWidth: 850,
    pageHeight: 1100,
    math: 0,
    shadow: 0,
  });

  const cells = buildCellsForPage(page, pageId);
  const cellsXml = cells.map((c) => renderCell(c)).join("\n");

  return [
    `  <diagram${diagramAttrs}>`,
    `    <mxGraphModel${graphAttrs}>`,
    `      <root>`,
    `        <mxCell id="${pageId}-0" />`,
    `        <mxCell id="${pageId}-1" parent="${pageId}-0" />`,
    cellsXml,
    `      </root>`,
    `    </mxGraphModel>`,
    `  </diagram>`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Cell construction
// ---------------------------------------------------------------------------

interface Cell {
  id: string;
  parent: string;
  value: string;
  style: DrawioStyle;
  vertex?: boolean;
  edge?: boolean;
  source?: string;
  target?: string;
  geometry: Rect | "edge";
  /** Custom attributes preserved for round-trip tooling (data-karasu-*). */
  customAttrs?: Record<string, AttrValue>;
}

/** A cell an edge can end on: the key the edge's own id spells, and the cell. */
interface EdgeEnd {
  key: string;
  cellId: string;
  rect: Rect;
}

function buildCellsForPage(page: DrawioPage, pageId: string): Cell[] {
  const rootParent = `${pageId}-1`;
  const cells: Cell[] = [];

  const allocate = idAllocator();
  const newCellId = (raw: string): string => `${pageId}-${allocate(raw)}`;
  // The two root cells `renderPage` writes.
  allocate("0");
  allocate("1");

  // Containers: sort by area descending so larger (outer) containers come first,
  // letting inner containers/nodes reference them as parents.
  const sortedContainers = [...page.layout.containers].sort(
    (a, b) => b.width * b.height - a.width * a.height,
  );

  const metaOf = (id: string, path: readonly string[] | undefined): DrawioNodeMeta | undefined =>
    (path !== undefined ? page.metadataByPath?.get(nodePathRefId(path)) : undefined) ??
    page.metadata?.get(id);

  // By container, not by its id: a service can be named after the system around it.
  const containerCellIds = new Map<ContainerRect, string>();
  const parentCellId = (parent: ContainerRect | null): string =>
    (parent && containerCellIds.get(parent)) ?? rootParent;

  const endsById = new Map<string, EdgeEnd[]>();
  const addEnd = (end: EdgeEnd): void => {
    endsById.set(end.key, [...(endsById.get(end.key) ?? []), end]);
  };

  for (const container of sortedContainers) {
    const parentContainer = findEnclosingContainer(container, sortedContainers);
    const id = newCellId(container.id);
    containerCellIds.set(container, id);
    addEnd({ key: container.id, cellId: id, rect: container });

    const meta = page.frameMetadata?.get(container) ?? metaOf(container.id, container.path);
    const style = buildContainerStyle({
      ghost: container.ghost,
      ghostBand: container.ghostBand !== undefined,
    });
    cells.push({
      id,
      parent: parentCellId(parentContainer),
      value: formatCellValue({
        label: container.label,
        annotations: meta?.annotations,
        tags: meta?.tags,
      }),
      style,
      vertex: true,
      geometry: geometryWithin(container, parentContainer),
      customAttrs: buildContainerCustomAttrs(container.id, meta),
    });
  }

  // A card's cell key is its bare id, except where the layout keys cards by
  // more than their id: the multi-system root keys them by (system, id), so two
  // systems' `Api` cards are both on the page and need two cells (#2934). There
  // every card takes the key from its path (`Shop.Api`), whether or not its id
  // is shared, so a cell id does not change when a same-named node is added
  // elsewhere (the reason ADR-2714 keyed deploy containers by path outright).
  const cardByMapKey = new Map<string, EdgeEnd>();
  for (const [mapKey, node] of page.layout.nodes) {
    const cellKey =
      node.path !== undefined && mapKey !== node.id ? nodePathRefId(node.path) : node.id;
    const id = newCellId(cellKey);
    cardByMapKey.set(mapKey, { key: cellKey, cellId: id, rect: node });
    addEnd({ key: node.id, cellId: id, rect: node });
    const enclosing = findEnclosingContainer(node, sortedContainers);

    const nodeKind = node.kind as NodeKind;
    const meta = metaOf(node.id, node.path ?? node.sourcePath);
    const annotations = node.annotations ?? meta?.annotations;
    // A card carries the tags of the node it is drawn from. Another node can have its path.
    const tags = node.tags ?? meta?.tags;
    cells.push({
      id,
      parent: parentCellId(enclosing),
      value: formatCellValue({ label: node.label, kind: nodeKind, annotations, tags }),
      style: buildNodeStyle({
        kind: nodeKind,
        annotations,
        ghost: node.ghost,
      }),
      vertex: true,
      geometry: geometryWithin(node, enclosing),
      customAttrs: buildNodeCustomAttrs(node, tags),
    });
  }

  // An endpoint resolves through the map key the edge carries when it has one
  // (every edge of the multi-system root, #2934, #4139), else by bare id. An id
  // can name a frame as well as a card: every deploy edge joins two containers,
  // and a drill-down's caller points at the frame it drilled into. The one whose
  // outline is nearest is meant, as the end sits on it.
  const endpointCell = (
    bare: string,
    mapKey: string | undefined,
    point: LayoutEdge["fromPoint"],
  ): EdgeEnd | undefined => {
    if (mapKey !== undefined) return cardByMapKey.get(mapKey);
    const away = (end: EdgeEnd): number => distanceToOutline(point, end.rect);
    return endsById.get(bare)?.reduce((a, b) => (away(b) < away(a) ? b : a));
  };
  for (const edge of page.layout.edges) {
    const from = endpointCell(edge.from, edge.fromKey, edge.fromPoint);
    const to = endpointCell(edge.to, edge.toKey, edge.toPoint);
    // Skip edges whose endpoints aren't rendered on this page.
    if (from === undefined || to === undefined) continue;
    cells.push({
      // Several edges may join the same two cards (a sync and an async one, two
      // paths into one service); each gets its own id.
      id: newCellId(`edge-${from.key}->${to.key}`),
      parent: rootParent,
      value: edge.label ?? "",
      style: buildEdgeStyle({ ghost: edge.ghost, cyclic: edge.cyclic }),
      edge: true,
      source: from.cellId,
      target: to.cellId,
      geometry: "edge",
      customAttrs: buildEdgeCustomAttrs(edge),
    });
  }

  return cells;
}

/**
 * A cell's geometry as mxGraph stores it: relative to the origin of its parent
 * cell, so absolute only for a cell at the root. Containers nest as well as
 * nodes, and both go through here (#3884).
 */
function geometryWithin(rect: Rect, parent: ContainerRect | null): Rect {
  return {
    x: rect.x - (parent?.x ?? 0),
    y: rect.y - (parent?.y ?? 0),
    width: rect.width,
    height: rect.height,
  };
}

function buildNodeCustomAttrs(node: LayoutNode, tags?: string[]): Record<string, AttrValue> {
  const attrs: Record<string, AttrValue> = {
    "data-karasu-id": node.id,
    "data-karasu-kind": node.kind,
  };
  if (node.annotations && node.annotations.length > 0) {
    attrs["data-karasu-annotations"] = node.annotations.join(",");
  }
  if (tags && tags.length > 0) {
    attrs["data-karasu-tags"] = tags.join(",");
  }
  if (node.ghost) {
    attrs["data-karasu-ghost"] = "1";
  }
  return attrs;
}

function buildContainerCustomAttrs(
  id: string,
  meta: DrawioNodeMeta | undefined,
): Record<string, AttrValue> {
  const attrs: Record<string, AttrValue> = {
    "data-karasu-id": id,
    "data-karasu-kind": "container",
  };
  if (meta?.annotations && meta.annotations.length > 0) {
    attrs["data-karasu-annotations"] = meta.annotations.join(",");
  }
  if (meta?.tags && meta.tags.length > 0) {
    attrs["data-karasu-tags"] = meta.tags.join(",");
  }
  return attrs;
}

function buildEdgeCustomAttrs(edge: LayoutEdge): Record<string, AttrValue> | undefined {
  const attrs: Record<string, AttrValue> = {
    "data-karasu-edge-from": edge.from,
    "data-karasu-edge-to": edge.to,
  };
  if (edge.domainEdges && edge.domainEdges.length > 0) {
    attrs["data-karasu-aggregated"] = edge.domainEdges
      .map((d) => `${d.fromDomainId}->${d.toDomainId}`)
      .join(",");
  }
  return attrs;
}

/**
 * Find the smallest container that strictly contains `rect`, a card or another
 * container. Returns null if nothing does.
 */
function findEnclosingContainer(rect: Rect, all: ContainerRect[]): ContainerRect | null {
  let best: ContainerRect | null = null;
  let bestArea = Infinity;
  for (const candidate of all) {
    if (!rectContains(candidate, rect)) continue;
    const area = candidate.width * candidate.height;
    if (area < bestArea) {
      best = candidate;
      bestArea = area;
    }
  }
  return best;
}

/** How far a point is from the border of a rect, on either side of it. */
function distanceToOutline(p: LayoutEdge["fromPoint"], r: Rect): number {
  const inside = Math.min(p.x - r.x, r.x + r.width - p.x, p.y - r.y, r.y + r.height - p.y);
  if (inside >= 0) return inside;
  const dx = Math.max(r.x - p.x, 0, p.x - r.x - r.width);
  const dy = Math.max(r.y - p.y, 0, p.y - r.y - r.height);
  return Math.hypot(dx, dy);
}

function rectContains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height &&
    !(
      inner.x === outer.x &&
      inner.y === outer.y &&
      inner.width === outer.width &&
      inner.height === outer.height
    )
  );
}

// ---------------------------------------------------------------------------
// Cell serialisation
// ---------------------------------------------------------------------------

function renderCell(cell: Cell): string {
  const attrs: Record<string, AttrValue> = {
    id: cell.id,
    value: cell.value,
    style: renderStyle(cell.style),
    parent: cell.parent,
  };
  if (cell.vertex) attrs.vertex = true;
  if (cell.edge) {
    attrs.edge = true;
    attrs.source = cell.source;
    attrs.target = cell.target;
  }

  const customAttrs = cell.customAttrs
    ? Object.entries(cell.customAttrs)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
        .join("")
    : "";

  const openTag = `        <mxCell${renderAttrs(attrs)}${customAttrs}>`;
  const geomTag =
    cell.geometry === "edge"
      ? `          <mxGeometry relative="1" as="geometry" />`
      : `          <mxGeometry${renderAttrs({
          x: cell.geometry.x,
          y: cell.geometry.y,
          width: cell.geometry.width,
          height: cell.geometry.height,
        })} as="geometry" />`;
  const closeTag = `        </mxCell>`;
  return `${openTag}\n${geomTag}\n${closeTag}`;
}
