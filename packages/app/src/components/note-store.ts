import { useSyncExternalStore } from "react";

/** SPIKE #4447: the architecture note that is open beside the diagram, by its path in the fs. */
export interface OpenNote {
  path: string;
  /** The heading to scroll to, as written after `#`. */
  heading: string;
}

let trail: readonly OpenNote[] = [];
const listeners = new Set<() => void>();
function set(next: readonly OpenNote[]) {
  trail = next;
  for (const listener of listeners) listener();
}

export const openNote = (path: string, heading = "") => set([{ path, heading }]);
export const followNote = (path: string, heading = "") => set([...trail, { path, heading }]);
export const noteBack = () => set(trail.slice(0, -1));
export const closeNote = () => set([]);

export function useNoteTrail(): readonly OpenNote[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => trail,
  );
}
