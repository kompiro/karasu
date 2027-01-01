/**
 * The focus canvas (#3022 slice B, #3031): a second canvas, opened over the
 * preview, that shows one edge or one node's neighbourhood with every label in
 * full.
 *
 * The main canvas truncates labels and leaves off the ones it cannot seat
 * (slice A). This is the tier that discloses them: only the cards in question
 * are on it, so every label fits, wrapped, beside its own line.
 *
 * Everything here is a pure function of the SVG already on screen. Cards are
 * copies of the `[data-node-id]` groups; edges come from the edge groups'
 * `data-edge-from` / `data-edge-to` / `data-edge-label` (ADR-1554). Core renders
 * nothing new, and the scope is the level the reader is looking at (TPL-1223).
 *
 * Sizes come from attributes and `estimateTextWidth`, never from `getBBox()` or
 * a canvas `measureText()`: the same input lays out the same way in every
 * runtime, and the unit tests can count collisions on what they get back.
 */

import { cardPorts, medallionRise, spreadPorts } from "./ports.js";
import type { Box, CardBox, Focus, FocusCard, FocusEdge, FocusSource } from "./focus-types.js";
import { CARD_EDGE, cardKeyOf, edgeEndOf } from "./edge-selectors.js";
import { cardPathOf } from "../../utils/node-card.js";
import { cardBox } from "./card-box.js";
import { drillButton, drillRoom, readDrill } from "./drill-button.js";
import {
  infoButton,
  lineInfoButton,
  lineInfoKey,
  readInfo,
  type InfoOptions,
} from "./info-button.js";
import { LISTED_LABEL, readEdgeDetails } from "../../utils/edge-detail.js";
import { LABEL_FONT, escapeXml, labelDrawnWidth } from "./label.js";
import { LINE_HEIGHT, laneOf, lanesHeight, roomOf, stackLanes, type Lane } from "./lane.js";
import { levelLane, type Point } from "./lane-path.js";

const PAD = 28;
/** Label block top, below the lane top. */
const LABEL_TOP = 4;
const ROW_GAP = 18;
/** Card side to the start of a label. */
const NEAR = 18;
/** Room for a lane to ease onto a card port that is not level with it. */
const EASE = 40;
/** Room for lanes to fan into the centre card's side. */
const FAN = 84;
/** Width of the invisible band along a lane that takes a press (#3180). */
const LANE_HIT_WIDTH = 12;
/** How far the invisible area behind a lane's label reaches past the text. */
const LABEL_HIT_PAD = 3;

/** One edge as drawn on a focus canvas. */
interface DrawnLane {
  from: string;
  to: string;
  /** The label block, or null for an unlabelled edge. */
  label: Box | null;
  lines: string[];
  /** The line, sampled densely enough to test what it passes through. */
  points: Point[];
}

export interface FocusDrawing {
  svg: string;
  width: number;
  height: number;
  cards: { id: string; box: Box }[];
  /** The buttons that open the level of a card, each by its card. */
  drills: { id: string; box: Box }[];
  /** The buttons that open the details of a line, by its place in the source's edges. */
  infos: { edge: number; box: Box }[];
  lanes: DrawnLane[];
  /** Edges into the focused node, and out of it. Both 0 for an edge focus. */
  incoming: number;
  outgoing: number;
}

// ── Reading the main canvas ──────────────────────────────────────────────────

/** The attributes that name a card or control, or make it a button. */
const IDENTITY = /^(data-.*|role|tabindex|aria-label)$/;

/**
 * Strips what makes a copy answer as part of the main canvas: every `data-*`
 * attribute (the card's id and path, and its controls such as
 * `data-info-button`), and the classes the pane toggles on cards. Queries that
 * find cards or controls by attribute then find only the originals. Its controls are
 * no buttons there either (#4495): the copy is part of a button, and what the canvas
 * answers it draws over the copy (`infoButton`).
 */
