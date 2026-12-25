import { createContext } from "react";

/** Where the view's position is kept, one hash per entry, for Back and Forward. */
export interface NavigationHistory {
  hash(): string;
  push(hash: string): void;
  replace(hash: string): void;
  /** `listener` runs after a move to another entry, not after `push` or `replace`. */
  subscribe(listener: () => void): () => void;
}

export const browserHistory: NavigationHistory = {
  hash: () => location.hash,
  push: (hash) => history.pushState(null, "", hash),
  replace: (hash) => history.replaceState(null, "", hash),
  subscribe: (listener) => {
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  },
};

export interface MemoryHistory extends NavigationHistory {
  /** Moves by `delta` entries; nothing happens past either end. */
  go(delta: number): void;
}

/**
 * For a view inside another site's frame (#4285). There the browser's own
 * history is either refused (`about:srcdoc` cannot change its URL) or belongs
 * to a document the host wrote in place, and Back empties it.
 */
export function createMemoryHistory(): MemoryHistory {
  let entries = [""];
  let index = 0;
  const listeners = new Set<() => void>();
  return {
    hash: () => entries[index],
    push: (hash) => {
      entries = [...entries.slice(0, index + 1), hash];
      index += 1;
    },
    replace: (hash) => {
      entries[index] = hash;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    go: (delta) => {
      const next = index + delta;
      if (delta === 0 || next < 0 || next >= entries.length) return;
      index = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

/**
 * Takes the mouse's Back and Forward buttons for `history`. They are taken at
 * the first entry too: otherwise one press too many leaves the host's page.
 */
export function bindMouseButtons(target: Window, history: MemoryHistory): () => void {
  const onButton = (event: MouseEvent) => {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    if (event.type === "mouseup") history.go(event.button === 3 ? -1 : 1);
  };
  const types = ["mousedown", "mouseup", "auxclick"] as const;
  for (const type of types) target.addEventListener(type, onButton, true);
  return () => {
    for (const type of types) target.removeEventListener(type, onButton, true);
  };
}

export const NavigationHistoryContext = createContext<NavigationHistory>(browserHistory);
