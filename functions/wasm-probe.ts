// Loads core the way `/render` does; the probe is what that import left behind.
import "../packages/app/src/render/share-render.js";

/** Host check of the Rust port (#4257, phase 1): what the Pages Worker got. Spike only. */
export function onRequestGet(): Response {
  const { __karasuWasmProbe: probe } = globalThis as { __karasuWasmProbe?: unknown };
  return Response.json(probe ?? null, { headers: { "Cache-Control": "no-store" } });
}