function stripIdentity(el: Element): void {
  for (const node of [el, ...el.querySelectorAll("*")]) {
    for (const name of node.getAttributeNames()) {
      if (IDENTITY.test(name)) node.removeAttribute(name);
    }
  }
  el.removeAttribute("class");
}

/**
 * Reads the cards and edges of a rendered diagram; other markup is an empty source.
 */
export function readFocusSource(svgMarkup: string): FocusSource {
  const empty: FocusSource = {
    cards: new Map(),
    keysOfPath: new Map(),
    edges: [],
    background: null,
  };
  if (!svgMarkup.trimStart().startsWith("<svg")) return empty;
  // XML reads a line break in an attribute as a space, which would run the Markdown of a
  // description together. The page, which reads the diagram as HTML, keeps them.
  const markup = svgMarkup.replace(/ data-edge-description="[^"]*"/g, (attribute) =>
    attribute.replace(/\r?\n/g, "&#10;").replaceAll("\t", "&#9;"),
  );
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const root = doc.documentElement;
  if (root.nodeName !== "svg") return empty;
  const serializer = new XMLSerializer();

  const cards = new Map<string, FocusCard>();
  const keysOfPath = new Map<string, string[]>();
  for (const g of root.querySelectorAll("[data-node-id]")) {
    const id = cardKeyOf(g);
    if (!id) continue;
    const nodePath = cardPathOf(g);
    keysOfPath.set(nodePath ?? id, [...(keysOfPath.get(nodePath ?? id) ?? []), id]);
    if (cards.has(id)) continue;
    const box = cardBox(g);
    if (!box || box.width <= 0 || box.height <= 0) continue;
    const copy = g.cloneNode(true) as Element;
    stripIdentity(copy);
    cards.set(id, {
      id,
      path: nodePath,
      drill: readDrill(g),
      info: readInfo(g),
      removed: g.getAttribute("data-diff-state") === "removed",
      name: g.querySelector("text")?.textContent?.trim() || id,
      markup: serializer.serializeToString(copy),
      box: { ...box, rise: medallionRise(g) },
    });
  }

  const edges: FocusEdge[] = [];
  for (const g of root.querySelectorAll(CARD_EDGE)) {
    const line = g.querySelector(":scope > :is(path, line, polyline):not(.krs-edge__hitline)");
    // An aggregated edge has its text in a group of its own, the one a click opens.
    const text = g.querySelector(`:scope > text, :scope > ${LISTED_LABEL} > text`);
    const stroke = line?.getAttribute("stroke") ?? "#94A3B8";
    const cue = text?.querySelector(".krs-edge__cue")?.textContent?.length ?? 0;
    edges.push({
      from: edgeEndOf(g, "from") ?? "",
      to: edgeEndOf(g, "to") ?? "",
      kind: g.getAttribute("data-edge-kind") === "async" ? "async" : "sync",
      details: readEdgeDetails(g),
      // A synthetic label (`W`, `N domain edges`) is not on the group as an attribute
      // (ADR-1554): read what the canvas drew, less a paired half's arrow (#3027).
      label: g.getAttribute("data-edge-label") ?? (text?.textContent ?? "").slice(cue),
      stroke,
      dash: line?.getAttribute("stroke-dasharray") ?? null,
      textFill: text?.getAttribute("fill") ?? stroke,
    });
  }

  const background = root.querySelector(":scope > rect")?.getAttribute("fill") ?? null;
  return { cards, keysOfPath, edges, background };
}

/** Whether `focus` can be drawn from `source`: every card it needs is there. */
export function canFocus(source: FocusSource, focus: Focus): boolean {
  if (focus.kind === "node") return source.cards.has(focus.id);
  return (
    focus.from !== focus.to &&
    source.cards.has(focus.from) &&
    source.cards.has(focus.to) &&
    source.edges.some((e) => e.from === focus.from && e.to === focus.to)
  );
}

