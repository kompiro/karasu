// Node and browsers: the bytes travel inside the script, so nothing is fetched
// and no path has to resolve in a tarball, a .vsix or a sandboxed page.
import { WASM_BASE64 } from "./wasm-base64.generated.js";

export function wasmModule() {
  return new WebAssembly.Module(Uint8Array.from(atob(WASM_BASE64), (c) => c.charCodeAt(0)));
}
