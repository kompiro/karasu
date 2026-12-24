// The nest Worker with one extra route that reports the probe (#4257, phase 1).
import nest from "../../nest/src/worker.ts";
import { wasmProbe } from "../../core/src/wasm-probe.ts";

export default {
  fetch(request: Request, env: never, ctx: never): Response | Promise<Response> {
    return new URL(request.url).pathname === "/__wasm-probe"
      ? Response.json(wasmProbe)
      : nest.fetch(request, env, ctx);
  },
};
