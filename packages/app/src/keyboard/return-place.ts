/** Where focus goes when an overlay (the detail panel, the Relations canvas) closes. */
const places = new WeakMap<Element, Element | null>();

/** Focuses `place`; `false` when it is gone, or hidden (the edit area in Focus mode). */
export function takesFocus(place: Element | null | undefined): boolean {
  if (!(place instanceof HTMLElement || place instanceof SVGElement)) return false;
  if (place === document.body) return false;
  place.focus();
  return document.activeElement === place;
}

/**
 * Hands focus to `place`, or, when that is gone, to where the reader goes on:
 * the Outline row of the highlighted node, or without the Outline the tab of the
 * view on screen.
 */
export function returnFocusTo(place: Element | null | undefined): void {
  for (const next of [
    place,
    document.querySelector('.outline-item[aria-current="true"]'),
    document.querySelector('.diagram-tab-bar [role="tab"][aria-selected="true"]'),
  ]) {
    if (takesFocus(next)) return;
  }
}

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
