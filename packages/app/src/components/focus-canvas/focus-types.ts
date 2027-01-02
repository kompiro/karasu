import type { EdgeDetails, EdgeLine } from "../../utils/edge-detail.js";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A card's box; `rise` of its height is a medallion standing over its border. */
export type CardBox = Box & { rise?: number };

/** What the button of a card with children needs of the card. */
export interface CardDrill {
  /** The path of the level it opens. */
  path: string;
  /** Whether boundary tabs stand on the card's lower border, where the button goes. */
  tabbed: boolean;
}

/** What the ⓘ of a card needs of the card. */
export interface CardInfo {
  /** The card of the main canvas, as it was read: its attributes name its details. */
  card: Element;
  /** Where the ⓘ is, in the same coordinates as the card's own box. */
  box: Box;
}

/** A card of the main canvas, ready to be placed on a focus canvas. */
export interface FocusCard {
  /** What the edges call the card (`cardKeyOf`), the path of its node (`cardPathOf`), and its label. */
  id: string;
  path: string | null;
  /** The level a click on the card opens on the main canvas; null for one without children, and for a ghost. */
  drill: CardDrill | null;
  /** The ⓘ the card draws; null for one without. */
  info: CardInfo | null;
  /** Whether a compare draws the card as removed. */
  removed: boolean;
  name: string;
  /** The card's `<g>`, serialized, with the attributes that make it a node of the main canvas removed. */
  markup: string;
  /** The card's extent in the main canvas: its frame, and any text it draws below the frame. */
  box: CardBox;
}

/** An edge of the main canvas. Its label is the authored one in full, or the drawn text of a synthetic one. */
export interface FocusEdge extends EdgeLine {
  /** What there is to read about it besides the label; null for nothing. */
  details: EdgeDetails | null;
  stroke: string;
  dash: string | null;
  textFill: string;
}

export interface FocusSource {
  cards: ReadonlyMap<string, FocusCard>;
  /**
   * The keys of the cards at each path (`cardPathOf`): a node that calls the service on
   * screen and is called by it has a ghost, with its own key, on each side (#4347).
   */
  keysOfPath: ReadonlyMap<string, readonly string[]>;
  edges: readonly FocusEdge[];
  /** The main canvas's background fill. */
  background: string | null;
}

export type Focus = { kind: "edge"; from: string; to: string } | { kind: "node"; id: string };
