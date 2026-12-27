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
