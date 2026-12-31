import { useSyncExternalStore } from "react";
import { returnFocusTo, returnPlaceOf } from "../keyboard/return-place.js";

/** One step of the reader's way through the project's documents. */
export interface OpenDocument {
  /** The file's path in the app's file system. */
  path: string;
  /** The heading to start at, as a link writes it after `#`; empty for the top. */
  heading: string;
  /** Where the reader was when they followed a link from here, for the way back. */
  scrollTop?: number;
}

/**
 * The document open beside the diagram, last, after the ones the reader came
 * through (#4479). Outside the app state, as the reveal request is: a card, three
 * panels, the drill-path row and the file tree open one, and only the pane shows it.
 */
let trail: readonly OpenDocument[] = [];
let origin: { control: Element | null; place: Element | null } | null = null;
/** The file that is about to open in the editor and leaves the document open. */
let openedBefore: string | null = null;
const listeners = new Set<() => void>();

function set(next: readonly OpenDocument[]): void {
  trail = next;
  for (const listener of listeners) listener();
}

/** Opens a document from outside the pane, and starts a new trail. */
export function openDocument(path: string): void {
  const control = document.activeElement;
  // Opened from outside again while the pane is up: the latest control is the way back.
  origin = { control, place: returnPlaceOf(control) };
  set([{ path, heading: "" }]);
}

/** Follows a link of the open document, which the reader leaves at `scrollTop`. */
export function followDocument(path: string, heading: string, scrollTop: number): void {
  const last = trail.at(-1);
  if (!last) return;
  set([...trail.slice(0, -1), { ...last, scrollTop }, { path, heading }]);
}

export function backToDocument(): void {
  if (trail.length > 1) set(trail.slice(0, -1));
}

export function closeDocument(): void {
  if (trail.length > 0) set([]);
  origin = null;
  openedBefore = null;
}

/** Keeps the document when `file` opens in the editor: the reader asked for the file first. */
export function keepDocumentFor(file: string): void {
  openedBefore = file;
}

/** Closes the document for the editor's new file; `documentKey` is empty when it has none. */
export function closeDocumentFor(documentKey: string): void {
  if (openedBefore === documentKey) openedBefore = null;
  else closeDocument();
}

/** Closes the pane for a reader who is in it, and hands focus back to where they opened it. */
export function leaveDocument(): void {
  const from = origin;
  closeDocument();
  returnFocusTo(from?.control?.isConnected ? from.control : from?.place);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDocumentTrail(): readonly OpenDocument[] {
  return useSyncExternalStore(
    subscribe,
    () => trail,
    () => trail,
  );
}
