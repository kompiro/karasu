export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A card's box; `rise` of its height is a medallion standing over its border. */
export type CardBox = Box & { rise?: number };

/** A card of the main canvas, ready to be placed on a focus canvas. */
export interface FocusCard {
  /** What the edges call the card (`cardKeyOf`), the path of its node (`cardPathOf`), and its label. */
  id: string;
  path: string | null;
  name: string;
  /** The card's `<g>`, serialized, with the attributes that make it a node of the main canvas removed. */
  markup: string;
  /** The card's extent in the main canvas: its frame, and any text it draws below the frame. */
  box: CardBox;
}

export interface FocusEdge {
  from: string;
  to: string;
  /** The authored label in full, or the drawn text of a synthetic one. Empty when unlabelled. */
  label: string;
  stroke: string;
  dash: string | null;
  textFill: string;
}

export interface FocusSource {
  cards: ReadonlyMap<string, FocusCard>;
  /** Card key by `cardPathOf`, of every card: two systems may each have one of a key. */
  keyOfPath: ReadonlyMap<string, string>;
  edges: readonly FocusEdge[];
  /** The main canvas's background fill. */
  background: string | null;
}

export type Focus = { kind: "edge"; from: string; to: string } | { kind: "node"; id: string };