/** The edges a node focus draws: every edge into or out of `id`, self-loops aside. */
export function edgesOf(
  source: FocusSource,
  id: string,
): { incoming: FocusEdge[]; outgoing: FocusEdge[] } {
  const usable = source.edges.filter(
    (e) => e.from !== e.to && source.cards.has(e.from) && source.cards.has(e.to),
  );
  return {
    incoming: usable.filter((e) => e.to === id),
    outgoing: usable.filter((e) => e.from === id),
  };
}

/** The edges an edge focus draws: every one between the two cards, in either direction. */
export const edgesBetween = (source: FocusSource, a: string, b: string): FocusEdge[] =>
  source.edges.filter((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));

/** How many edges a node's focus canvas draws: the number the `Relations` entries show. */
export function relationsCount(source: FocusSource, id: string): number {
  const { incoming, outgoing } = edgesOf(source, id);
  return incoming.length + outgoing.length;
}

/** One neighbour, with every edge between it and the focused node in one direction. */
interface Row {
  id: string;
  lanes: Lane[];
  height: number;
  size: CardBox;
  /** The height of the card with the button under it, on one that needs the room. */
  cardHeight: number;
}

const laneCount = (rows: Row[]) => rows.reduce((sum, r) => sum + r.lanes.length, 0);
const stackHeight = (rows: Row[]) =>
  rows.reduce((sum, r) => sum + r.height, 0) + Math.max(0, rows.length - 1) * ROW_GAP;
const columnWidth = (rows: Row[]) => Math.max(0, ...rows.map((r) => r.size.width));

function rowsOf(
  source: FocusSource,
  edges: FocusEdge[],
  neighbour: (e: FocusEdge) => string,
  controls: CardControls,
): Row[] {
  const rows = new Map<string, Row>();
  for (const edge of edges) {
    const id = neighbour(edge);
    const card = source.cards.get(id)!;
    const row = rows.get(id) ?? {
      id,
      lanes: [],
      height: 0,
      size: card.box,
      cardHeight: card.box.height + drillRoom(card, controls.drillLabel),
    };
    row.lanes.push(laneOf(edge, controls.info !== null));
    rows.set(id, row);
  }
  for (const row of rows.values()) row.height = Math.max(row.cardHeight, lanesHeight(row.lanes));
  return [...rows.values()];
}

// ── Drawing ──────────────────────────────────────────────────────────────────

/** The controls that stand on the cards, and beside the lines. */
interface CardControls {
  /** What the one that opens a card's own level says; null for none. */
  drillLabel: string | null;
  /** Null when nothing opens its details. */
  info: InfoOptions | null;
}

class Canvas {
  readonly parts: string[] = [];
  readonly cards: { id: string; box: Box }[] = [];
  readonly drills: { id: string; box: Box }[] = [];
  readonly infos: { edge: number; box: Box }[] = [];
  private readonly infoKeys: string[] = [];
  readonly lanes: DrawnLane[] = [];
  private readonly markers = new Map<string, string>();

  constructor(
    private readonly source: FocusSource,
    private readonly idPrefix: string,
    /** The card the canvas is about, which a press does not move away from. */
    private readonly current: string | null,
    /** Whether a lane is a control (it moves to that pair). True on a node's canvas. */
    private readonly lanesAct: boolean,
    private readonly controls: CardControls,
  ) {}

  /** `side` is the column of a neighbour, which may stand in both. */
  card(id: string, x: number, y: number, side: "in" | "out" | "" = ""): void {
    const card = this.source.cards.get(id)!;
    const box = { x, y, width: card.box.width, height: card.box.height };
    this.cards.push({ id, box });
    // A card that moves the focus is a button, which the keyboard reaches (#3057).
    const control =
      id === this.current ? "" : ` tabindex="0" role="button" aria-label="${escapeXml(card.name)}"`;
    this.parts.push(
      `<g class="focus-canvas__card" data-focus-node="${escapeXml(id)}" data-focus-side="${side}"${control} transform="translate(${x - card.box.x} ${y - card.box.y})">${card.markup}</g>`,
    );
    this.parts.push(infoButton(card, box, this.controls.info, side));
    const button = drillButton(card, box, this.controls.drillLabel, side);
    if (!button) return;
    this.drills.push({ id, box: button.box });
    this.parts.push(button.markup);
  }

