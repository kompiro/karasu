import type { Disposable } from "@karasu-tools/core";
import type { OutsideEvent } from "./tab-store.js";

/** Carries the writes of this tab to the others of the same origin, and theirs here. */
export interface TabChannel {
  send(event: OutsideEvent): void;
  listen(callback: (event: OutsideEvent) => void): Disposable;
}

const CHANNEL_NAME = "karasu-opfs-writes";
const EVENT_TYPES: readonly unknown[] = ["create", "change", "delete"];

/** The event in `data`, or `null`: a tab on another version of the app may send anything. */
export function parseOutsideEvent(data: unknown): OutsideEvent | null {
  if (typeof data !== "object" || data === null) return null;
  const { type, path, movedTo } = data as Record<string, unknown>;
  if (!EVENT_TYPES.includes(type) || typeof path !== "string") return null;
  if (movedTo !== undefined && typeof movedTo !== "string") return null;
  return { type: type as OutsideEvent["type"], path, ...(movedTo !== undefined && { movedTo }) };
}

/** `undefined` in a browser without `BroadcastChannel`: coming back to the tab still reads anew. */
export function openTabChannel(): TabChannel | undefined {
  if (typeof BroadcastChannel === "undefined") return undefined;
  const channel = new BroadcastChannel(CHANNEL_NAME);
  return {
    send: (event) => channel.postMessage(event),
    listen: (callback) => {
      const onMessage = ({ data }: MessageEvent<unknown>) => {
        const event = parseOutsideEvent(data);
        if (event) callback(event);
      };
      channel.addEventListener("message", onMessage);
      return { dispose: () => channel.removeEventListener("message", onMessage) };
    },
  };
}
