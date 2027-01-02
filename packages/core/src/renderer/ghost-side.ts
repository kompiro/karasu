/** Which side of the focus frame a ghost of the band goes to, and what its frame is called. */

export type BandSide = "above" | "below";

/**
 * The side of each ghost in `keys`, from its relations with this canvas: above when more
 * of them come in (the ghost holds the reference) than go out, else below. Read off the
 * relations alone, so a frame can be folded before anything is placed (#4541).
 */
export function bandSidesOf(
  keys: ReadonlySet<string>,
  edges: readonly { from: string; to: string }[],
): Map<string, BandSide> {
  const balance = new Map<string, number>();
  for (const { from, to } of edges) {
    if (keys.has(from)) balance.set(from, (balance.get(from) ?? 0) + 1);
    else if (keys.has(to)) balance.set(to, (balance.get(to) ?? 0) - 1);
  }
  return new Map([...keys].map((key) => [key, (balance.get(key) ?? 0) > 0 ? "above" : "below"]));
}

/** Side and group both: one group can frame ghosts above and below. */
export const ghostFrameId = (side: BandSide, groupId: string): string =>
  `ghost-band:${side}:${groupId}`;