  lane(lane: Lane, line: { d: string; points: Point[] }, start: number, top: number): void {
    const { edge, lines } = lane;
    const labelX = start + lane.indent;
    const marker = this.marker(edge.stroke);
    const dash = edge.dash ? ` stroke-dasharray="${escapeXml(edge.dash)}"` : "";
    let text = "";
    let label: Box | null = null;
    if (lines.length > 0) {
      const blockTop = top + LABEL_TOP;
      label = {
        x: labelX,
        y: blockTop,
        width: Math.max(...lines.map(labelDrawnWidth)),
        height: lines.length * LINE_HEIGHT,
      };
      const spans = lines
        .map(
          (l, i) =>
            `<tspan x="${labelX}" y="${blockTop + (i + 1) * LINE_HEIGHT - 4}">${escapeXml(l)}</tspan>`,
        )
        .join("");
      text = `<text class="focus-canvas__label" fill="${escapeXml(edge.textFill)}" font-size="${LABEL_FONT}px" font-family="sans-serif">${spans}</text>`;
    }
    this.lanes.push({ from: edge.from, to: edge.to, label, lines, points: line.points });
    const nameOf = (id: string) => this.source.cards.get(id)?.name ?? id;
    const name = `${nameOf(edge.from)} → ${nameOf(edge.to)}${edge.label ? `: ${edge.label}` : ""}`;
    const control = this.lanesAct
      ? ` tabindex="0" role="button" aria-label="${escapeXml(name)}"`
      : "";
    // SVG hit-tests a `fill="none"` path on its 1.5px stroke and a text on its
    // glyphs, so a lane that acts took a press only there: between two words
    // or two lines of its label the press fell through to the background
    // (#3180). Invisible hit areas behind the drawing: a band along the line
    // and the whole label block.
    const hit = this.lanesAct
      ? `<path class="focus-canvas__lane-hit" d="${line.d}" fill="none" stroke="transparent" stroke-width="${LANE_HIT_WIDTH}"/>` +
        (label
          ? `<rect class="focus-canvas__lane-hit" x="${label.x - LABEL_HIT_PAD}" y="${label.y - LABEL_HIT_PAD}" width="${label.width + LABEL_HIT_PAD * 2}" height="${label.height + LABEL_HIT_PAD * 2}" fill="transparent"/>`
          : "")
      : "";
    this.parts.push(
      `<g class="focus-canvas__lane" data-focus-from="${escapeXml(edge.from)}" data-focus-to="${escapeXml(edge.to)}"${control}>` +
        hit +
        `<path d="${line.d}" fill="none" stroke="${escapeXml(edge.stroke)}" stroke-width="1.5"${dash} marker-end="url(#${marker})"/>` +
        `${text}</g>`,
    );
    if (lane.indent > 0)
      this.lineInfo(edge, { x: start, y: top + LABEL_TOP + LINE_HEIGHT / 2 }, name);
  }

  private lineInfo(edge: FocusEdge, at: Point, name: string): void {
    const index = this.source.edges.indexOf(edge);
    const key = lineInfoKey(edge);
    const nth = this.infoKeys.filter((k) => k === key).length;
    this.infoKeys.push(key);
    const label = this.controls.info!.name(name);
    const { box, markup } = lineInfoButton(edge, index, nth, at, label);
    this.infos.push({ edge: index, box });
    this.parts.push(markup);
  }

  /** One arrowhead per line colour, 8 times the 1.5px line whatever CSS widens it to (#3495). */
  private marker(stroke: string): string {
    let id = this.markers.get(stroke);
    if (!id) {
      id = `${this.idPrefix}arrow-${this.markers.size}`;
      this.markers.set(stroke, id);
    }
    return id;
  }

