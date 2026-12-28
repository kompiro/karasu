let origin: Element | null = null;

/** Runs a palette command, for which focus was at `from` before the palette took it. */
export function runFromPalette(from: Element | null, run: () => void): void {
  origin = from;
  try {
    run();
  } finally {
    origin = null;
  }
}

/** Where the reader's focus is, or was before the palette whose command is running. */
export function readerFocus(): Element | null {
  return origin ?? document.activeElement;
}

/**
 * The control the reader has just pressed with a key; `null` after a press of the pointer.
 * An overlay that takes the control away has a place to give focus back to then.
 */
export function keyFocus(): Element | null {
  return document.querySelector(":focus-visible");
}
