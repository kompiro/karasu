/** Where focus goes when an overlay (the detail panel, the Relations canvas) closes. */
const places = new WeakMap<Element, Element | null>();

/** Records the place `overlay` returns focus to; `null` when it took none. */
export function keepReturnPlace(overlay: Element, place: Element | null): void {
  places.set(overlay, place);
}

/**
 * The place that outlasts the overlays: `from`, or, when it is inside one, where
 * that one returns to. An overlay opened next may take the first one away.
 */
export function returnPlaceOf(from: Element | null): Element | null {
  for (let at = from; at; at = at.parentElement) {
    if (places.has(at)) return places.get(at) ?? null;
  }
  return from;
}