  finish(width: number, height: number, incoming: number, outgoing: number): FocusDrawing {
    const defs = [...this.markers]
      .map(
        ([stroke, id]) =>
          `<marker id="${id}" viewBox="0 0 10 10" refX="10" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${escapeXml(stroke)}"/></marker>`,
      )
      .join("");
    const w = Math.ceil(width);
    const h = Math.ceil(height);
    const background = this.source.background ?? "transparent";
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" class="focus-canvas__svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
      `<defs>${defs}</defs><rect width="${w}" height="${h}" fill="${escapeXml(background)}"/>` +
      this.parts.join("") +
      `</svg>`;
    return {
      svg,
      width: w,
      height: h,
      cards: this.cards,
      drills: this.drills,
      infos: this.infos,
      lanes: this.lanes,
      incoming,
      outgoing,
    };
  }
}

/** Two cards side by side, and every edge between them on a lane of its own. */
function drawEdge(
  source: FocusSource,
  from: string,
  to: string,
  idPrefix: string,
  controls: CardControls,
): FocusDrawing {
  const { drillLabel } = controls;
  const between = edgesBetween(source, from, to);
  // The clicked direction first.
  between.sort((a, b) => Number(b.from === from) - Number(a.from === from));
  const lanes = between.map((edge) => laneOf(edge, controls.info !== null));
  const cardA = source.cards.get(from)!;
  const cardB = source.cards.get(to)!;
  const [a, b] = [cardA.box, cardB.box];
  const aHeight = a.height + drillRoom(cardA, drillLabel);
  const bHeight = b.height + drillRoom(cardB, drillLabel);
  const zone = EASE * 2 + roomOf(lanes);
  const height = Math.max(aHeight, bHeight, lanesHeight(lanes)) + PAD * 2;
  // Both cards move to their node; the lanes are this pair already.
  const canvas = new Canvas(source, idPrefix, null, false, controls);

  const ay = (height - aHeight) / 2;
  const by = (height - bHeight) / 2;
  const x0 = PAD + a.width;
  const x1 = x0 + zone;
  const placed = stackLanes(lanes, (height - lanesHeight(lanes)) / 2);
  const ys = placed.map((p) => p.y);
  const aPorts = cardPorts(ay, a, ys);
  const bPorts = cardPorts(by, b, ys);
  lanes.forEach((lane, i) => {
    const forward = lane.edge.from === from;
    const left = { x: x0, y: aPorts[i] };
    const right = { x: x1, y: bPorts[i] };
    const line = forward
      ? levelLane(
          left,
          { x: x0 + EASE, ease: EASE / 2 },
          ys[i],
          { x: x1 - EASE, ease: EASE / 2 },
          right,
        )
      : levelLane(
          right,
          { x: x1 - EASE, ease: EASE / 2 },
          ys[i],
          { x: x0 + EASE, ease: EASE / 2 },
          left,
        );
    canvas.lane(lane, line, x0 + EASE, placed[i].top);
  });
  canvas.card(from, PAD, ay);
  canvas.card(to, x1, by);
  return canvas.finish(PAD * 2 + a.width + zone + b.width, height, 0, 0);
}

const zoneWidth = (rows: Row[]) => NEAR + roomOf(rows.flatMap((r) => r.lanes)) + FAN;

/** The width of a node focus for these rows. */
function columnsWidth(centre: Box, ins: Row[], outs: Row[]): number {
  return (
    PAD * 2 +
    centre.width +
    (ins.length > 0 ? columnWidth(ins) + zoneWidth(ins) : 0) +
    (outs.length > 0 ? columnWidth(outs) + zoneWidth(outs) : 0)
  );
}

/**
 * One side of `columns`: neighbours stacked in a column against the label
 * zone, each lane running level under its label and then fanning into the
 * centre card's side.
 */
