let origin: Element | null = null;

/** Notes what had focus as the command palette opens: its own input takes it next. */
export function rememberPaletteOrigin(): void {
  origin = document.activeElement;
}

/** What had focus before the palette last opened, for a command that moves focus and gives it back. */
export function paletteOrigin(): HTMLElement | null {
  return origin instanceof HTMLElement && origin !== document.body && origin.isConnected
    ? origin
    : null;
}
