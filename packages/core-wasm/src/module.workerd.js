// Cloudflare Workers refuse to compile bytes at run time; wrangler turns this
// import into a module compiled at bundle time.
import compiled from "../wasm/karasu_core.wasm";

export function wasmModule() {
  return compiled;
}