function drawColumn(
  canvas: Canvas,
  rows: Row[],
  side: "in" | "out",
  columnX: number,
  top: number,
  centre: CardBox,
): void {
  const width = columnWidth(rows);
  const centrePorts = spreadPorts(centre.y, centre, laneCount(rows));
  let port = 0;
  let y = top;
  for (const row of rows) {
    const x = side === "in" ? columnX + width - row.size.width : columnX;
    const cardY = y + (row.height - row.cardHeight) / 2;
    const placed = stackLanes(row.lanes, y + (row.height - lanesHeight(row.lanes)) / 2);
    const own = cardPorts(
      cardY,
      row.size,
      placed.map((p) => p.y),
    );
    row.lanes.forEach((lane, i) => {
      const ly = placed[i].y;
      const p = centrePorts[port++];
      if (side === "in") {
        const x0 = x + row.size.width;
        const fanFrom = centre.x - FAN;
        const line = levelLane(
          { x: x0, y: own[i] },
          { x: x0 + NEAR, ease: NEAR / 2 },
          ly,
          { x: fanFrom, ease: FAN / 2 },
          { x: centre.x, y: p },
        );
        canvas.lane(lane, line, x0 + NEAR, placed[i].top);
      } else {
        const x0 = centre.x + centre.width;
        const line = levelLane(
          { x: x0, y: p },
          { x: x0 + FAN, ease: FAN / 2 },
          ly,
          { x: x - NEAR, ease: NEAR / 2 },
          { x, y: own[i] },
        );
        canvas.lane(lane, line, x0 + FAN, placed[i].top);
      }
    });
    canvas.card(row.id, x, cardY, side);
    y += row.height + ROW_GAP;
  }
}

/**
 * Dependents on the left, the node in the middle, dependencies on the right.
 * The one layout for a node, whatever the pane's width: a reader who opens
 * the same node twice finds it the same way, as on a map, and a narrow pane
 * scrolls rather than rearranging the picture.
 */
function drawColumns(
  source: FocusSource,
  id: string,
  ins: Row[],
  outs: Row[],
  idPrefix: string,
  controls: CardControls,
): FocusDrawing {
  const card = source.cards.get(id)!;
  const c = card.box;
  const cardHeight = c.height + drillRoom(card, controls.drillLabel);
  const height = Math.max(stackHeight(ins), stackHeight(outs), cardHeight) + PAD * 2;
  const canvas = new Canvas(source, idPrefix, id, true, controls);
  const inWidth = ins.length > 0 ? columnWidth(ins) + zoneWidth(ins) : 0;
  const centre = { ...c, x: PAD + inWidth, y: (height - cardHeight) / 2 };
  drawColumn(canvas, ins, "in", PAD, (height - stackHeight(ins)) / 2, centre);
  drawColumn(
    canvas,
    outs,
    "out",
    centre.x + c.width + zoneWidth(outs),
    (height - stackHeight(outs)) / 2,
    centre,
  );
  canvas.card(id, centre.x, centre.y);
  return canvas.finish(columnsWidth(c, ins, outs), height, laneCount(ins), laneCount(outs));
}

function nodeRows(
  source: FocusSource,
  id: string,
  controls: CardControls,
): { ins: Row[]; outs: Row[] } {
  const { incoming, outgoing } = edgesOf(source, id);
  return {
    ins: rowsOf(source, incoming, (e) => e.from, controls),
    outs: rowsOf(source, outgoing, (e) => e.to, controls),
  };
}

export interface FocusDrawingOptions {
  /** Keeps the arrowhead ids of two drawings in one document apart. */
  idPrefix?: string;
  /** The text of the control on a card with children; without it no card has one. */
  drillLabel?: string | null;
  /** Which cards open their details from their ⓘ, as every line with details does; without it none does. */
  info?: InfoOptions | null;
}

/** Draws `focus` from `source`. The caller checks {@link canFocus} first. */
export function buildFocusCanvas(
  source: FocusSource,
  focus: Focus,
  { idPrefix = "focus-canvas-", drillLabel = null, info = null }: FocusDrawingOptions = {},
): FocusDrawing {
  const controls = { drillLabel, info };
  if (focus.kind === "edge") return drawEdge(source, focus.from, focus.to, idPrefix, controls);
  const { ins, outs } = nodeRows(source, focus.id, controls);
  return drawColumns(source, focus.id, ins, outs, idPrefix, controls);
}
