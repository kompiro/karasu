// Where the lanes of the Relations canvas meet a card's side.

/** A port stays this far inside a card's corner. */
const PORT_INSET = 10;
/** Two lanes meeting the same side of a card stay at least this far apart. */
const PORT_GAP = 12;

/** What a port needs of a card: its height, and how much of that is above its border. */
interface CardSide {
  height: number;
  /** How far a medallion stands up over the card's border, on a card that has one. */
  rise?: number;
}

/** How far the medallion of a drawn card rises over the card's own border. */
export function medallionRise(card: Element): number | undefined {
  if (!card.querySelector("[data-pictogram]")) return undefined;
  return Number(card.querySelector("rect + circle")?.getAttribute("r") ?? 0);
}

/** The part of the side of a card at `cardY` that is drawn: beside a medallion there is no border. */
const drawnSide = (cardY: number, { height, rise = 0 }: CardSide) => ({
  start: cardY + rise,
  length: height - rise,
});

/** `n` points spread evenly along a side that starts at `start`. */
const spread = (start: number, length: number, n: number): number[] =>
  Array.from({ length: n }, (_, i) => start + ((i + 1) * length) / (n + 1));

/**
 * Where lanes stacked top to bottom meet a card's side. A lane level with the
 * card leaves it straight; one that is not takes the nearest point on the
 * side, kept {@link PORT_GAP} from its neighbours.
 */
export function cardPorts(cardY: number, card: CardSide, lineYs: number[]): number[] {
  const { start, length } = drawnSide(cardY, card);
  const lo = start + PORT_INSET;
  const hi = start + length - PORT_INSET;
  if ((lineYs.length - 1) * PORT_GAP > hi - lo) return spread(start, length, lineYs.length);
  const ports = lineYs.map((y) => Math.min(hi, Math.max(lo, y)));
  for (let i = 1; i < ports.length; i++) ports[i] = Math.max(ports[i], ports[i - 1] + PORT_GAP);
  for (let i = ports.length - 1; i >= 0; i--) {
    ports[i] = Math.min(ports[i], i === ports.length - 1 ? hi : ports[i + 1] - PORT_GAP);
  }
  return ports;
}

/** `n` ports spread evenly along the side of a card at `cardY`. */
export function spreadPorts(cardY: number, card: CardSide, n: number): number[] {
  const { start, length } = drawnSide(cardY, card);
  return spread(start, length, n);
}
